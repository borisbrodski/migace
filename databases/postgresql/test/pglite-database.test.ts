import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Database } from '@openbrod/migace-core';
import { describeEngine, ENGINE, installedPackage, LOCKS_OF_A_TRANSACTION, PGLITE, pgliteWatchedBy, WATCH_OF_A_COMMAND } from '../src/pglite-database.js';
import { PostgresqlSchemaReader } from '../src/schema-reader.js';
import { watcher } from '../src/still-waiting.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';

const opened: Database[] = [];

async function database(): Promise<Database> {
    const created = await PGLITE.create();
    opened.push(created);
    return created;
}

afterEach(async () => {
    await Promise.all(opened.splice(0).map(each => each.close()));
});

const SHOP = `
    create schema shop;
    create table shop.customer (id bigint primary key, name varchar(100) not null, note text);
    create table shop.orders (id bigint primary key, customer_id bigint not null references shop.customer, status varchar(20));
    insert into shop.customer values (1, 'Jo O''Neil', e'two\\nlines'), (2, 'Ann', null);
    insert into shop.orders values (10, 1, 'shipped '), (11, 2, 'Paid');
`;

const model = (target: Database) => new PostgresqlSchemaReader((sql, parameters) => target.query(sql, parameters), { schema: 'shop' }).read();
const content = async (target: Database) => [
    ...await target.query('select * from shop.customer order by id'),
    ...await target.query('select * from shop.orders order by id'),
];

// M5.1-AC-23, M5.1-AC-24
describe('A database of PGlite', () => {
    test('is created empty, takes statements, gives rows and notices, and reads rows with parameters', async () => {
        const target = await database();
        const notices: string[] = [];

        expect(await target.query("select count(*)::integer as tables from pg_tables where schemaname not in ('pg_catalog', 'information_schema')")).toEqual([{ tables: 0 }]);
        await target.send('create table t (id integer); insert into t values (1), (2)');
        expect(await target.send("do $$ begin raise notice 'hello'; end $$; select count(*)::integer as rows from t", message => notices.push(message)))
            .toEqual([{ rows: 2 }]);
        expect(notices).toEqual(['hello']);
        expect(await target.query('select id from t where id > $1', [1])).toEqual([{ id: 2 }]);
    });

    // M6.5-AC-16
    test('is a copy of one new cluster that the process keeps, and its own database: a new cluster for each took four times as long', async () => {
        const [first, second, third] = await Promise.all([database(), database(), database()]);
        const cluster = (target: typeof first) => target.query('select system_identifier::text as id from pg_control_system()');

        await first.send('create table only_here (id integer)');

        expect(await cluster(second)).toEqual(await cluster(first));
        expect(await cluster(third)).toEqual(await cluster(first));
        const tables = "select count(*)::integer as tables from pg_tables where tablename = 'only_here'";
        expect([await first.query(tables), await second.query(tables), await third.query(tables)]).toEqual([[{ tables: 1 }], [{ tables: 0 }], [{ tables: 0 }]]);
    });

    test('loads a file of SQL', async () => {
        const target = await database();

        await target.load(SHOP);

        expect(await content(target)).toHaveLength(4);
    });

    // M7.2-AC-22: a path writes a dump after every step and goes on with the same database
    test('can be changed after it was written as a dump', async () => {
        const target = await database();
        await target.load(SHOP);

        await target.dump();
        await target.send('create table shop.after_the_dump (id bigint)');

        expect(await target.query("select count(*)::integer as tables from pg_tables where tablename = 'after_the_dump'")).toEqual([{ tables: 1 }]);
    });

    // M5.1-AC-26
    test('is written as a dump, which loads into a new database and gives the same model and the same rows', async () => {
        const first = await database();
        await first.load(SHOP);
        await first.send("select set_config('search_path', '', false)");

        const dump = await first.dump();
        const second = await database();
        await second.load(dump);

        expect(dump).toMatch(/^INSERT INTO shop\.orders VALUES/m);
        expect(dump).not.toMatch(/OWNER TO|GRANT /);
        expect(await model(second)).toEqual(await model(first));
        expect(await content(second)).toEqual(await content(first));
    });

    // M5.1-AC-21
    test('says which PostgreSQL it is', async () => {
        const { version } = installedPackage('@electric-sql/pglite');

        expect(await PGLITE.describe()).toEqual({ text: `PostgreSQL 18.7 (PGlite ${version})`, majorVersion: 18 });
    });

    // M6.5-AC-16
    test('is asked for its version once in a process: the answer is kept, since starting a database takes about a second', async () => {
        expect(await PGLITE.describe()).toBe(await PGLITE.describe());
    });

    // M9.1-AC-08, M7.4-AC-05: mig compile and mig config say on which PostgreSQL the tool works, and start no database for it.
    test('knows its version without starting a database: the version of PostgreSQL belongs to the version of PGlite', async () => {
        const created = vi.spyOn(PGlite, 'create');
        try {
            const answer = await describeEngine();

            expect(created).not.toHaveBeenCalled();
            expect(answer).toEqual({ text: `PostgreSQL ${ENGINE.postgresql} (PGlite ${ENGINE.pglite})`, majorVersion: 18 });
        } finally {
            created.mockRestore();
        }
    });

    test('the version that it knows is the one that a database of the installed PGlite reports', async () => {
        const [{ version }] = await (await database()).query("select current_setting('server_version') as version");

        // After an upgrade of PGlite: write the new pair into ENGINE.
        expect({ pglite: installedPackage('@electric-sql/pglite').version, postgresql: version }).toEqual(ENGINE);
    });

    test('asks a database when another PGlite is installed than the one it knows', async () => {
        const created = vi.spyOn(PGlite, 'create');
        try {
            const answer = await describeEngine({ pglite: '0.0.1', postgresql: '1.0' });

            expect(created).toHaveBeenCalled();
            expect(answer.text).toBe(`PostgreSQL ${ENGINE.postgresql} (PGlite ${ENGINE.pglite})`);
        } finally {
            created.mockRestore();
        }
    });
});

