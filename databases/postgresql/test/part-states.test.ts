import { afterEach, describe, expect, test } from 'vitest';
import type { Database } from '@openbrod/migace-core';
import { doneParts, openForNames, type PartToRun, PGLITE, readNames, runParts, statesOfParts } from '../src/index.js';

const databases: Database[] = [];
afterEach(async () => {
    await Promise.all(databases.splice(0).map(database => database.close()));
});

const BEFORE = 'create table orders (id bigint primary key, total_cents bigint not null, note varchar(200)); create table customer (id bigint primary key, name text);';

async function bookshop(): Promise<Database> {
    const database = await PGLITE.create();
    databases.push(database);
    await database.send(BEFORE);
    await openForNames(database, 'public', 'mig_');
    return database;
}

const columns = (names: ReadonlyMap<string, ReadonlyMap<string, string>>, table: string) => [...(names.get(table)?.keys() ?? [])];
const part = (...sql: string[]): PartToRun => ({ steps: sql.map(each => ({ sql: each })) });
const run = (database: Database, ...parts: Array<string[] | undefined>) => statesOfParts(database, 'public', 'mig_', parts.map(sql => (sql ? part(...sql) : { skipped: 'a native part for another database' })));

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
        expect(await run(await bookshop())).toMatchObject({ before: [], undecided: [] });
    });
});

// M7.21-AC-22
describe('Native SQL of a project that reads a backslash the old way', () => {
    // The text has four characters the standard way and three the old way, where two backslashes are one.
    const lengthIsNot = (length: number) => `select 1 / (length('a\\\\b') - ${length})`;
    const old = (sql: string): PartToRun => ({ steps: [{ sql, strings: 'off' }] });

    test('is read the old way, the part behind it the standard way again, and a part that fails says what the database said', async () => {
        const database = await bookshop();

        const { stopped } = await statesOfParts(database, 'public', 'mig_', [old(lengthIsNot(4)), part(lengthIsNot(3)), old(lengthIsNot(3)), part('select 1')]);

        expect(stopped).toEqual({ part: 2, message: 'division by zero' });
    });

    test('leaves the session of the editor as it was', async () => {
        const database = await bookshop();

        await statesOfParts(database, 'public', 'mig_', [old(lengthIsNot(4))]);

        expect(await database.query("select current_setting('standard_conforming_strings') as strings, current_setting('escape_string_warning') as warning")).toEqual([{ strings: 'on', warning: 'on' }]);
    });
});

// M8.2-AC-03, M8.2-AC-05, M8.2-AC-10
// M7.21-AC-12
describe('The table that a part meets, for a part that asks for it', () => {
    test('is the model of the table before the part: its columns, constraints and indexes as the parts before left them', async () => {
        const database = await bookshop();

        const { models } = await statesOfParts(database, 'public', 'mig_', [
            part('create index ix_orders_note on orders (note)'),
            { ...part('alter table orders rename column note to remark'), model: 'orders' },
            part('alter table orders add column ship_by date'),
            { ...part('alter table customer add column mail text'), model: 'review' },
        ]);

        expect(models.map(each => [each.part, each.table?.columns.map(column => column.name), each.table?.indexes.map(index => `${index.name} (${index.columns.join(', ')})`)])).toEqual([
            [1, ['id', 'total_cents', 'note'], ['ix_orders_note (note)']],
            [3, undefined, undefined],
        ]);
    });

    test('is asked for no part of a run without such a part', async () => {
        expect((await run(await bookshop(), ['alter table orders add column ship_by date'])).models).toEqual([]);
    });
});

