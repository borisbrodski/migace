import type { Database } from '@openbrod/migace-core';
import { PGLITE } from '@openbrod/migace-postgresql';
import { afterEach, describe, expect, test } from 'vitest';

const databases: Database[] = [];
afterEach(async () => {
    await Promise.all(databases.splice(0).map(database => database.close()));
});

async function database(): Promise<Database> {
    const created = await PGLITE.create();
    databases.push(created);
    return created;
}

// M7.25-AC-01
describe('A schema of a thousand tables', () => {
    test('is dumped, and the dump gives the same tables with their rows again', async () => {
        const large = await database();
        // In portions: PostgreSQL has a limit for the locks of one transaction.
        for (let first = 0; first < 1000; first += 100) {
            await large.send(Array.from({ length: 100 }, (_, index) => first + index)
                .map(table => `create table shelf_${table} (id bigint primary key, title text not null); create index ix_shelf_${table}_title on shelf_${table} (title); `
                    + `insert into shelf_${table} values (1, 'first'), (2, 'second');`).join('\n'));
        }

        const dump = await large.dump();
        const loaded = await database();
        await loaded.load(dump);

        expect(await loaded.query("select count(*)::int as tables from pg_tables where schemaname = 'public'")).toEqual([{ tables: 1000 }]);
        expect(await loaded.query("select count(*)::int as indexes from pg_indexes where schemaname = 'public'")).toEqual([{ indexes: 2000 }]);
        // A loaded dump leaves an empty search path in its session.
        expect(await loaded.query('select title from public.shelf_999 order by id')).toEqual([{ title: 'first' }, { title: 'second' }]);
    }, 120_000);
});

// M7.27-AC-03: with the locks that PostgreSQL has by itself, a schema of 3,500 tables did not load.
describe('A schema of four thousand tables', () => {
    test('is dumped and loaded: the load of a dump is one transaction, which holds a lock for every table and index', async () => {
        const large = await database();
        for (let first = 0; first < 4000; first += 100) {
            await large.send(Array.from({ length: 100 }, (_, index) => first + index)
                .map(table => `create table shelf_${table} (id bigint primary key, title text not null); create index ix_shelf_${table}_title on shelf_${table} (title);`).join('\n'));
        }

        const loaded = await database();
        await loaded.load(await large.dump());

        expect(await loaded.query("select count(*)::int as tables from pg_tables where schemaname = 'public'")).toEqual([{ tables: 4000 }]);
    }, 300_000);
});

/** A name of the longest size that PostgreSQL takes, 63 characters, that starts as given. */
const long = (start: string) => `${start}_`.padEnd(63, 'x');

/** Dumps a database that the statements made, loads the dump into a new one, and gives that one. */
async function dumpedAndLoaded(...statements: string[]): Promise<Database> {
    const made = await database();
    for (const statement of statements) {
        await made.send(statement);
    }
    const loaded = await database();
    await loaded.load(await made.dump());
    return loaded;
}

// M7.27-AC-05: every statement of pg_dump that is longer than one piece of 8 KiB hung, not only the list of many tables.
describe('A schema for which pg_dump sends a long statement', () => {
    test('one table with a thousand columns of long names is dumped: the query that reads its rows names every column', async () => {
        const columns = Array.from({ length: 1000 }, (_, index) => long(`shelf_number_${index}`));

        const loaded = await dumpedAndLoaded(
            `create table wide (${columns.map(column => `${column} integer`).join(', ')})`,
            `insert into wide (${columns[0]}, ${columns[999]}) values (1, 999)`,
        );

        expect(await loaded.query(`select ${columns[0]} as first, ${columns[999]} as last from public.wide`)).toEqual([{ first: 1, last: 999 }]);
        expect(await loaded.query("select count(*)::int as columns from information_schema.columns where table_name = 'wide'")).toEqual([{ columns: 1000 }]);
    }, 120_000);

    test('tables with names of 63 characters in a schema with such a name are dumped', async () => {
        const schema = long('archive_of_the_shop');
        const tables = Array.from({ length: 200 }, (_, index) => long(`orders_of_the_year_${index}`));

        const loaded = await dumpedAndLoaded(
            `create schema ${schema}`,
            tables.map(table => `create table ${schema}.${table} (id bigint primary key, title text not null); insert into ${schema}.${table} values (1, 'first');`).join('\n'),
        );

        expect(await loaded.query(`select count(*)::int as tables from pg_tables where schemaname = '${schema}'`)).toEqual([{ tables: 200 }]);
        expect(await loaded.query(`select title from ${schema}.${tables[199]}`)).toEqual([{ title: 'first' }]);
    }, 120_000);

    test('three tables with hundreds of foreign keys, indexes and triggers are dumped', async () => {
        const columns = Array.from({ length: 200 }, (_, index) => `book_${index}`);

        const loaded = await dumpedAndLoaded(
            'create table book (id bigint primary key)',
            'create function nothing() returns trigger language plpgsql as $$ begin return new; end $$',
            ...['shelf', 'box'].flatMap(table => [
                `create table ${table} (id bigint primary key, ${columns.map(column => `${column} bigint`).join(', ')})`,
                columns.map(column => `alter table ${table} add constraint ${long(`fk_${table}_${column}`)} foreign key (${column}) references book; `
                    + `create index ${long(`ix_${table}_${column}`)} on ${table} (${column}); `
                    + `create trigger ${long(`trg_${table}_${column}`)} before update of ${column} on ${table} for each row execute function nothing();`).join('\n'),
            ]),
        );

        const counted = async (what: string) => (await loaded.query(`select count(*)::int as found from ${what}`))[0].found;
        expect(await counted("pg_constraint where contype = 'f'")).toBe(400);
        expect(await counted("pg_indexes where schemaname = 'public' and indexname like 'ix_%'")).toBe(400);
        expect(await counted('pg_trigger where not tgisinternal')).toBe(400);
    }, 120_000);
});
