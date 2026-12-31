import { afterEach, describe, expect, test } from 'vitest';
import type { Database, Plan, PlanPart, PlanSnippet, PlanTestRow } from '@openbrod/migace-core';
import { PGLITE } from '../src/pglite-database.js';
import { readModel, runOn } from '../src/proof.js';
import { writeScript } from '../src/script.js';
import { insertTestRows, runWithTestData } from '../src/test-data-run.js';

const opened: Database[] = [];

afterEach(async () => {
    await Promise.all(opened.splice(0).map(each => each.close()));
});

const part = (name: string, sql: string): PlanPart => ({ name, checksum: `v1:${name}`, verifyBefore: [], verifyAfter: [], steps: [{ sql, outsideTransaction: false }] });
const rowOf = (moment: 'before' | 'after', table: string, fill: 'all' | 'required', values: PlanTestRow['values'] = {}): PlanTestRow =>
    ({ moment, table, fill, values, file: 'migrations/x.migql.yaml', line: 9 });

let uid = 0;
function snippet(name: string, parts: PlanPart[], testData: PlanTestRow[] = [], writes: PlanSnippet['writes'] = { tables: [], all: false }): PlanSnippet {
    return { uid: `01JG00000000000000000000${String(++uid).padStart(2, '0')}`, name, slug: name.slice(14), parts, testData, writes };
}

const planOf = (...snippets: PlanSnippet[]): Plan => ({ ledgerPrefix: 'mig_', snippets, install: [], objects: [], extensions: [], findings: [] });

/** A baseline with a ledger of no snippet and the table orders with one row. */
async function baseline(...sql: string[]): Promise<Database> {
    const database = await PGLITE.create();
    opened.push(database);
    await runOn(database, writeScript(planOf()), 'public');
    await database.send(['create table orders (id bigint primary key, status varchar(20) not null)', "insert into orders values (1, 'PAID')", ...sql].join(';\n'));
    return database;
}

const statuses = (database: Database) => database.query('select id, status from orders order by id');

// M5.3-AC-07
describe('The rows of a new snippet', () => {
    test('of testdata-before are inserted before its first statement, those of testdata after its last', async () => {
        const database = await baseline();
        const plan = planOf(snippet('20260302-0900-tidy', [part('tidy', 'update orders set status = upper(trim(status))'), part('note', 'alter table orders add column note text')], [
            rowOf('before', 'orders', 'all', { status: { sql: "'shipped '" } }),
            rowOf('after', 'orders', 'all', { status: { sql: "'open '" } }),
            rowOf('after', 'orders', 'required', { status: { sql: "'x'" } }),
        ], { tables: ['orders'], all: false }));

        const result = await runWithTestData(database, writeScript(plan), plan, 'public', 'mig_');

        expect(result.failure).toBeUndefined();
        expect(await database.query('select id, status, note from orders order by id')).toEqual([
            { id: 1, status: 'PAID', note: null },
            { id: 9223372036854775805n, status: 'x', note: null },
            { id: 9223372036854775806n, status: 'open ', note: 'notenotenotenotenotenotenoteno' },
            { id: 9223372036854775807n, status: 'SHIPPED', note: null },
        ]);
        expect(result.tables).toEqual(['orders']);
    });

    // M7.32-AC-20: what a walk of the proof needs to know later, when it writes the rows of a snippet on a database that has more.
    test('the result names the columns that each new snippet had when its rows were written', async () => {
        const database = await baseline();
        const first = snippet('20260302-0900-note', [part('note', 'alter table orders add column note text')], [], { tables: [], all: false });
        const second = snippet('20260303-0900-gift', [part('gift', 'alter table orders add column gift text')], [], { tables: [], all: false });
        const plan = planOf(first, second);

        const result = await runWithTestData(database, writeScript(plan), plan, 'public', 'mig_');

        expect([...result.columns.get(first.uid)!].sort()).toEqual(['orders.id', 'orders.note', 'orders.status']);
        expect([...result.columns.get(second.uid)!].sort()).toEqual(['orders.gift', 'orders.id', 'orders.note', 'orders.status']);
    });
});