// M5.1-AC-27
// Found by the tester on 2 January 2027: a column sorted in German or Swedish could not be used. The database in memory has the
// rules of ICU, and not the collations that initdb makes of them on a server: `collation "de-x-icu" … does not exist`.
describe('The collation of a language, as initdb names it on a server', () => {
    test('is there when a statement asks for it: in a table, as a dump writes it, in a question, and for a language with its country', async () => {
        const shop = await database();

        await shop.send('create table book (id bigint primary key, title varchar(40) collate "de-x-icu")');
        await shop.load('create table author (id bigint primary key, name text COLLATE pg_catalog."sv-x-icu");');
        await shop.send("insert into book values (1, 'Zebra'), (2, 'Äpfel'), (3, 'Apfel')");

        expect((await shop.query('select title from book order by title collate "de-DE-x-icu"')).map(row => row.title)).toEqual(['Apfel', 'Äpfel', 'Zebra']);
        expect((await shop.query("select collname::text as name, collprovider::text as provider from pg_collation where collname like '%-x-icu' and collname <> 'und-x-icu' order by 1")))
            .toEqual([{ name: 'de-DE-x-icu', provider: 'i' }, { name: 'de-x-icu', provider: 'i' }, { name: 'sv-x-icu', provider: 'i' }]);
    });

    test('a session that only reads, as that of a dry run, is not stopped by it: a text that only names the collation goes through', async () => {
        const shop = await database();
        await shop.send('set default_transaction_read_only = on');

        expect(await shop.send(`select 'create table book (title text collate "fr-x-icu")' as text`)).toEqual([{ text: 'create table book (title text collate "fr-x-icu")' }]);
        await shop.send('set default_transaction_read_only = off');
    });

    test('a name that is no tag of a language is refused with the words of PostgreSQL, as on a server', async () => {
        const shop = await database();

        await expect(shop.send('create table book (title text collate "no such thing-x-icu")')).rejects.toThrow('collation "no such thing-x-icu" for encoding "UTF8" does not exist');
    });
});

