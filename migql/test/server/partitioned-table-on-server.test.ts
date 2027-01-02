import type pg from 'pg';
import { describe, expect, test } from 'vitest';
import { runScript } from '@openbrod/migace-postgresql';
import { compileProject } from '../../generators/postgresql/plan.js';
import { loadProject } from '../../src/project.js';
import { projectWith } from '../plan/project-folder.js';
import { emptyLedgerScript, scriptWith } from '../script/support.js';
import { executeOn, RUN_PARAMETERS, useServer } from './support.js';

const { connect, rows, run, server } = useServer();

const sleep = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

/** The rows of each of the three partitions: enough for several portions of a copy, which takes 64 blocks at a time. */
const ROWS_OF_A_PARTITION = 12_000;
/** The blocks of one portion of the copy of a rename. */
const BLOCKS_OF_A_PORTION = 64;
const BATCH = 500;

let count = 0;

/**
 * A database with a ledger and the orders of three years, one partition for each. Every row that a statement changes
 * is noted with the transaction and the session that changed it: the rows of one transaction are what a write of the
 * application can wait for.
 */
async function partitionedOrders(): Promise<string> {
    const name = `partitioned_${++count}`;
    await server().createDatabase(name);
    const admin = await connect(name);
    await runScript(emptyLedgerScript(), executeOn(admin), { parameters: RUN_PARAMETERS });
    await admin.query(`delete from mig_run; delete from mig_log;
        create table orders (id bigint primary key, touched integer not null default 0, note text) partition by range (id);
        create table orders_2024 partition of orders for values from (1) to (${ROWS_OF_A_PARTITION + 1});
        create table orders_2025 partition of orders for values from (${ROWS_OF_A_PARTITION + 1}) to (${2 * ROWS_OF_A_PARTITION + 1});
        create table orders_2026 partition of orders for values from (${2 * ROWS_OF_A_PARTITION + 1}) to (${3 * ROWS_OF_A_PARTITION + 1});
        insert into orders (id, note) select n, 'note ' || n || repeat(' x', 50) from generate_series(1, ${3 * ROWS_OF_A_PARTITION}) as n;
        create table changed (session integer not null, transaction text not null, partition text not null);
        create function note_the_change() returns trigger language plpgsql as $$
        begin
            insert into changed values (pg_backend_pid(), txid_current()::text, tg_table_name);
            return null;
        end $$;
        create trigger note_the_change after update on orders for each row execute function note_the_change();`);
    await admin.end();
    return name;
}

/** The most rows that one block of a partition holds, which with the blocks of a portion bounds the rows of a portion. */
const mostRowsOfABlock = async (database: string) => Number((await rows(database,
    'select max(n)::integer as most from (select count(*) as n from orders group by tableoid, (ctid::text::point)[0]) as each'))[0].most);

/** For a session: each partition with its transactions and the most rows that one of them changed. */
const changedBy = async (database: string, session: string) => (await rows(database, `select partition, count(*)::integer as transactions, max(n)::integer as most from
    (select partition, transaction, count(*) as n from changed where session ${session} group by partition, transaction) as each group by partition order by partition`))
    .map(row => ({ partition: String(row.partition), transactions: Number(row.transactions), most: Number(row.most) }));

/** An application that changes one order after the other, in every partition, until it is stopped. It gives its writes and those that failed. */
async function application(database: string): Promise<{ pid: number, stop: () => Promise<{ writes: number, failed: string[] }> }> {
    const client: pg.Client = await connect(database);
    const pid = Number((await client.query('select pg_backend_pid() as pid')).rows[0].pid);
    let going = true;
    const failed: string[] = [];
    let writes = 0;
    const writing = (async () => {
        for (let turn = 0; going; turn++) {
            // An order of each partition in turn, spread over the blocks of the partition.
            const id = (turn % 3) * ROWS_OF_A_PARTITION + 1 + (turn * 997) % ROWS_OF_A_PARTITION;
            await client.query('update orders set touched = touched + 100 where id = $1', [id]).then(() => { writes += 1; }, (error: Error) => { failed.push(error.message); });
            await sleep(2);
        }
    })();
    return {
        pid,
        async stop() {
            going = false;
            await writing;
            await client.end();
            return { writes, failed };
        },
    };
}