describe('A part that fails', () => {
    test('for a table that does not exist: the run stops there, and says which table PostgreSQL misses', async () => {
        const database = await bookshop();

        const { before, stopped } = await run(database, ['alter table orders add column ship_by date'], ['update order_items set quantity = 1'], ['alter table orders add column later text']);

        expect(stopped).toEqual({ part: 1, message: 'relation "order_items" does not exist', missing: { kind: 'table', name: 'order_items' }, at: { step: 0, position: 8 } });
        // The parts behind it meet the state before the failed part: they are completed from it.
        expect(before.map(names => columns(names, 'orders'))).toEqual([['id', 'total_cents', 'note'], ['id', 'total_cents', 'note', 'ship_by'], ['id', 'total_cents', 'note', 'ship_by']]);
    });

    test('for a column that does not exist, in a change of the table and in a statement on its rows', async () => {
        expect((await run(await bookshop(), ['alter table orders drop column remark'])).stopped)
            .toEqual({ part: 0, message: 'column "remark" of relation "orders" does not exist', missing: { kind: 'column', name: 'remark', table: 'orders' } });
        expect((await run(await bookshop(), ['update orders set total_cents = totl * 2'])).stopped)
            .toEqual({ part: 0, message: 'column "totl" does not exist', missing: { kind: 'column', name: 'totl' }, at: { step: 0, position: 33 } });
        expect((await run(await bookshop(), ['update orders o set note = c.nam from customer c where c.id = o.id'])).stopped)
            .toEqual({ part: 0, message: 'column c.nam does not exist', missing: { kind: 'column', name: 'nam' }, at: { step: 0, position: 28 } });
    });

    test('for another reason: the run stops with what PostgreSQL said, and names no missing name', async () => {
        const { stopped } = await run(await bookshop(), ['alter table orders add column note text']);

        expect(stopped).toEqual({ part: 0, message: 'column "note" of relation "orders" already exists' });
    });

    // The owner, 29 December 2026: what PostgreSQL says about a part is an error at the place that PostgreSQL names.
    test('at a place that PostgreSQL names: the run says in which statement of the part, and at which character of it', async () => {
        const { stopped } = await run(await bookshop(), ['update orders set note = 1', 'update orders set note = 1 form customer']);

        expect(stopped).toEqual({ part: 0, message: 'syntax error at or near "form"', at: { step: 1, position: 28 } });
    });

    test('at a place in a statement that is sent in another form than it is written: the place is not said', async () => {
        const { stopped } = await run(await bookshop(), ['create index concurrently ix_orders_note on orders (note) wher note is not null']);

        expect(stopped).toEqual({ part: 0, message: 'syntax error at or near "wher"' });
    });

    test('because the run is one transaction: the failure says so, since a run of the script does not fail there', async () => {
        const commits = await run(await bookshop(), ['do $$ begin update orders set note = null; commit; end $$']);
        const refuses = await run(await bookshop(), ['vacuum orders']);

        expect(commits.stopped).toEqual({ part: 0, message: 'invalid transaction termination', transaction: true });
        expect(refuses.stopped).toEqual({ part: 0, message: 'VACUUM cannot run inside a transaction block', transaction: true });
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

        const { before, after, stopped } = await run(database, ['alter table orders add column ship_by date'], undefined, ['alter table orders add column later text']);

        expect(stopped).toEqual({ part: 1, message: 'a native part for another database' });
        expect(before.map(names => columns(names, 'orders').length)).toEqual([3, 4, 4]);
        // Nothing is known behind a run that stopped.
        expect(after).toBeUndefined();
    });

    // The owner, 24 December 2026: a name that was checked gets a colour, also the name that the last part creates.
    test('the names behind the last part are known too, when the run came to its end: an editor colours what a part creates', async () => {
        const database = await bookshop();

        const { after } = await run(database, ['alter table orders add column ship_by date'], ['create table review (id bigint primary key)']);
        const rows = await run(database, ['update orders set note = null']);
        const none = await run(database);

        expect(columns(after!, 'orders')).toEqual(['id', 'total_cents', 'note', 'ship_by']);
        expect(columns(after!, 'review')).toEqual(['id']);
        expect(columns(rows.after!, 'orders')).toEqual(['id', 'total_cents', 'note']);
        expect([...none.after!.keys()].sort()).toEqual(['customer', 'orders']);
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

// M8.2-AC-01
describe('A part with a condition', () => {
    test('runs when its condition holds in the database, and is left out when it does not', async () => {
        const database = await bookshop();

        const { before, stopped, undecided } = await statesOfParts(database, 'public', 'mig_', [
            { steps: [{ sql: 'alter table orders add column ship_by date' }], when: "exists (select 1 from information_schema.columns where table_name = 'orders' and column_name = 'note')" },
            { steps: [{ sql: 'alter table orders add column never date' }], when: "exists (select 1 from information_schema.columns where table_name = 'orders' and column_name = 'remark')" },
            part('select 1'),
        ]);

        expect(stopped).toBeUndefined();
        expect(undecided).toEqual([]);
        expect(columns(before[2], 'orders')).toEqual(['id', 'total_cents', 'note', 'ship_by']);
    });

    test('"ran" knows the parts of this run and the parts that the ledger of the database has as done', async () => {
        const database = await bookshop();
        await database.send(`create table mig_part_run (snippet_uid text, part text, state text, step integer, steps integer);
            insert into mig_part_run values ('01A', 'in-the-ledger', 'done', 1, 1), ('01A', 'half-done', 'done', 1, 2), ('01A', 'failed', 'failed', 1, 1)`);
        const after = (uid: string, name: string, column: string): PartToRun => ({ steps: [{ sql: `alter table orders add column ${column} date` }], when: `pg_temp.migace_ran('${uid}', array['${name}'])` });

        const { before } = await statesOfParts(database, 'public', 'mig_', [
            { steps: [{ sql: 'select 1' }], ran: { uid: '01B', part: 'first' } },
            after('01B', 'first', 'after_first'), after('01B', 'second', 'after_second'), after('01A', 'in-the-ledger', 'after_ledger'), after('01A', 'half-done', 'after_half'), after('01A', 'failed', 'after_failed'),
            { steps: [{ sql: 'alter table orders add column x date' }], when: 'false', ran: { uid: '01B', part: 'left-out' } },
            after('01B', 'left-out', 'after_left_out'),
            part('select 1'),
        ]);

        expect(columns(before.at(-1)!, 'orders')).toEqual(['id', 'total_cents', 'note', 'after_first', 'after_ledger']);
        // What a run recorded goes with its transaction.
        expect((await statesOfParts(database, 'public', 'mig_', [after('01B', 'first', 'again'), part('select 1')])).before.map(names => columns(names, 'orders').length)).toEqual([3, 3]);
    });

    // M8.5-AC-01
    test('that asks for rows cannot be decided: the database of an editor has none. The part is run as one that runs, and what it changes is taken back', async () => {
        const database = await bookshop();

        const { before, stopped, undecided, failed, leftOut } = await statesOfParts(database, 'public', 'mig_', [
            { steps: [{ sql: 'alter table orders add column only_here date' }, { sql: 'update orders set only_here = current_date' }], when: "pg_temp.migace_has_rows('orders')" },
            { steps: [{ sql: 'alter table orders add column ship_by date' }], when: "not pg_temp.migace_has_rows('orders')" },
            part('alter table orders add column later date'),
            part('select 1'),
        ]);

        expect(stopped).toBeUndefined();
        expect(undecided).toEqual([0, 1]);
        expect(failed).toEqual([]);
        expect(leftOut).toEqual([]);
        // The second step of the first part met the column of its first step; the parts behind it do not.
        expect(columns(before[1], 'orders')).toEqual(['id', 'total_cents', 'note']);
        expect(columns(before[3], 'orders')).toEqual(['id', 'total_cents', 'note', 'later']);
    });

    // M8.5-AC-01, M8.5-AC-02
    test('that asks for rows, in a part with a name that is not there: the failure is of that part alone, and the run goes on behind it', async () => {
        const database = await bookshop();

        const { before, stopped, undecided, failed } = await statesOfParts(database, 'public', 'mig_', [
            { steps: [{ sql: 'update orders set no_such_column = 1' }], when: "pg_temp.migace_has_rows('orders')" },
            part('alter table orders add column later date'),
            part('select 1'),
        ]);

        expect(stopped).toBeUndefined();
        expect(undecided).toEqual([0]);
        expect(failed).toEqual([{ part: 0, message: 'column "no_such_column" of relation "orders" does not exist', missing: { kind: 'column', name: 'no_such_column', table: 'orders' }, at: { step: 0, position: 19 } }]);
        expect(columns(before[2], 'orders')).toEqual(['id', 'total_cents', 'note', 'later']);
    });

    // M8.5-AC-05
    test('the constraints, indexes and sequences that each part meets are read with its names', async () => {
        const database = await bookshop();

        const { objects } = await statesOfParts(database, 'public', 'mig_', [
            part('create index ix_orders_note on orders (note)'),
            part('create sequence invoice_number'),
            part('select 1'),
        ]);

        expect(objects.map(each => [[...each.indexes.keys()].includes('ix_orders_note'), each.sequences])).toEqual([[false, []], [true, []], [true, ['invoice_number']]]);
    });

    // M8.5-AC-01, M8.5-AC-02
    test('about the structure is answered from the state: the part runs, or it is left out and named as left out', async () => {
        const database = await bookshop();

        const { before, undecided, leftOut } = await statesOfParts(database, 'public', 'mig_', [
            { steps: [{ sql: 'alter table orders add column with_note date' }], when: "exists (select 1 from information_schema.columns where table_name = 'orders' and column_name = 'note')" },
            { steps: [{ sql: 'alter table orders add column without date' }], when: "exists (select 1 from information_schema.columns where table_name = 'orders' and column_name = 'no_such')" },
            part('select 1'),
        ]);

        expect(undecided).toEqual([]);
        expect(leftOut).toEqual([1]);
        expect(columns(before[2], 'orders')).toEqual(['id', 'total_cents', 'note', 'with_note']);
    });

    // Behind the snippet that is edited a condition that asks for rows counts as false: the part is not run.
    test('that asks for rows, in a part before the snippet of the editor: the part is not run', async () => {
        const database = await bookshop();

        const result = await runParts(database, 'public', 'mig_', [
            { steps: [{ sql: 'alter table orders add column only_here date' }], when: "pg_temp.migace_has_rows('orders')" },
            part('alter table orders add column later date'),
        ]);

        expect(result).toEqual({ undecided: [0], failed: [], leftOut: [] });
        expect(columns((await statesOfParts(database, 'public', 'mig_', [part('select 1')])).before[0], 'orders')).toEqual(['id', 'total_cents', 'note', 'later']);
    });

    test('that cannot be asked stops the run like a part that fails', async () => {
        const { stopped } = await statesOfParts(await bookshop(), 'public', 'mig_', [{ steps: [{ sql: 'select 1' }], when: 'no_such_function()' }]);

        expect(stopped?.part).toBe(0);
        expect(stopped?.message).toContain('no_such_function');
    });
});

// M8.2-AC-10
describe('A step that drops a column or gives it another type', () => {
    test('takes the views and the functions that use the column away first, as a run does: they are not there for the parts behind it', async () => {
        const database = await bookshop();
        await database.send(`create view v_notes as select id, note from orders; create view v_long_notes as select id from v_notes where length(note) > 10;
            create view v_totals as select id, total_cents from orders;
            create function note_of(p_id bigint) returns text language sql begin atomic select note from orders where id = p_id; end`);

        const { before, stopped } = await run(database, ['select 1'], ['select 1']);
        const dropped = await statesOfParts(database, 'public', 'mig_', [{ steps: [{ sql: 'alter table orders drop column note', columns: ['orders.note'] }] }, part('select 1')]);

        expect(stopped).toBeUndefined();
        expect(before[1].has('v_notes')).toBe(true);
        expect(dropped.stopped).toBeUndefined();
        expect([...dropped.before[1].keys()]).toEqual(['customer', 'orders', 'v_totals']);
        expect(await database.query("select count(*)::int as functions from pg_proc where proname = 'note_of'")).toEqual([{ functions: 1 }]);
    });

    test('a materialized view that uses the column stays, and the step fails as it does in a run', async () => {
        const database = await bookshop();
        await database.send('create materialized view m_notes as select id, note from orders');

        const { stopped } = await statesOfParts(database, 'public', 'mig_', [{ steps: [{ sql: 'alter table orders drop column note', columns: ['orders.note'] }] }]);

        expect(stopped).toEqual({ part: 0, message: 'cannot drop column note of table orders because other objects depend on it' });
    });
});

// M8.2-AC-01
describe('The parts before a snippet', () => {
    test('are run for good: the database is then at the state before the snippet, and a later run knows them as done', async () => {
        const database = await bookshop();

        const result = await runParts(database, 'public', 'mig_', [
            { steps: [{ sql: 'alter table orders add column ship_by date' }, { sql: 'create index concurrently ix_ship on orders (ship_by)' }], ran: { uid: '01A', part: 'ship-by' } },
            { steps: [{ sql: 'alter table orders add column never date' }], when: 'false' },
            { steps: [{ sql: 'alter table orders add column after_ship date' }], when: "pg_temp.migace_ran('01A', array['ship-by'])" },
        ]);

        expect(result).toEqual({ undecided: [], failed: [], leftOut: [1] });
        expect(columns(await readNames(database, 'public', 'mig_'), 'orders')).toEqual(['id', 'total_cents', 'note', 'ship_by', 'after_ship']);
        expect((await statesOfParts(database, 'public', 'mig_', [{ steps: [{ sql: 'drop table customer' }], when: "pg_temp.migace_ran('01A', array['ship-by'])" }, part('select 1')])).before[1].has('customer')).toBe(false);
    });

    test('the first that fails ends it: what the parts before it did stays, and the result says which part and why', async () => {
        const database = await bookshop();

        const result = await runParts(database, 'public', 'mig_', [part('alter table orders add column ship_by date'), part('update nothing set x = 1'), part('alter table orders add column later date')]);

        expect(result).toEqual({ undecided: [], failed: [], leftOut: [], stopped: { part: 1, message: 'relation "nothing" does not exist', missing: { kind: 'table', name: 'nothing' }, at: { step: 0, position: 8 } } });
        expect(columns(await readNames(database, 'public', 'mig_'), 'orders')).toEqual(['id', 'total_cents', 'note', 'ship_by']);
    });

    test('a part that is not run here ends it too', async () => {
        expect(await runParts(await bookshop(), 'public', 'mig_', [{ skipped: 'a native part for oracle' }, part('select 1')])).toEqual({ undecided: [], failed: [], leftOut: [], stopped: { part: 0, message: 'a native part for oracle' } });
    });
});

describe('The parts that a ledger has as done', () => {
    test('are those whose last step ran, by the uid of their snippet; a database without a ledger has none', async () => {
        const database = await bookshop();
        expect(await doneParts(database, 'public', 'mig_')).toEqual(new Map());
        await database.send(`create table mig_snippet (uid text, state text);
            create table mig_part_run (snippet_uid text, part text, state text, step integer, steps integer);
            insert into mig_part_run values ('01A', 'one', 'done', 1, 1), ('01A', 'two', 'done', 2, 2), ('01A', 'two', 'done', 1, 2), ('01A', 'half', 'done', 1, 2), ('01B', 'failed', 'failed', 1, 1), ('01C', 'x', 'done', 1, 1)`);

        expect(await doneParts(database, 'public', 'mig_')).toEqual(new Map([['01A', new Set(['one', 'two'])], ['01C', new Set(['x'])]]));
    });

    test('a snippet that came with the install never runs: every part of it counts, whatever its name', async () => {
        const database = await bookshop();
        await database.send(`create table mig_snippet (uid text, state text);
            create table mig_part_run (snippet_uid text, part text, state text, step integer, steps integer);
            insert into mig_snippet values ('01A', 'included'), ('01B', 'done'), ('01C', 'failed');
            insert into mig_part_run values ('01B', 'one', 'done', 1, 1)`);

        expect(await doneParts(database, 'public', 'mig_')).toEqual(new Map<string, Set<string> | 'all'>([['01A', 'all'], ['01B', new Set(['one'])]]));
    });
});

// M8.2-AC-09
describe('Reading the names', () => {
    test('is left out behind a part that only changes rows: the names behind it are those before it', async () => {
        const database = await bookshop();
        let reads = 0;
        const counting: Database = { ...database, query: (sql, parameters) => {
            reads += sql.includes('pg_attribute') && sql.includes('format_type') ? 1 : 0;
            return database.query(sql, parameters);
        } };

        const { before, after } = await statesOfParts(counting, 'public', 'mig_', [
            part('alter table orders add column ship_by date'), part("update orders set note = 'x'"), part('delete from customer where id = 0'),
            part("insert into customer (id, name) values (1, 'a')"), part('drop table customer'), part('  UPDATE orders set note = null'), part('delete from orders'),
        ]);

        expect(before.map(names => `${names.has('customer') ? 'customer ' : ''}${columns(names, 'orders').length}`)).toEqual(['customer 3', 'customer 4', 'customer 4', 'customer 4', 'customer 4', '4', '4']);
        // Before the first part, and behind the two parts that change the structure.
        expect(reads).toBe(3);
        expect(before[2]).toBe(before[1]);
        expect(after).toBe(before[6]);
    });

    test('is not left out behind a part of several statements when one of them changes the structure', async () => {
        const { before } = await statesOfParts(await bookshop(), 'public', 'mig_', [part("update orders set note = 'x'", 'alter table orders add column ship_by date'), part('select 1')]);

        expect(columns(before[1], 'orders')).toContain('ship_by');
    });
});