// M5.3-AC-06, M5.3-AC-08, M5.3-AC-28
describe('A snippet that is not new', () => {
    test('gets no rows; when only some of its parts are done, the report says that its rows were left out', async () => {
        const database = await baseline();
        const first = snippet('20260302-0900-a', [part('one', 'select 1'), part('two', 'select 2')], [rowOf('after', 'orders', 'all')]);
        await runOn(database, writeScript(planOf({ ...first, parts: [first.parts[0]] })), 'public');

        const result = await runWithTestData(database, writeScript(planOf(first)), planOf(first), 'public', 'mig_');

        expect(await statuses(database)).toEqual([{ id: 1, status: 'PAID' }]);
        expect(result.notes).toEqual(['20260302-0900-a: only some of its parts are done in the baseline; its test data was left out.']);
    });
});

// M5.3-AC-11
describe('A test row', () => {
    test('fires the triggers of its table', async () => {
        const database = await baseline('create table audit (status text)',
            "create function note_status() returns trigger language plpgsql as $$ begin insert into audit values (new.status); return new; end $$",
            'create trigger tr_orders_audit after insert on orders for each row execute function note_status()');
        const plan = planOf(snippet('20260302-0900-a', [part('p', 'select 1')], [rowOf('after', 'orders', 'all', { status: { sql: "'NEW'" } })]));

        await runWithTestData(database, writeScript(plan), plan, 'public', 'mig_');

        expect(await database.query('select status from audit')).toEqual([{ status: 'NEW' }]);
    });
});

describe('A run in which a part fails', () => {
    test('inserts no row after the failure, and reports the failure of the part', async () => {
        const database = await baseline();
        const plan = planOf(
            snippet('20260302-0900-a', [part('broken', 'alter table orders add column note text not null')]),
            snippet('20260303-0900-b', [part('review', 'create table review (id bigint primary key)')], [rowOf('after', 'review', 'all')]),
        );

        const { failure } = await runWithTestData(database, writeScript(plan), plan, 'public', 'mig_');

        expect(failure?.label).toBe('20260302-0900-a, part broken');
        expect(await database.query("select to_regclass('public.review') is null as gone")).toEqual([{ gone: true }]);
    });
});

describe('The rows of tables in a ring of foreign keys', () => {
    const ring = (foreignKey: string) => [part('shelf', 'create table shelf (id bigint primary key, top_box_id bigint not null)'),
        part('box', 'create table box (id bigint primary key, shelf_id bigint not null constraint fk_box_shelf references shelf)'), part('key', `alter table shelf add constraint fk_shelf_box ${foreignKey}`)];
    const KEY = 'foreign key (top_box_id) references box';
    const run = async (parts: PlanPart[], rows: PlanTestRow[]) => {
        const database = await baseline();
        const plan = planOf(snippet('20260302-0900-shelf', parts, rows));
        return { database, result: await runWithTestData(database, writeScript(plan), plan, 'public', 'mig_') };
    };

    // M6.4-AC-15
    test('have their references at the end, so that the coverage rule finds a full row', async () => {
        const { database, result } = await run([...ring(KEY), part('optional', 'alter table shelf alter column top_box_id drop not null')],
            [rowOf('after', 'shelf', 'all'), rowOf('after', 'shelf', 'required'), rowOf('after', 'box', 'all')]);

        expect(result).toMatchObject({ coverage: [], tables: ['box', 'shelf'] });
        expect(result.failure).toBeUndefined();
        expect(await database.query('select count(*)::int as rows, count(top_box_id)::int as set from shelf')).toEqual([{ rows: 2, set: 1 }]);
    });

    // M6.4-AC-16
    test('may be mandatory on both sides when a foreign key is deferrable', async () => {
        const { database, result } = await run(ring(`${KEY} deferrable`), [rowOf('after', 'shelf', 'all'), rowOf('after', 'box', 'all')]);

        expect(result.failure).toBeUndefined();
        expect(await database.query('select s.top_box_id = b.id and b.shelf_id = s.id as ring from shelf s, box b')).toEqual([{ ring: true }]);
    });

    test('fail at the entry whose reference finds no row, and leave no transaction open', async () => {
        const { database, result } = await run(ring(`${KEY} deferrable`), [{ ...rowOf('after', 'shelf', 'all'), line: 12 }, rowOf('after', 'orders', 'all')]);

        expect(result.failure).toEqual({ label: '20260302-0900-shelf, the test row at migrations/x.migql.yaml:12', message: 'The table box has no row for the column top_box_id of shelf. Add a row for it first.' });
        expect(await database.query('select count(*)::int as rows from shelf')).toEqual([{ rows: 0 }]);
    });

    test('a row that is refused while the transaction is open ends it', async () => {
        const { database, result } = await run(ring(`${KEY} deferrable`), [rowOf('after', 'shelf', 'all'), rowOf('after', 'box', 'all', { id: { sql: "'x'" } })]);
        const notices: string[] = [];
        await database.send('rollback', notice => notices.push(notice));

        expect(result.failure?.message).toContain('invalid input syntax');
        expect(notices).toEqual(['there is no transaction in progress']);
    });

    // M6.4-AC-18
    test('fail with the tables and the foreign keys when no foreign key can wait', async () => {
        const { result } = await run(ring(KEY), [rowOf('after', 'shelf', 'all'), rowOf('after', 'box', 'all')]);

        expect(result.failure?.message).toMatch(/^No row of shelf can be inserted: the tables box, shelf refer to each other with the foreign keys fk_box_shelf, fk_shelf_box, which can neither be empty/);
    });
});

