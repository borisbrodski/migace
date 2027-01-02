import { afterEach, describe, expect, test } from 'vitest';
import type { Database } from '@openbrod/migace-core';
import { PGLITE, probeValues } from '@openbrod/migace-postgresql';

const opened: Database[] = [];

afterEach(async () => {
    await Promise.all(opened.splice(0).map(each => each.close()));
});

async function databaseWith(...sql: string[]): Promise<Database> {
    const database = await PGLITE.create();
    opened.push(database);
    await database.send(sql.join(';\n'));
    return database;
}

const ORDERS = 'create table orders (id bigint primary key, status varchar(20) not null, ship_by date)';
const SHIPMENT = 'create table shipment (order_id bigint primary key references orders, ship_by date)';
const COPY = 'insert into shipment (order_id, ship_by) select id, ship_by from orders where ship_by is not null';
const SHIP_BY = [{ table: 'orders', column: 'ship_by' }];
const all = () => true;
const count = async (database: Database, sql: string) => Number((await database.query(`select count(*) as n from ${sql}`))[0].n);

// M7.35-AC-01
describe('The values that a proof writes into a column that goes', () => {
    test('two rows before the phase start, and after it a new row and a change of the second: three days that the table did not have', async () => {
        const database = await databaseWith(ORDERS, "insert into orders values (1, 'NEW', date '2027-01-05')");

        const probes = await probeValues(database, 'public', 'mig_', SHIP_BY, all);
        expect(probes.tables).toEqual(['orders']);
        expect((await database.query('select ship_by::text as day from orders order by ship_by')).map(row => row.day)).toEqual(['2027-01-05', '2071-01-01', '2071-01-02']);

        await probes.writeBetween();
        expect((await database.query('select ship_by::text as day from orders order by ship_by')).map(row => row.day)).toEqual(['2027-01-05', '2071-01-01', '2071-01-03', '2071-01-04']);
    });

    test('a copy in the phase start alone: the day of before arrived, the two of afterwards did not, and the part behind which the day was first found elsewhere is named', async () => {
        const database = await databaseWith(ORDERS);
        const probes = await probeValues(database, 'public', 'mig_', SHIP_BY, all);

        await database.send(SHIPMENT);
        await probes.afterPart('20270111-0900-shipment, part shipment-create');
        await database.send(COPY);
        await probes.afterPart('20270111-0900-shipment, part shipment-copy-ship-by');
        await probes.afterPart('20270111-0900-shipment, part something-else');
        await probes.writeBetween();
        await database.send('alter table orders drop column ship_by');

        expect(await probes.lost()).toEqual([{ table: 'orders', column: 'ship_by', part: '20270111-0900-shipment, part shipment-copy-ship-by', arrived: ['shipment.ship_by'], missing: ['added', 'changed'] }]);
    });

    // Found by the tester on 1 January 2027: the search called each row "x" and asked for to_jsonb(x), which PostgreSQL reads as a column of that name.
    test('a table with a column that has the name of the row in the search, x, is searched like every other', async () => {
        const database = await databaseWith(ORDERS, 'create table place (id bigint primary key, x date, migace_row date)');
        const probes = await probeValues(database, 'public', 'mig_', SHIP_BY, all);

        await database.send('insert into place (id, x, migace_row) select id, ship_by, ship_by from orders');
        await probes.afterPart('20270111-0900-place, part copy');
        await probes.writeBetween();
        await database.send('alter table orders drop column ship_by');

        expect(await probes.lost()).toEqual([{ table: 'orders', column: 'ship_by', part: '20270111-0900-place, part copy', arrived: ['place.migace_row', 'place.x'], missing: ['added', 'changed'] }]);
    });

    // Found by the tester on 2 January 2027: a column whose value a trigger of the application sets, such as the time of the last
    // change, could never be renamed in a rolling upgrade. The proof asked for the day that it wrote, which the trigger had
    // replaced at once: the older version does not keep that value either.
    test('a value that a trigger of the application replaces when it is written is not asked for: only what the column kept can be lost', async () => {
        const STAMP = `create function stamp() returns trigger language plpgsql as $$ begin new.ship_by := date '2030-06-01'; return new; end $$;
            create trigger stamp before update on orders for each row execute function stamp()`;
        const database = await databaseWith(ORDERS);
        const probes = await probeValues(database, 'public', 'mig_', SHIP_BY, all);
        await database.send(`${STAMP};\n${SHIPMENT};\n${COPY}`);
        await probes.afterPart('20270111-0900-shipment, part shipment-copy-ship-by');

        await probes.writeBetween();
        await database.send(`${COPY} on conflict (order_id) do update set ship_by = excluded.ship_by; alter table orders drop column ship_by`);

        // The new row arrived, and the change was replaced by the trigger: nothing that the column held is missing.
        expect(await probes.lost()).toEqual([]);
    });

    test('a trigger that replaces the value of a new row too leaves nothing to ask for', async () => {
        const database = await databaseWith(ORDERS);
        const probes = await probeValues(database, 'public', 'mig_', SHIP_BY, all);
        await database.send(`create function stamp() returns trigger language plpgsql as $$ begin new.ship_by := date '2030-06-01'; return new; end $$;
            create trigger stamp before insert or update on orders for each row execute function stamp();\n${SHIPMENT};\n${COPY}`);

        await probes.writeBetween();
        await database.send('alter table orders drop column ship_by');

        expect(await probes.lost()).toEqual([]);
    });

    test('with such a trigger a new row that does not arrive is still a finding, and names the new row alone', async () => {
        const STAMP = `create function stamp() returns trigger language plpgsql as $$ begin new.ship_by := date '2030-06-01'; return new; end $$;
            create trigger stamp before update on orders for each row execute function stamp()`;
        const database = await databaseWith(ORDERS);
        const probes = await probeValues(database, 'public', 'mig_', SHIP_BY, all);
        await database.send(`${STAMP};\n${SHIPMENT};\n${COPY}`);

        await probes.writeBetween();
        await database.send('alter table orders drop column ship_by');

        expect((await probes.lost()).map(each => each.missing)).toEqual([['added']]);
    });

    test('a second copy that takes new rows and not the changed ones loses the change alone; one that takes both loses nothing; and a column whose values go nowhere is no finding', async () => {
        const play = async (...finish: string[]) => {
            const database = await databaseWith(ORDERS);
            const probes = await probeValues(database, 'public', 'mig_', SHIP_BY, all);
            await database.send(`${SHIPMENT};\n${COPY}`);
            await probes.writeBetween();
            await database.send([...finish, 'alter table orders drop column ship_by'].join(';\n'));
            return probes.lost();
        };

        expect((await play(`${COPY} on conflict do nothing`)).map(each => each.missing)).toEqual([['changed']]);
        expect(await play(`${COPY} on conflict (order_id) do update set ship_by = excluded.ship_by`)).toEqual([]);

        const database = await databaseWith(ORDERS);
        const probes = await probeValues(database, 'public', 'mig_', SHIP_BY, all);
        await probes.writeBetween();
        await database.send('alter table orders drop column ship_by');
        expect(await probes.lost()).toEqual([]);
    });

    test('the day is found as the day of a time stamp, and a number in a wider type', async () => {
        const database = await databaseWith('create table orders (id bigint primary key, ship_by date, total integer)');
        const probes = await probeValues(database, 'public', 'mig_', [...SHIP_BY, { table: 'orders', column: 'total' }], all);
        await database.send('alter table orders add column ship_at timestamptz, add column total_cents numeric(12, 2); update orders set ship_at = ship_by, total_cents = total');
        await probes.writeBetween();
        await database.send('alter table orders drop column ship_by, drop column total');

        expect((await probes.lost()).map(each => [each.column, each.arrived])).toEqual([['ship_by', ['orders.ship_at']], ['total', ['orders.total_cents']]]);
    });

    test('a row after the phase start is written with the columns of the older release: a new mandatory column gets no value from the proof, the database refuses the row as it refuses that of the older version, and nothing is found', async () => {
        const database = await databaseWith(ORDERS);
        const probes = await probeValues(database, 'public', 'mig_', SHIP_BY, (table, column) => column !== 'language');
        await database.send(`alter table orders add column language varchar(20) not null default 'unknown'; alter table orders alter column language drop default; ${SHIPMENT}; ${COPY}`);

        await probes.writeBetween();
        expect(await count(database, 'orders')).toBe(2);
        await database.send('alter table orders drop column ship_by');

        expect(await probes.lost()).toEqual([]);
    });

    test('a value that the database has already is not taken: the proof takes the next ones', async () => {
        const database = await databaseWith(ORDERS, "create table note (id bigint primary key, said text); insert into note values (1, 'by 2071-01-02 at the latest'), (2, '2071-01-04')");

        await probeValues(database, 'public', 'mig_', SHIP_BY, all);

        // The second try starts behind the four values of the first.
        expect((await database.query('select ship_by::text as day from orders order by ship_by')).map(row => row.day)).toEqual(['2071-01-05', '2071-01-06']);
    });

    test('no row is written for a column of a foreign key, a computed column, a type without room for a value of its own, a column that the table does not have, and a value that the database refuses', async () => {
        const database = await databaseWith('create table customer (id bigint primary key)',
            "create table orders (id bigint primary key, customer_id bigint references customer, paid boolean, doubled bigint generated always as (id * 2) stored, ship_by date check (ship_by < date '2030-01-01'))");

        const probes = await probeValues(database, 'public', 'mig_',
            ['customer_id', 'paid', 'doubled', 'ship_by', 'gone'].map(column => ({ table: 'orders', column })), all);

        expect(probes.tables).toEqual([]);
        expect(await count(database, 'orders')).toBe(0);
        await probes.writeBetween();
        await probes.afterPart('a part');
        expect(await probes.lost()).toEqual([]);
    });

    test('an upgrade that leaves no table of its own is searched too: nothing arrived anywhere, and nothing is reported, because no value of before did', async () => {
        const database = await databaseWith(ORDERS, 'create table mig_log (id bigint primary key, message text)');
        const probes = await probeValues(database, 'public', 'mig_', SHIP_BY, all);
        await probes.writeBetween();
        await database.send('drop table orders');
        await probes.afterPart('20270111-0900-orders, part drop');

        expect(await probes.lost()).toEqual([]);
    });

    test('the tables of the ledger are not searched, and a column whose row cannot be changed after the phase start is no finding', async () => {
        const database = await databaseWith(ORDERS, 'create table mig_log (id bigint primary key, message text)');
        const probes = await probeValues(database, 'public', 'mig_', SHIP_BY, all);
        await database.send("insert into mig_log select 1, 'copied ' || ship_by from orders limit 1");
        await probes.afterPart('a part');
        // The older version can no longer write the column: the comparison of the schemas reports that, not this search.
        await database.send(`${SHIPMENT}; ${COPY}; alter table orders drop column ship_by`);
        await probes.writeBetween();

        expect(await probes.lost()).toEqual([]);
    });
});
