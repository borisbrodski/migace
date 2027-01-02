import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, test } from 'vitest';
import { LOCKS_OF_A_TRANSACTION, openForNames, PGLITE, statesOfParts, workerDatabases, type WorkerDatabases } from '../src/index.js';
import { happensWithin } from '../../../tools/testing/time.js';

const started: WorkerDatabases[] = [];
function databases(): WorkerDatabases {
    const created = workerDatabases();
    started.push(created);
    return created;
}
afterEach(async () => {
    await Promise.all(started.splice(0).map(each => each.end()));
});

/** The longest time in which the process could do nothing else, while some work was awaited. */
async function longestGap(work: () => Promise<unknown>): Promise<number> {
    let last = performance.now();
    let longest = 0;
    const timer = setInterval(() => {
        const now = performance.now();
        longest = Math.max(longest, now - last);
        last = now;
    }, 5);
    try {
        await work();
    } finally {
        clearInterval(timer);
    }
    return longest;
}

// M8.2-AC-01
describe('Databases in a thread of their own', () => {
    test('a database takes statements and questions like one in the process', async () => {
        const database = await databases().create();

        await database.send('create table orders (id bigint primary key, note varchar(200)); insert into orders values (1, $$kept$$), (2, null)');

        expect(await database.send('select id from orders order by id')).toEqual([{ id: 1 }, { id: 2 }]);
        // Of several statements, the rows are those of the last.
        expect(await database.send('select 1 as one; select 2 as two')).toEqual([{ two: 2 }]);
        expect(await database.query('select note from orders where id = $1', [1])).toEqual([{ note: 'kept' }]);
        await database.load('alter table orders add column later date');
        expect(await database.query("select count(*)::int as columns from information_schema.columns where table_name = 'orders'")).toEqual([{ columns: 3 }]);
    });

    // Found by the tester on 2 January 2027: the database in memory has no collations of languages, which a server has from initdb.
    test('a database has the collation of a language when a statement names it, as a database of the process has', async () => {
        const database = await databases().create();

        await database.send('create table book (id bigint primary key, title varchar(40) collate "de-x-icu")');

        expect(await database.query('select count(*)::integer as books from book where title < $1 collate "sv-x-icu"', ['x'])).toEqual([{ books: 0 }]);
    });

    test('the process is free while a database starts and while it works: that is what the thread is for', async () => {
        const provider = databases();

        const starting = await longestGap(() => provider.create());
        const database = await provider.create();
        const working = await longestGap(() => database.send("select count(*) from generate_series(1, 3000000) as n where md5(n::text) like 'a%'"));

        // In the process, the first database keeps everything else waiting for more than a second, and this query for as long as it runs.
        happensWithin('the thread of the caller goes on while a database starts in its own thread', starting, 400);
        happensWithin('the thread of the caller goes on while a database works in its own thread', working, 400);
    });

    test('an error of PostgreSQL comes back as it was, with its code and the character at which PostgreSQL stopped', async () => {
        const database = await databases().create();

        const error = await database.send('update no_such_table set a = 1').then(() => undefined, (caught: Error & { code?: string, position?: string }) => caught);

        expect(error).toBeInstanceOf(Error);
        expect(error?.message).toBe('relation "no_such_table" does not exist');
        expect(error?.code).toBe('42P01');
        expect(error?.position).toBe('8');
        // The database goes on.
        expect(await database.query('select 1 as one')).toEqual([{ one: 1 }]);
    });

    test('a database is kept as its files and comes back from them, and each database is its own', async () => {
        const provider = databases();
        const first = await provider.create();
        await first.send('create table orders (id bigint)');

        const files = await first.keep!();
        const second = await provider.restore!(files);
        await second.send('create table customer (id bigint)');
        const tables = (database: typeof first) => database.query("select tablename from pg_tables where schemaname = 'public' order by 1");

        expect(await tables(first)).toEqual([{ tablename: 'orders' }]);
        expect(await tables(second)).toEqual([{ tablename: 'customer' }, { tablename: 'orders' }]);
        await expect(provider.restore!(new Uint8Array([1, 2, 3]))).rejects.toThrow();
    });

    test('a database that is closed takes nothing more, and the others go on', async () => {
        const provider = databases();
        const [one, other] = [await provider.create(), await provider.create()];

        await one.close();

        await expect(one.query('select 1')).rejects.toThrow('The database is closed.');
        expect(await other.query('select 1 as one')).toEqual([{ one: 1 }]);
    });

    test('when the databases are ended, what was asked and not answered fails, and a later database starts a new thread', async () => {
        const provider = databases();
        const database = await provider.create();
        const failed = expect(database.send('select pg_sleep(30)')).rejects.toThrow('The databases were ended.');

        await provider.end();

        await failed;
        expect(await (await provider.create()).query('select 2 as two')).toEqual([{ two: 2 }]);
    });

    test('a thread that fails answers everything that was asked with its failure, and the next database starts a new thread', async () => {
        const provider = workerDatabases({ file: new URL('./fixtures/failing-thread.mjs', import.meta.url) });
        started.push(provider);

        const [first, second] = await Promise.allSettled([provider.create(), provider.create()]);

        expect([first, second].map(each => (each.status === 'rejected' ? (each.reason as Error).message : 'created')))
            .toEqual(['The thread of the databases failed: the thread has a defect', 'The thread of the databases failed: the thread has a defect']);
        await expect(provider.create()).rejects.toThrow('The thread of the databases failed: the thread has a defect');
    });

    test('are the PostgreSQL of the process, by their description, and give no dump', async () => {
        const provider = databases();

        expect(await provider.describe()).toEqual(await PGLITE.describe());
        await expect((await provider.create()).dump()).rejects.toThrow('A database in a thread of its own gives no dump.');
    });

    // M8.2-AC-09: a call there and back for every statement waits for the thread that asks, which has other work.
    test('the run of the parts of a snippet happens in the thread, with one call, when the thread is given the code for it', async () => {
        const provider = workerDatabases({ run: new URL('./fixtures/run-there.mjs', import.meta.url) });
        started.push(provider);
        const database = await provider.create();
        const before = provider.calls();

        const result = await statesOfParts(database, 'shop', 'mig_', [{ steps: [{ sql: 'select 1' }] }, { steps: [{ sql: 'select 2' }] }]);

        expect(provider.calls() - before).toBe(1);
        // Maps come back as maps.
        expect(result.before.map(names => [...names].map(([table, columns]) => [table, [...columns]]))).toEqual([
            [['shop/mig_', [['version', 'asked there']]]], [['shop/mig_', [['version', 'asked there']]]],
        ]);
    });

    test('without that code the run asks the thread statement by statement, and the result is the same', async () => {
        const provider = workerDatabases({ run: undefined });
        started.push(provider);
        const database = await provider.create();
        await database.send('create table orders (id bigint)');
        await openForNames(database, 'public', 'mig_');
        const before = provider.calls();

        const result = await statesOfParts(database, 'public', 'mig_', [{ steps: [{ sql: 'alter table orders add column note text' }] }, { steps: [{ sql: 'select 1' }] }]);

        expect(provider.calls() - before).toBeGreaterThan(3);
        expect(result.before.map(names => [...names.get('orders')!.keys()])).toEqual([['id'], ['id', 'note']]);
    });

    test('the names before the parts of a snippet are the same as with a database in the process', async () => {
        const schema = 'create table orders (id bigint primary key, total_cents bigint not null); create view v_totals as select id, total_cents from orders';
        const parts = [{ steps: [{ sql: 'alter table orders add column ship_by date' }] }, { steps: [{ sql: 'alter table orders drop column total_cents', columns: ['orders.total_cents'] }] },
            { steps: [{ sql: 'update order_items set quantity = 1' }] }];
        const names = async (provider: typeof PGLITE) => {
            const database = await provider.create();
            await database.send(schema);
            await openForNames(database, 'public', 'mig_');
            const result = await statesOfParts(database, 'public', 'mig_', parts);
            await database.close();
            return { ...result, before: result.before.map(each => [...each].map(([table, columns]) => [table, [...columns]])) };
        };

        const inAThread = await names(databases());

        expect(inAThread).toEqual(await names(PGLITE));
        expect(inAThread.stopped).toEqual({ part: 2, message: 'relation "order_items" does not exist', missing: { kind: 'table', name: 'order_items' }, at: { step: 0, position: 8 } });
    });
});

// M7.27-AC-03
test('the databases of the thread, which is a file of its own, have as much room for the locks of one transaction as those of a command', async () => {
    const provider = databases();
    const locks = async (database: { query: (sql: string) => Promise<Array<Record<string, unknown>>> }) => (await database.query('show max_locks_per_transaction'))[0].max_locks_per_transaction;

    const [first, later] = [await provider.create(), await provider.create()];
    const back = await provider.restore!(await later.keep!());

    expect([await locks(first), await locks(later), await locks(back)]).toEqual(Array(3).fill(String(LOCKS_OF_A_TRANSACTION)));

    // Files that an earlier version kept have the room that PostgreSQL has by itself.
    const old = await PGlite.create();
    const files = new Uint8Array(await (await old.dumpDataDir('gzip')).arrayBuffer());
    await old.close();
    expect(await locks(await provider.restore!(files))).toBe(String(LOCKS_OF_A_TRANSACTION));
});