describe('The PGlite of MIG-Ace', () => {
    const packageOf = (file: string) => JSON.parse(fs.readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8')) as Record<string, Record<string, string>>;

    test('is the same version for the tool and for the tests of every package, and its tools belong to it', () => {
        const tool = packageOf('../package.json').dependencies;
        const tests = packageOf('../../../migql/package.json').devDependencies;
        const installed = installedPackage;

        expect(tool['@electric-sql/pglite']).toMatch(/^\d+\.\d+\.\d+$/);
        expect(tests['@electric-sql/pglite']).toBe(tool['@electric-sql/pglite']);
        expect(installed('@electric-sql/pglite').version).toBe(tool['@electric-sql/pglite']);
        expect(installed('@electric-sql/pglite-tools').version).toBe(tool['@electric-sql/pglite-tools']);
        expect(installed('@electric-sql/pglite-tools').peerDependencies?.['@electric-sql/pglite']).toBe(tool['@electric-sql/pglite']);
    });
});

// M7.27-AC-03
describe('The locks of one transaction', () => {
    const locks = async (database: { query: (sql: string) => Promise<Array<Record<string, unknown>>> }) => (await database.query('show max_locks_per_transaction'))[0].max_locks_per_transaction;

    test('have room for a schema of twenty thousand tables: in the first database, in every later one, and in one that comes back from its files', async () => {
        const [first, later] = [await PGLITE.create(), await PGLITE.create()];
        const back = await PGLITE.restore!(await later.keep!());

        expect(LOCKS_OF_A_TRANSACTION).toBe(1024);
        expect([await locks(first), await locks(later), await locks(back)]).toEqual(['1024', '1024', '1024']);
        await Promise.all([first, later, back].map(each => each.close()));
    });

    test('have that room in a database that comes back from files which an earlier version kept, with the room that PostgreSQL has by itself', async () => {
        const old = await PGlite.create();
        expect((await old.query('show max_locks_per_transaction')).rows).toEqual([{ max_locks_per_transaction: '64' }]);
        const files = new Uint8Array(await (await old.dumpDataDir('gzip')).arrayBuffer());
        await old.close();

        const back = await PGLITE.restore!(files);

        expect(await locks(back)).toBe('1024');
        await back.close();
    });
});

// M8.2-AC-02
describe('A database that is kept as its files', () => {
    test('comes back with everything it had, as another database, and the first one goes on', async () => {
        const first = await PGLITE.create();
        await first.send("create table orders (id bigint primary key, note varchar(200)); insert into orders values (1, 'kept')");

        const files = await first.keep!();
        await first.send('drop table orders');
        const second = await PGLITE.restore!(files);

        expect(await second.query('select id, note from orders')).toEqual([{ id: 1, note: 'kept' }]);
        await second.send('alter table orders add column later date');
        expect(await first.query("select count(*)::int as tables from pg_tables where tablename = 'orders'")).toEqual([{ tables: 0 }]);
        // The files are small enough to keep one for each snippet that is edited.
        expect(files.byteLength).toBeLessThan(8 * 1024 * 1024);
        await first.close();
        await second.close();
    });

    test('files that are no database are refused', async () => {
        await expect(PGLITE.restore!(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow();
    });
});

// M7.25-AC-01
describe('A database in memory that does not answer', () => {
    test('is named with what it is doing: every call of a database is watched', async () => {
        const file = path.join(temporaryFolder('migace-waiting-'), 'said.txt');
        const watch = watcher({ after: 300, to: file });
        const database = await pgliteWatchedBy(watch).create();

        // PostgreSQL sleeps in the thread of the command: nothing else runs there meanwhile.
        await database.send('select pg_sleep(1)');
        await database.query('select 1 as one');
        await database.close();
        watch.end();

        expect(fs.readFileSync(file, 'utf8').split('\n')[0]).toMatch(/^mig: the PostgreSQL in memory has been running a statement for \d+ seconds? and has not answered\./);
    });

    test('the databases of a command are watched, with a notice on the error output after half a minute', () => {
        expect(WATCH_OF_A_COMMAND).toEqual({ after: 30_000, to: 2 });
    });
});