// M5.3-AC-21, M5.3-AC-22
describe('A test row that PostgreSQL refuses', () => {
    test('fails the run with the snippet, the place of the entry, the statement and the message', async () => {
        const database = await baseline('alter table orders add constraint ck_status check (length(status) < 5)');
        const plan = planOf(snippet('20260302-0900-a', [part('p', 'select 1')], [rowOf('after', 'orders', 'all')]));

        const { failure } = await runWithTestData(database, writeScript(plan), plan, 'public', 'mig_');

        expect(failure).toEqual({
            label: '20260302-0900-a, the test row at migrations/x.migql.yaml:9',
            statement: expect.stringMatching(/^insert into "public"\."orders"/),
            message: 'new row for relation "orders" violates check constraint "ck_status"',
            hint: 'The check constraint ck_status refused the generated value of status: give this column a value in the entry.',
        });
    });
});

// M7.12-AC-03: the rows that the new version of an application writes between the two phases of a rolling upgrade
describe('The test rows of snippets, inserted without a run', () => {
    const later = (name: string, ...rows: PlanTestRow[]) => snippet(name, [part('p', 'select 1')], rows);
    const everything = () => true;

    test('are the rows of testdata, in the order of the snippets, and the result names their tables; a row of testdata-before belongs to no such moment', async () => {
        const database = await baseline('create table review (id bigint primary key, stars integer not null)');

        const result = await insertTestRows(database, 'public', [
            later('20260302-0900-a', rowOf('after', 'orders', 'all', { status: { sql: "'after a'" } }), rowOf('before', 'orders', 'all', { status: { sql: "'before a'" } })),
            later('20260309-0900-b', rowOf('after', 'review', 'all', { stars: { sql: '5' } })),
            later('20260310-0900-c'),
        ], everything);

        expect(result).toMatchObject({ tables: ['orders', 'review'] });
        expect((await statuses(database)).map(row => row.status)).toEqual(['PAID', 'after a']);
        expect(await database.query('select stars from review')).toEqual([{ stars: 5 }]);
    });

    test('are written as an application writes that knows some columns only: a column it does not know gets no value, and the database decides', async () => {
        const database = await baseline('alter table orders add column note text', "alter table orders add column kind text default 'plain'", 'alter table orders add column old_code text');
        const knows = (table: string, column: string) => table !== 'orders' || !['note', 'old_code'].includes(column);

        // The entry names old_code itself: what an entry gives is written, whoever knows the column.
        await insertTestRows(database, 'public', [later('20260302-0900-a', rowOf('after', 'orders', 'all', { status: { sql: "'new'" }, old_code: { sql: "'given'" } }))], knows);
        await insertTestRows(database, 'public', [later('20260302-0900-b', rowOf('after', 'orders', 'all', { status: { sql: "'all'" } }))], everything);

        expect(await database.query('select status, note, kind, old_code from orders where id <> 1 order by status')).toEqual([
            { status: 'all', note: 'notenotenotenotenotenotenoteno', kind: 'plain', old_code: 'old_codeold_codeold_codeold_co' },
            { status: 'new', note: null, kind: 'plain', old_code: 'given' },
        ]);
    });

    // M7.32-AC-21: the proof knows which rows it wrote and which of their values it made itself.
    test('the result names every row that was written, with the entry it comes from and the columns whose values MIG-Ace generated', async () => {
        const database = await baseline('create table shelf (id bigint primary key, floor integer)', 'alter table orders add column shelf_id bigint references shelf (id)',
            'insert into shelf values (7, 1)');
        const rows = later('20260302-0900-a', rowOf('after', 'orders', 'all', { status: { sql: "'given'" } }), rowOf('after', 'orders', 'required', { status: { sql: "'small'" } }));

        const { written } = await insertTestRows(database, 'public', [rows], everything);

        expect(written).toEqual([
            { snippet: '20260302-0900-a', file: 'migrations/x.migql.yaml', line: 9, table: 'orders', generated: ['id', 'shelf_id'] },
            { snippet: '20260302-0900-a', file: 'migrations/x.migql.yaml', line: 9, table: 'orders', generated: ['id'] },
        ]);
    });

    // M7.32-AC-20: `fill: all` means the columns of the snippet of the row. A column that a later snippet adds is asked with the snippet.
    test('ask for each column with the snippet of the row, so that a caller can leave a column to the database that the snippet does not have', async () => {
        const database = await baseline('alter table orders add column note text', 'alter table orders add column gift text');
        const first = snippet('20260302-0900-first', [], [rowOf('after', 'orders', 'all', { status: { sql: "'a'" } })]);
        const second = snippet('20260303-0900-second', [], [rowOf('after', 'orders', 'all', { status: { sql: "'b'" } })]);
        const asked: string[] = [];

        await insertTestRows(database, 'public', [first, second], (table, column, of) => {
            asked.push(`${of.name}: ${table}.${column}`);
            // The first snippet did not have the column gift.
            return !(of === first && column === 'gift');
        });

        expect(asked).toContain('20260302-0900-first: orders.gift');
        expect(asked).toContain('20260303-0900-second: orders.gift');
        expect(await database.query("select status, gift is null as empty from orders where status in ('a', 'b') order by status")).toEqual([{ status: 'a', empty: true }, { status: 'b', empty: false }]);
    });

    test('stop at the first row that the database refuses: the snippet, the place of the entry, the table, the statement and the message', async () => {
        const database = await baseline('alter table orders add column total integer', 'update orders set total = 1', 'alter table orders alter column total set not null');
        // The application does not know the mandatory column: its insert leaves it out.
        const knows = (_table: string, column: string) => column !== 'total';

        const result = await insertTestRows(database, 'public', [
            later('20260302-0900-a', rowOf('after', 'orders', 'all', { status: { sql: "'first'" }, total: { sql: '5' } })),
            later('20260309-0900-b', rowOf('after', 'orders', 'all', { status: { sql: "'second'" } })),
            later('20260310-0900-c', rowOf('after', 'orders', 'all', { status: { sql: "'third'" }, total: { sql: '5' } })),
        ], knows);

        expect(result).toMatchObject({
            tables: ['orders'],
            refused: {
                snippet: '20260309-0900-b', table: 'orders',
                label: '20260309-0900-b, the test row at migrations/x.migql.yaml:9',
                statement: expect.stringMatching(/^insert into "public"\."orders" \("id", "status"\)/),
                message: expect.stringContaining('null value in column "total"'),
            },
        });
        expect((await statuses(database)).map(row => row.status)).toEqual(['PAID', 'first']);
        // No transaction is left open.
        expect(await database.query("select count(*)::integer as open from pg_stat_activity where pid = pg_backend_pid() and state = 'idle in transaction'")).toEqual([{ open: 0 }]);
    });
});