/** The statements of the phase start of a rename in a rolling upgrade, as MIG-Ace generates them. */
async function renameAtStart(from = 'note', to = 'remark', type = 'text', phases: Array<string | undefined> = [undefined, 'start']): Promise<string[]> {
    const project = await loadProject(projectWith({ '20260302-0900-rename': ['parts:', '  - rename:', `      column-rename: { table: orders, from: ${from}, to: ${to} }`,
        '      new-column:', `        - alter table orders add column ${to} ${type}`] }));
    return (await compileProject(project, { ha: true })).plan.snippets[0].parts[0].steps.filter(step => phases.includes(step.phase)).map(step => step.sql);
}

// M7.39-AC-05: the copy counted the blocks of the table, and a partitioned table has none itself. With a million rows
// in three partitions one statement changed nearly all of them, and a write of the application waited for seconds.
describe('A table in partitions, while the application writes', () => {
    test('the copy of a rename goes through the partitions in portions: no transaction of the copy changes more rows than a portion of one partition holds', async () => {
        const database = await partitionedOrders();
        const inABlock = await mostRowsOfABlock(database);
        const steps = await renameAtStart();
        const migration: pg.Client = await connect(database);
        const writer = await application(database);

        for (const sql of steps) {
            await migration.query(sql);
        }
        const migrationPid = Number((await migration.query('select pg_backend_pid() as pid')).rows[0].pid);
        await migration.end();
        const { writes, failed } = await writer.stop();

        expect(failed).toEqual([]);
        expect(writes).toBeGreaterThan(0);
        expect(await rows(database, 'select count(*)::integer as orders, count(*) filter (where remark is not distinct from note)::integer as copied from orders'))
            .toEqual([{ orders: 3 * ROWS_OF_A_PARTITION, copied: 3 * ROWS_OF_A_PARTITION }]);
        const copy = await changedBy(database, `= ${migrationPid}`);
        expect(copy.map(each => each.partition)).toEqual(['orders_2024', 'orders_2025', 'orders_2026']);
        expect(copy.filter(each => each.most > BLOCKS_OF_A_PORTION * inABlock)).toEqual([]);
        // Several portions for each partition: before, the first partition had one and the others none.
        expect(copy.filter(each => each.transactions < 2)).toEqual([]);
    });

    test('a data part with batch goes through the partitions by the key: no transaction changes more rows than the part says', async () => {
        const database = await partitionedOrders();
        const writer = await application(database);

        const notices = await run(database, await scriptWith({ '20260302-0900-a': ['parts:', '  - touch:', '      do: update orders set touched = touched + 1', `      batch: ${BATCH} by id`] }));
        const { writes, failed } = await writer.stop();

        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(failed).toEqual([]);
        expect(writes).toBeGreaterThan(0);
        // Every order once by the part; the application adds a hundred with each of its writes.
        expect(await rows(database, 'select count(*)::integer as orders from orders where touched % 100 <> 1')).toEqual([{ orders: 0 }]);
        const portions = await changedBy(database, `<> ${writer.pid}`);
        expect(portions.map(each => each.partition)).toEqual(['orders_2024', 'orders_2025', 'orders_2026']);
        expect(portions.filter(each => each.most > BATCH)).toEqual([]);
    });
});

