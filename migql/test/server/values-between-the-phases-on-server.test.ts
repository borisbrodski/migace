import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { fingerprintOf } from '@openbrod/migace-postgresql';
import { emptyLedgerScript, scriptWith } from '../script/support.js';
import { useServer } from './support.js';

const { connect, run, rows, server } = useServer();
let databases = 0;

const PAGE = fileURLToPath(new URL('../../../website/src/pages/docs/moving-columns.md', import.meta.url));

/** 300 orders, each with a day by which it ships: the day of the order `n` is `n` days after the first of January 2027. */
const ORDERS = [
    'create table orders (id bigint primary key, status varchar(20) not null, ship_by date)',
    "insert into orders (id, status, ship_by) select n, 'NEW', date '2027-01-01' + n::integer from generate_series(1, 300) as n",
];
const BEFORE = { '20260301-0900-r': ['parts:', '  - p:', '      do: alter table orders add column note text'] };
const CREATE = ['  - shipment-create:',
    '      do: create table shipment (order_id bigint not null, ship_by date, carrier varchar(50), primary key (order_id), constraint fk_shipment_order foreign key (order_id) references orders)'];
const COPY = ['  - shipment-copy-ship-by:', '      do: insert into shipment (order_id, ship_by) select id, ship_by from orders where ship_by is not null'];
const DROP = ['  - orders-drop-column-ship-by:', '      phase: finish', '      do: alter table orders drop column ship_by'];

/** A database with the orders, finished at the release before the upgrade, and the fingerprint of that release. */
async function shop(): Promise<{ database: string, release: string }> {
    const database = `between_${++databases}`;
    await server().createDatabase(database);
    await run(database, emptyLedgerScript());
    const client = await connect(database);
    for (const sql of ORDERS) {
        await client.query(sql);
    }
    await client.end();
    const before = await scriptWith(BEFORE, { ha: true });
    await run(database, before);
    return { database, release: fingerprintOf(before)! };
}

/** What the older version does while both versions run: it moves the day of 100 orders by 1000 days, and takes 50 new orders. */
async function olderVersionWrites(database: string): Promise<void> {
    const older = await connect(database);
    await older.query('update orders set ship_by = ship_by + 1000 where id <= 100');
    await older.query("insert into orders (id, status, ship_by) select n, 'NEW', date '2027-01-01' + n::integer from generate_series(301, 350) as n");
    await older.end();
}

/** Of the 350 days that the shop has in the end: how many are right, how many are those of before the change, and how many are gone. `day` is the place where the new version reads them. */
async function daysIn(database: string, day: string): Promise<{ right: number, old: number, gone: number }> {
    const [counted] = await rows(database, `with wanted as (select n as id, date '2027-01-01' + n::integer + case when n <= 100 then 1000 else 0 end as day from generate_series(1, 350) as n),
        found as (select w.id, w.day, (${day}) as has from wanted w)
        select count(*) filter (where has = day)::integer as right, count(*) filter (where has is distinct from day and has is not null)::integer as old, count(*) filter (where has is null)::integer as gone from found`);
    return counted as { right: number, old: number, gone: number };
}

const IN_SHIPMENT = 'select s.ship_by from shipment s where s.order_id = w.id';
const IN_SHIP_AT = 'select o.ship_at::date from orders o where o.id = w.id';

// M7.35-AC-04: the play of the tester. 300 orders, and while both versions run the older one changes 100 days and takes 50 orders.
describe('The day of an order moves to a table of its own, in a rolling upgrade', () => {
    test('with a copy in the phase start alone: 200 days are right, 100 are those of before the change and 50 are gone, and no run says a word; this is the snippet that the proof refuses', async () => {
        const { database, release } = await shop();
        const upgrade = await scriptWith({ ...BEFORE, '20270111-0900-shipment': ['parts:', ...CREATE, ...COPY, ...DROP] }, { ha: true, compatible: [release] });

        await run(database, upgrade, { phase: 'start' });
        await olderVersionWrites(database);
        const said = await run(database, upgrade, { phase: 'finish' });

        expect(await daysIn(database, IN_SHIPMENT)).toEqual({ right: 200, old: 100, gone: 50 });
        expect(said).toEqual(['20270111-0900-shipment, part orders-drop-column-ship-by: done', 'Done: 1 step ran.', expect.stringMatching(/^The database is marked as finished at this release/)]);
    });

    test('with the parts of the page, which copy once more in the phase finish: 350 of 350 days are right', async () => {
        const page = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
        const parts = /<!-- with rolling upgrades, the parts that copy and drop -->\n```yaml\n([\s\S]*?)\n```/.exec(page)![1].split('\n');
        const { database, release } = await shop();
        const upgrade = await scriptWith({ ...BEFORE, '20270111-0900-shipment': ['parts:', ...CREATE, ...parts] }, { ha: true, compatible: [release] });

        await run(database, upgrade, { phase: 'start' });
        await olderVersionWrites(database);
        await run(database, upgrade, { phase: 'finish' });

        expect(await daysIn(database, IN_SHIPMENT)).toEqual({ right: 350, old: 0, gone: 0 });
        expect(await rows(database, "select 1 from information_schema.columns where table_name = 'orders' and column_name = 'ship_by'")).toEqual([]);
    });
});

describe('The day of an order gets another type by hand, in two releases: a new column that is filled, and the old one dropped a release later', () => {
    const ADD = ['  - orders-add-ship-at:', '      do: alter table orders add column ship_at timestamp'];
    const FILL = ['  - orders-fill-ship-at:', '      do: update orders set ship_at = ship_by where ship_by is not null'];
    const FILL_AGAIN = ['  - orders-fill-what-came-later:', '      phase: finish', '      do: update orders set ship_at = ship_by where ship_by is not null'];
    const SECOND = { '20270201-0900-ship-by-goes': ['parts:', '  - orders-drop-column-ship-by:', '      do: alter table orders drop column ship_by'] };

    /** The first release while the older version writes, then the second, which nobody writes the old column in. */
    async function twoReleases(first: string[]): Promise<string> {
        const { database, release } = await shop();
        const one = { ...BEFORE, '20270111-0900-ship-at': ['parts:', ...first] };
        const scriptOne = await scriptWith(one, { ha: true, compatible: [release] });
        await run(database, scriptOne, { phase: 'start' });
        await olderVersionWrites(database);
        await run(database, scriptOne, { phase: 'finish' });
        const scriptTwo = await scriptWith({ ...one, ...SECOND }, { ha: true, compatible: [fingerprintOf(scriptOne)!] });
        await run(database, scriptTwo, { phase: 'start' });
        await run(database, scriptTwo, { phase: 'finish' });
        return database;
    }

    test('filled in the phase start alone: two releases lose the same 150 days as one', async () => {
        const database = await twoReleases([...ADD, ...FILL]);

        expect(await daysIn(database, IN_SHIP_AT)).toEqual({ right: 200, old: 100, gone: 50 });
    });

    test('filled once more in the phase finish of the first release: 350 of 350 days are right', async () => {
        const database = await twoReleases([...ADD, ...FILL, ...FILL_AGAIN]);

        expect(await daysIn(database, IN_SHIP_AT)).toEqual({ right: 350, old: 0, gone: 0 });
    });
});