// M5.3-AC-23
describe('A test row for a table that does not exist', () => {
    test('fails the run with the moment and the place of the entry', async () => {
        const database = await baseline();
        const plan = planOf(snippet('20260302-0900-a', [part('p', 'select 1')], [rowOf('before', 'review', 'all')]));

        const { failure } = await runWithTestData(database, writeScript(plan), plan, 'public', 'mig_');

        expect(failure).toEqual({ label: '20260302-0900-a, the test row at migrations/x.migql.yaml:9', message: 'The table review does not exist before the snippet runs.' });
    });
});

// M5.3-AC-24, M5.3-AC-25, M5.3-AC-27
describe('The coverage rule', () => {
    test('names no column when every column has a value in some row, and every column that may be empty is empty in some row', async () => {
        const database = await baseline();
        const plan = planOf(snippet('20260302-0900-a', [part('create', 'create table pair (id bigint primary key, a text, b text)'),
            part('fill', "insert into pair values (1, 'a', null), (2, null, 'b')")]));

        const result = await runWithTestData(database, writeScript(plan), plan, 'public', 'mig_');

        expect(result.coverage).toEqual([
            'pair has no row with a value in every column\n  Add a testdata entry with "fill: all" to 20260302-0900-a.',
            'pair has no row in which every column that may be empty is empty\n  Add a testdata entry with "fill: required" to 20260302-0900-a.',
        ]);
    });

    test('asks a full and a minimal row of a new table, and names the columns that stand in the way', async () => {
        const database = await baseline();
        const plan = planOf(snippet('20260309-1400-review-table', [part('create', 'create table review (id bigint primary key, stars integer not null, review_text text)')],
            [rowOf('after', 'review', 'required')]));

        const result = await runWithTestData(database, writeScript(plan), plan, 'public', 'mig_');

        expect(result.coverage).toEqual([[
            'review has no row with a value in every column',
            '  missing: review_text',
            '  Add a testdata entry with "fill: all" to 20260309-1400-review-table.',
        ].join('\n')]);
    });

    test('asks a minimal row of a table whose column became one that may be empty, and lists the columns that are never empty', async () => {
        const database = await baseline('alter table orders add column note text', "update orders set note = 'n'");
        const plan = planOf(snippet('20260302-0900-a', [part('optional', 'alter table orders alter column status drop not null')]));

        const result = await runWithTestData(database, writeScript(plan), plan, 'public', 'mig_');

        expect(result.coverage).toEqual([[
            'orders has no row in which every column that may be empty is empty',
            '  never empty: note, status',
            '  Add a testdata entry with "fill: required" to 20260302-0900-a.',
        ].join('\n')]);
    });

    test('asks one row of a table in which no column may be empty; a table that a data statement writes is affected', async () => {
        const database = await baseline('delete from orders');
        const plan = planOf(snippet('20260302-0900-a', [part('clear', 'delete from orders')], [], { tables: ['orders'], all: false }));

        const result = await runWithTestData(database, writeScript(plan), plan, 'public', 'mig_');

        expect(result.coverage).toEqual(['orders has no row.\n  Add a testdata entry with "fill: all" to 20260302-0900-a.']);
    });

    // M5.3-AC-26
    test('is not asked for a snippet that only adds an index, nor for a table that the snippet dropped', async () => {
        const database = await baseline('create table old_cart (id bigint)');
        const plan = planOf(
            snippet('20260302-0900-a', [part('index', 'create index ix_orders_status on orders (status)')]),
            snippet('20260303-0900-b', [part('drop', 'drop table old_cart')]),
        );

        const result = await runWithTestData(database, writeScript(plan), plan, 'public', 'mig_');

        expect(result.coverage).toEqual([]);
        expect(result.tables).toEqual([]);
    });

    test('a native part that may change rows affects every table', async () => {
        const database = await baseline('create table book (id bigint primary key, title text)', "insert into book values (1, 't')");
        const plan = planOf(snippet('20260302-0900-a', [part('native', 'update orders set status = status')], [], { tables: [], all: true }));

        const result = await runWithTestData(database, writeScript(plan), plan, 'public', 'mig_');

        expect(result.coverage.map(each => each.split('\n')[0])).toEqual(['book has no row in which every column that may be empty is empty']);
    });

    test('does not ask for an empty value where there can be none: in a column that the database computes, or whose domain refuses empty values', async () => {
        const database = await baseline('create domain points as integer not null');
        const plan = planOf(snippet('20260309-1400-invoice', [part('create', 'create table invoice (id bigint primary key, net integer not null, gross integer generated always as (net * 2) stored, score points, note text)')],
            [rowOf('after', 'invoice', 'all'), rowOf('after', 'invoice', 'required')]));

        const result = await runWithTestData(database, writeScript(plan), plan, 'public', 'mig_');

        expect(result.failure).toBeUndefined();
        expect(result.coverage).toEqual([]);
    });
});

// M5.3-AC-10
describe('The proof with test data', () => {
    test('leaves a database and its session as the plain run of the script does, apart from the rows', async () => {
        const plain = await baseline();
        const withRows = await baseline();
        const plan = planOf(snippet('20260302-0900-a', [part('note', 'alter table orders add column note text')], [rowOf('after', 'orders', 'all')]));
        const session = (database: Database) => database.query("select current_setting('search_path') as path, current_setting('lock_timeout') as lock_timeout, " +
            "current_setting('statement_timeout') as statement_timeout, coalesce(current_setting('migace.run_schema', true), '') as run_schema");

        await runOn(plain, writeScript(plan), 'public');
        await runWithTestData(withRows, writeScript(plan), plan, 'public', 'mig_');

        expect(await readModel(withRows, 'public', 'mig_')).toEqual(await readModel(plain, 'public', 'mig_'));
        expect(await session(withRows)).toEqual(await session(plain));
    });
});