// Found by the tester on 2 January 2027: before version 18 PostgreSQL takes no "not valid" for a foreign key of a partitioned
// table, and the construct wrote it. The proof runs on a newer PostgreSQL than the customer has, so only the upgrade stopped.
describe('A foreign key of a partitioned table', () => {
    const FOREIGN_KEY = { '20260302-0900-shop': ['parts:', '  - shop:', '      constraint-add-foreign-key:', '        table: orders', '        name: fk_orders_shop', '        columns: [shop_id]', '        references: shop'] };
    const keys = (database: string) => rows(database, "select c.conrelid::regclass::text as on_table, c.convalidated as valid from pg_constraint c where c.conname = 'fk_orders_shop' and c.conparentid = 0");

    test('is added on every version of PostgreSQL, and is valid at the end of the part', async () => {
        const database = await partitionedOrders();
        await executeOnce(database, 'create table shop (id bigint primary key); insert into shop values (1); alter table orders add column shop_id bigint; update orders set shop_id = 1 where id <= 10');

        const notices = await run(database, await scriptWith(FOREIGN_KEY));

        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(await keys(database)).toEqual([{ on_table: 'orders', valid: true }]);
    });

    test('is refused with the words of PostgreSQL where a row points to no shop, and leaves no constraint behind', async () => {
        const database = await partitionedOrders();
        await executeOnce(database, 'create table shop (id bigint primary key); alter table orders add column shop_id bigint; update orders set shop_id = 7 where id = 1');

        const notices = await run(database, await scriptWith(FOREIGN_KEY)).catch(error => [String(error)]);

        expect(notices.join('\n')).toContain('fk_orders_shop');
        expect(await keys(database)).toEqual([]);
    });
});

describe('A rename in two phases of a column of a partitioned table that has a foreign key', () => {
    test('gives the new column its copy of the key on every version of PostgreSQL', async () => {
        const database = await partitionedOrders();
        await executeOnce(database, `create table shop (id bigint primary key); insert into shop values (1); alter table orders add column shop_id bigint;
            update orders set shop_id = 1 where id <= 10; alter table orders add constraint fk_orders_shop foreign key (shop_id) references shop`);
        const migration: pg.Client = await connect(database);

        for (const sql of await renameAtStart('shop_id', 'store_id', 'bigint')) {
            await migration.query(sql);
        }
        await migration.end();

        expect(await rows(database, `select count(*)::integer as keys, bool_and(c.convalidated) as valid from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
            where c.conrelid = 'orders'::regclass and c.contype = 'f' and a.attname = 'store_id'`)).toEqual([{ keys: 1, valid: true }]);
    });

    // Found by the tester on 2 January 2027: the phase finish gave the key of the table its name and left the keys of the
    // partitions under the name of between the phases, which the proof reports as soon as schema/ has a partition.
    test('gives the key its name at the end, on the table and on every partition', async () => {
        const database = await partitionedOrders();
        await executeOnce(database, `create table shop (id bigint primary key); insert into shop values (1); alter table orders add column shop_id bigint;
            alter table orders add constraint fk_orders_shop foreign key (shop_id) references shop`);
        const migration: pg.Client = await connect(database);

        for (const sql of await renameAtStart('shop_id', 'store_id', 'bigint', [undefined, 'start', 'finish'])) {
            await migration.query(sql);
        }
        await migration.end();

        expect(await rows(database, `select c.conrelid::regclass::text as on_table, c.conname::text as name from pg_constraint c where c.contype = 'f' and c.confrelid = 'shop'::regclass
            and c.conrelid in ('orders'::regclass, 'orders_2024'::regclass, 'orders_2025'::regclass, 'orders_2026'::regclass) order by 1`)).toEqual([
            { on_table: 'orders', name: 'fk_orders_shop' }, { on_table: 'orders_2024', name: 'fk_orders_shop' },
            { on_table: 'orders_2025', name: 'fk_orders_shop' }, { on_table: 'orders_2026', name: 'fk_orders_shop' },
        ]);
    });
});

/** One statement of an administrator, in a connection of its own. */
async function executeOnce(database: string, sql: string): Promise<void> {
    const admin = await connect(database);
    await admin.query(sql);
    await admin.end();
}
