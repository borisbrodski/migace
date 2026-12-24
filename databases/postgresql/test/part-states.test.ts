import { afterEach, describe, expect, test } from 'vitest';
import type { Database } from '@openbrod/migace-core';
import { PGLITE, readNames, statesOfParts } from '../src/index.js';

const databases: Database[] = [];
afterEach(async () => {
    await Promise.all(databases.splice(0).map(database => database.close()));
});

const BEFORE = 'create table orders (id bigint primary key, total_cents bigint not null, note varchar(200)); create table customer (id bigint primary key, name text);';

async function bookshop(): Promise<Database> {
    const database = await PGLITE.create();
    databases.push(database);
    await database.send(BEFORE);
    return database;
}

const columns = (names: ReadonlyMap<string, ReadonlyMap<string, string>>, table: string) => [...(names.get(table)?.keys() ?? [])];
const run = (database: Database, ...parts: Array<string[] | undefined>) => statesOfParts(database, 'public', 'mig_', parts.map(sql => (sql ? { sql } : { skipped: 'a native part for another database' })));

// M8.2-AC-03
describe('The names before each part of a snippet', () => {
    test('a column that an earlier part adds is known in the later parts, and not in the earlier ones', async () => {
        const database = await bookshop();

        const { before, stopped } = await run(database,
            ['alter table orders add column ship_by date'], ['update orders set ship_by = current_date'], ['alter table orders drop column note', 'create table review (id bigint primary key)'], ['delete from review']);

        expect(stopped).toBeUndefined();
        expect(before.map(names => columns(names, 'orders'))).toEqual([
            ['id', 'total_cents', 'note'], ['id', 'total_cents', 'note', 'ship_by'], ['id', 'total_cents', 'note', 'ship_by'], ['id', 'total_cents', 'ship_by'],
        ]);
        expect(before.map(names => names.has('review'))).toEqual([false, false, false, true]);
    });

    test('the database is afterwards as it was before: the parts ran in a transaction that was taken back', async () => {
        const database = await bookshop();
        const names = await readNames(database, 'public', 'mig_');

        await run(database, ['alter table orders add column ship_by date', 'drop table customer'], ['create table review (id bigint)']);

        expect(await readNames(database, 'public', 'mig_')).toEqual(names);
        // And a second run gives the same again.
        expect((await run(database, ['drop table customer'], ['select 1'])).before.map(each => each.has('customer'))).toEqual([true, false]);
    });

    test('a snippet without a part has no state, and changes nothing', async () => {
        expect(await run(await bookshop())).toEqual({ before: [] });
    });
});

// M8.2-AC-03, M8.2-AC-05, M8.2-AC-10
describe('A part that fails', () => {
    test('for a table that does not exist: the run stops there, and says which table PostgreSQL misses', async () => {
        const database = await bookshop();

        const { before, stopped } = await run(database, ['alter table orders add column ship_by date'], ['update order_items set quantity = 1'], ['alter table orders add column later text']);

        expect(stopped).toEqual({ part: 1, message: 'relation "order_items" does not exist', missing: { kind: 'table', name: 'order_items' } });
        // The parts behind it meet the state before the failed part: they are completed from it.
        expect(before.map(names => columns(names, 'orders'))).toEqual([['id', 'total_cents', 'note'], ['id', 'total_cents', 'note', 'ship_by'], ['id', 'total_cents', 'note', 'ship_by']]);
    });

    test('for a column that does not exist, in a change of the table and in a statement on its rows', async () => {
        expect((await run(await bookshop(), ['alter table orders drop column remark'])).stopped)
            .toEqual({ part: 0, message: 'column "remark" of relation "orders" does not exist', missing: { kind: 'column', name: 'remark', table: 'orders' } });
        expect((await run(await bookshop(), ['update orders set total_cents = totl * 2'])).stopped)
            .toEqual({ part: 0, message: 'column "totl" does not exist', missing: { kind: 'column', name: 'totl' } });
        expect((await run(await bookshop(), ['update orders o set note = c.nam from customer c where c.id = o.id'])).stopped)
            .toEqual({ part: 0, message: 'column c.nam does not exist', missing: { kind: 'column', name: 'nam' } });
    });

    test('for another reason: the run stops with what PostgreSQL said, and names no missing name', async () => {
        const { stopped } = await run(await bookshop(), ['alter table orders add column note text']);

        expect(stopped).toEqual({ part: 0, message: 'column "note" of relation "orders" already exists' });
    });

    test('leaves the database as it was, also for the next run', async () => {
        const database = await bookshop();
        const names = await readNames(database, 'public', 'mig_');

        await run(database, ['alter table orders add column ship_by date'], ['update nothing set x = 1']);

        expect(await readNames(database, 'public', 'mig_')).toEqual(names);
        expect((await run(database, ['alter table orders add column ship_by date'])).stopped).toBeUndefined();
    });
});

// M8.2-AC-05, M8.2-AC-06
describe('A part that is not run', () => {
    test('stops the run with its reason: the parts behind it meet the state before it', async () => {
        const database = await bookshop();

        const { before, stopped } = await run(database, ['alter table orders add column ship_by date'], undefined, ['alter table orders add column later text']);

        expect(stopped).toEqual({ part: 1, message: 'a native part for another database' });
        expect(before.map(names => columns(names, 'orders').length)).toEqual([3, 4, 4]);
    });
});

describe('A statement that cannot run in a transaction', () => {
    test('an index that is built or dropped concurrently is built and dropped in the plain way here: the names do not depend on it', async () => {
        const { before, stopped } = await run(await bookshop(),
            ['create index concurrently ix_orders_note on orders (note)'], ['create unique index concurrently if not exists ux_orders_id on orders (id)'], ['drop index concurrently ix_orders_note'], ['select 1']);

        expect(stopped).toBeUndefined();
        expect(before).toHaveLength(4);
    });
});
