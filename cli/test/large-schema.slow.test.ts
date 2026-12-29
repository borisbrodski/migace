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
