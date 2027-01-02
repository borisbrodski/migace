import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { compare, differencesText } from '@openbrod/migace-core';
import { folderWith } from '../plan/project-folder.js';
import { fingerprintOf, LEDGER_FORMAT, readModel, runOn } from '@openbrod/migace-postgresql';
import { bookshopBaseline, emptyDatabase } from './proof-support.js';
import { baseline, BOOKSHOP_MIGRATIONS, BOOKSHOP_SCHEMA, createScriptDatabase, scriptOf, scriptWith } from './support.js';
import type { CompileOptions } from '../../generators/postgresql/plan.js';
import { ReleaseSet } from '../../src/releases/guard.js';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const { bare, run, runFailing, rows, exec, schema } = createScriptDatabase();

const TABLES = 'create table orders (id bigint primary key, total integer);\ncreate table order_item (id bigint primary key, order_id bigint, price integer);\n';
const OBJECTS = [
    'create view v_a as select sum(total) as total from orders;',
    'create view v_b as select total from v_a;',
    "comment on view v_b is 'Built on v_a';",
    'create function f() returns integer language sql as $$ select 1 $$;',
    'create function tf() returns trigger language plpgsql as $$ begin return new; end $$;',
    'create trigger trg before insert on order_item for each row execute function tf();',
    'create procedure p() language sql as $$ select 1 $$;',
].join('\n');
const SNIPPET = { '20260302-0900-a': ['parts:', '  - p:', '      do: alter table orders add column note varchar(10)'] };

/** A script of one snippet and a schema folder with the given objects. */
const scriptWithObjects = (objects: string, snippets: Record<string, string[]> = SNIPPET) =>
    scriptWith(snippets, { schemaFolder: folderWith({ '10-tables.sql': TABLES, '20-objects.sql': objects }) });

/** The numbers that PostgreSQL gives the objects: a replaced object gets a new one, except a function with a new body. */
const identifiers = async () => Object.fromEntries((await rows(`
    select 'view ' || c.relname as object, c.oid::text as id from pg_class c where c.relnamespace = current_schema()::regnamespace and c.relkind = 'v'
    union all select 'routine ' || p.proname, p.oid::text from pg_proc p where p.pronamespace = current_schema()::regnamespace
    union all select 'trigger ' || g.tgname, g.oid::text from pg_trigger g join pg_class c on c.oid = g.tgrelid where c.relnamespace = current_schema()::regnamespace and not g.tgisinternal
`)).map(row => [row.object, row.id]));

const objectNotices = (notices: string[]) => notices.filter(notice => /^(view|function|procedure|trigger) |^Views, functions|^Left alone/.test(notice));

// M4.6-AC-17
describe('A run that finds no ledger', () => {
    // M7.14-AC-10
    test('installs an empty schema when the caller allows it with the parameter install', async () => {
        await bare();

        await run(await scriptWithObjects(OBJECTS), { schema: schema(), install: 'yes' });

        expect(await rows("select value from mig_meta where key = 'install'")).toEqual([{ value: 'done' }]);
    });

    // M7.14-AC-10: an upgrade that is pointed at a wrong, empty database must not quietly build a schema without the data
    test.each([
        ['no parameter', {}],
        ['the parameter with another value', { install: 'no' }],
    ])('stops on an empty schema with %s: it names the database and the schema, says that they are empty, names the parameter, and changes nothing', async (_, more) => {
        await bare();

        const { error } = await runFailing(await scriptWithObjects(OBJECTS), { schema: schema(), ...more });

        const [{ database }] = await rows('select current_database() as database');
        expect(error).toBe(`The schema ${schema()} of the database ${database} is empty: it has no ledger of MIG-Ace and no table. This run does not install a new schema there, and changes nothing. `
            + 'If this is the database that the application is to start on, allow the install: the parameter install=yes, which a runner takes as --install and the Java API as installIfEmpty().');
        expect(await rows(`select count(*)::integer as relations from pg_class c where c.relnamespace = '${schema()}'::regnamespace`)).toEqual([{ relations: 0 }]);
    });

    test('ignores the parameter on a database that has a ledger: there is nothing to install', async () => {
        await bare();
        await run(await scriptWithObjects(OBJECTS), { schema: schema(), install: 'yes' });
        const added = { '20260302-0900-a': SNIPPET['20260302-0900-a'], '20260303-0900-b': ['parts:', '  - p:', '      do: alter table orders add column gift boolean'] };

        const notices = await run(await scriptWith(added, { schemaFolder: folderWith({ '10-tables.sql': TABLES.replace('total integer', 'total integer, gift boolean'), '20-objects.sql': OBJECTS }) }), { schema: schema() });

        expect(notices).toContain('20260303-0900-b, part p: done');
    });

    test('goes on with an install that failed in the middle, with or without the parameter: the ledger is there', async () => {
        await bare();
        const broken = scriptWith(SNIPPET, { schemaFolder: folderWith({ '10-tables.sql': `${TABLES}create table other (id bigint references missing);\n` }) });
        await runFailing(await broken, { schema: schema(), install: 'yes' });
        await exec('create table missing (id bigint primary key)');

        await run(await broken, { schema: schema() });

        expect(await rows("select value from mig_meta where key = 'install'")).toEqual([{ value: 'done' }]);
    });

    test('stops on a schema with objects, changes nothing, and lists up to ten of them', async () => {
        await bare();
        await exec(Array.from({ length: 12 }, (_, index) => `create table t${String(index + 1).padStart(2, '0')} (id bigint)`).join('; '));

        const { error } = await runFailing(await scriptWithObjects(OBJECTS));

        expect(error).toBe('This schema has objects and no ledger of MIG-Ace: table t01, table t02, table t03, table t04, table t05, table t06, table t07, table t08, ' +
            'table t09, table t10 and 2 more. Adopting such a database is not available yet. This run changes nothing.');
        expect(await rows(`select count(*)::integer as tables from pg_tables where schemaname = '${schema()}'`)).toEqual([{ tables: 12 }]);
    });
});

// M4.6-AC-08
// M7.41-AC-09: found by the tester on 1 January 2027. A comment on a view that a release has could not be shipped at all.
describe('A comment or a grant of an object of schema/ that changes', () => {
    const comments = () => rows("select c.relname as view, obj_description(c.oid, 'pg_class') as comment from pg_class c where c.relnamespace = current_schema()::regnamespace and c.relkind = 'v' order by 1");

    test('reaches a database at the next upgrade: the object counts as changed, and the objects whose comments stayed are left alone', async () => {
        await bare();
        await run(await scriptWithObjects(OBJECTS));
        expect(await comments()).toEqual([{ view: 'v_a', comment: null }, { view: 'v_b', comment: 'Built on v_a' }]);

        const notices = await run(await scriptWithObjects(`${OBJECTS.replace('Built on v_a', 'The total, once more')}\ncomment on view v_a is 'The total of the orders';`));

        expect(await comments()).toEqual([{ view: 'v_a', comment: 'The total of the orders' }, { view: 'v_b', comment: 'The total, once more' }]);
        expect(objectNotices(notices).filter(notice => /^(function|procedure|trigger) /.test(notice))).toEqual([]);
    });
});

// Found by the tester on 1 January 2027: create or replace keeps the comment that a function has, so a comment that schema/ no
// longer has stayed in the database, and the proof was red.
describe('A comment that schema/ takes away from a function or a procedure', () => {
    const routines = () => rows("select p.proname as routine, obj_description(p.oid, 'pg_proc') as comment from pg_proc p where p.pronamespace = current_schema()::regnamespace order by 1");
    const COMMENTS = "comment on function f() is 'Gives one';\ncomment on procedure p() is 'Does nothing';\ncomment on function tf() is 'Stays';";

    test('goes from the database at the next upgrade, and a comment that schema/ keeps stays', async () => {
        await bare();
        await run(await scriptWithObjects(`${OBJECTS}\n${COMMENTS}`));
        expect(await routines()).toEqual([{ routine: 'f', comment: 'Gives one' }, { routine: 'p', comment: 'Does nothing' }, { routine: 'tf', comment: 'Stays' }]);

        await run(await scriptWithObjects(`${OBJECTS}\ncomment on function tf() is 'Stays';`));

        expect(await routines()).toEqual([{ routine: 'f', comment: null }, { routine: 'p', comment: null }, { routine: 'tf', comment: 'Stays' }]);
    });
});

// Found by the tester on 1 January 2027: a function hangs on the row type of a view that it returns or takes, and the run looked
// for what hangs on a view among the views and the routines whose body PostgreSQL knows. Every change of such a view was refused.
describe('A function that returns the rows of a view, or takes one', () => {
    const PERSON = 'create table person (id bigint primary key, name varchar(50) not null);\n';
    const FUNCTIONS = [
        'create function named(n text) returns setof customer language sql as $$ select * from customer where name = n $$;',
        'create function loud(c customer) returns text language sql as $$ select upper(c.name) $$;',
        'create function all_of() returns customer[] language sql as $$ select array(select c from customer c) $$;',
    ].join('\n');
    const withView = (view: string, functions = FUNCTIONS, snippets: Record<string, string[]> = {}) =>
        scriptWith(snippets, { schemaFolder: folderWith({ '10-tables.sql': PERSON, '20-objects.sql': `${view}\n${functions}` }) });
    const routines = async () => (await rows('select p.proname as name from pg_proc p where p.pronamespace = current_schema()::regnamespace order by 1')).map(row => row.name);

    test('goes before the view loses a column and comes back behind it', async () => {
        await bare();
        await run(await withView('create view customer as select id, name from person;'));
        await exec("insert into person values (1, 'Ada')");

        await run(await withView('create view customer as select name from person;'));

        expect(await rows("select * from named('Ada')")).toEqual([{ name: 'Ada' }]);
        expect(await routines()).toEqual(['all_of', 'loud', 'named']);
    });

    test('goes with the view where schema/ has neither any more, and a part changes the type of the column below both', async () => {
        await bare();
        await run(await withView('create view customer as select id, name from person;'));

        await run(await withView('', 'create function one() returns integer language sql as $$ select 1 $$;'));
        expect(await routines()).toEqual(['one']);

        await run(await withView('create view customer as select id, name from person;'));
        await run(await withView('create view customer as select id, name from person;', FUNCTIONS,
            { '20260302-0900-longer': ['parts:', '  - longer:', '      do: alter table person alter column name type varchar(80)'] }));

        expect(await routines()).toEqual(['all_of', 'loud', 'named']);
    });
});

// Found by the tester on 2 January 2027, "breaks an upgrade": a trigger that names a column, with "update of" or in its "when", hangs
// on that column as a view does. The run took views and routines out of the way of a part and no trigger, so such a column could
// neither go nor get a wider type, and a native part may not drop a trigger.
describe('A trigger of schema/ that names a column which a part changes', () => {
    const BOOK = 'create table book (id bigint primary key, price integer, title varchar(50));\n';
    const FUNCTION = 'create function noted() returns trigger language plpgsql as $$ begin return new; end $$;';
    const OF = 'create trigger price_changed before update of price on book for each row execute function noted();';
    const WHEN = 'create trigger price_moved before update on book for each row when (old.price is distinct from new.price) execute function noted();';
    const withBook = (objects: string, snippets: Record<string, string[]> = {}, tables = BOOK) => scriptWith(snippets, { schemaFolder: folderWith({ '10-tables.sql': tables, '20-objects.sql': objects }) });
    const part = (statement: string) => ({ '20260302-0900-a': ['parts:', '  - change:', `      do: ${statement}`] });
    const triggers = async () => (await rows("select tgname::text as name from pg_trigger where tgrelid = 'book'::regclass and not tgisinternal order by 1")).map(row => row.name);

    test('goes before a part that gives the column another type, and comes back at the end of the run; a trigger that names another column of the table stays', async () => {
        const OTHER = 'create trigger title_changed before update of title on book for each row execute function noted();';
        await bare();
        await run(await withBook(`${FUNCTION}\n${OF}\n${WHEN}\n${OTHER}`));
        const other = await rows("select oid::text from pg_trigger where tgname = 'title_changed' and tgrelid = 'book'::regclass");

        const notices = await run(await withBook(`${FUNCTION}\n${OF}\n${WHEN}\n${OTHER}`, part('alter table book alter column price type bigint')));

        expect(await rows("select oid::text from pg_trigger where tgname = 'title_changed' and tgrelid = 'book'::regclass")).toEqual(other);

        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(notices).toContain('20260302-0900-a, part change: the triggers price_changed, price_moved on book name a column that this part changes. They go for a time, and those of schema/ are created again at the end of the run.');
        expect(await triggers()).toEqual(['price_changed', 'price_moved', 'title_changed']);
        expect(await rows("select format_type(atttypid, atttypmod) as type from pg_attribute where attrelid = 'book'::regclass and attname = 'price'")).toEqual([{ type: 'bigint' }]);
    });

    test('goes before a part that drops the column, and only the trigger that schema/ still has comes back', async () => {
        await bare();
        await run(await withBook(`${FUNCTION}\n${OF}\n${WHEN}`));
        const TITLE = 'create trigger price_changed before update of title on book for each row execute function noted();';

        await run(await withBook(`${FUNCTION}\n${TITLE}`, part('alter table book drop column price'), BOOK.replace(' price integer,', '')));

        expect(await triggers()).toEqual(['price_changed']);
        expect(await rows("select pg_get_triggerdef(oid) ~ 'UPDATE OF title' as of_title from pg_trigger where tgname = 'price_changed' and tgrelid = 'book'::regclass")).toEqual([{ of_title: true }]);
    });

    // The second finding of that day: in a project with rolling upgrades a run in one go stopped half-way at such a rename.
    test('goes before the step of a rename in two phases that drops the old column, in a run without a phase, and the trigger of schema/ names the new column afterwards', async () => {
        const COST = BOOK.replace(' price integer,', ' cost integer,');
        const rename = { '20260302-0900-a': ['parts:', '  - rename:', '      column-rename: { table: book, from: price, to: cost }', '      new-column:', '        - alter table book add column cost integer'] };
        await bare();
        await run(await scriptWith({}, { ha: true, schemaFolder: folderWith({ '10-tables.sql': BOOK, '20-objects.sql': `${FUNCTION}\n${OF}` }) }));

        const notices = await run(await scriptWith(rename, { ha: true, schemaFolder: folderWith({ '10-tables.sql': COST, '20-objects.sql': `${FUNCTION}\n${OF.replace('of price', 'of cost')}` }) }));

        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(await rows("select pg_get_triggerdef(oid) ~ 'UPDATE OF cost' as of_cost from pg_trigger where tgname = 'price_changed' and tgrelid = 'book'::regclass")).toEqual([{ of_cost: true }]);
        expect(await rows("select count(*)::integer as columns from pg_attribute where attrelid = 'book'::regclass and attname = 'price' and not attisdropped")).toEqual([{ columns: 0 }]);
    });

    // Found by the tester on 2 January 2027, a day after the trigger was first taken away: three things around it.
    test('a dry run says what the run does: the trigger would go for a time, and nothing would stop', async () => {
        await bare();
        await run(await withBook(`${FUNCTION}\n${OF}`));

        const notices = await run(await withBook(`${FUNCTION}\n${OF}`, part('alter table book alter column price type bigint')), { schema: schema(), dry_run: 'yes' });

        expect(notices.filter(notice => /price_changed/.test(notice))).toEqual([
            '20260302-0900-a, part change: the trigger price_changed on book names a column that this part changes. It would go for a time, and the one of schema/ would be created again at the end of the run.']);
        expect(notices.join('\n')).not.toContain('would stop');
        expect(await triggers()).toEqual(['price_changed']);
    });

    test('a run that stops behind the part says that the trigger is away until a run ends well', async () => {
        await bare();
        await run(await withBook(`${FUNCTION}\n${OF}`));
        const twoParts = { '20260302-0900-a': ['parts:', '  - change:', '      do: alter table book alter column price type bigint', '  - wrong:', '      do: alter table book alter column title set not null'] };
        await exec("insert into book (id) values (1)");

        const { notices } = await runFailing(await withBook(`${FUNCTION}\n${OF}`, twoParts));

        expect(await triggers()).toEqual([]);
        expect(notices).toContain('Away until a run ends well: the trigger price_changed on book. A part took it out of its way, and the run stopped before it made it again. Until then nothing fires in its place.');
    });

    test('comes back as the host had set it: switched off, or firing always', async () => {
        const OTHER = 'create trigger price_moved before update of price on book for each row execute function noted();';
        await bare();
        await run(await withBook(`${FUNCTION}\n${OF}\n${OTHER}`));
        await exec('alter table book disable trigger price_changed');
        await exec('alter table book enable always trigger price_moved');
        const states = () => rows("select tgname::text as name, tgenabled::text as state from pg_trigger where tgrelid = 'book'::regclass and not tgisinternal order by 1");
        const before = await states();

        await run(await withBook(`${FUNCTION}\n${OF}\n${OTHER}`, part('alter table book alter column price type bigint')));

        expect(before).toEqual([{ name: 'price_changed', state: 'D' }, { name: 'price_moved', state: 'A' }]);
        expect(await states()).toEqual(before);
    });

    test('a trigger that somebody else made stays, and the part stops with the words of PostgreSQL, as the dry run said', async () => {
        await bare();
        await run(await withBook(FUNCTION));
        await exec(OF.replace('price_changed', 'of_an_administrator'));

        const { error } = await runFailing(await withBook(FUNCTION, part('alter table book alter column price type bigint')));

        expect(error).toContain('cannot alter type of a column used in a trigger definition');
        expect(await triggers()).toEqual(['of_an_administrator']);
    });
});

// Found by the tester on 2 January 2027: a view or a function of schema/ that a run takes away for a time came back with the
// user of the run as its owner. A function with security definer then runs with the rights of that user.
describe('A view or a function of schema/ that goes for a time and has an owner of its own', () => {
    const WITH_FUNCTION = `${OBJECTS}\ncreate function total_of() returns bigint security definer return (select sum(total) from orders);`;
    const LONGER = { '20260302-0900-a': ['parts:', '  - change:', '      do: alter table orders alter column total type bigint'] };
    const owners = () => rows(`select c.relname::text as name, pg_get_userbyid(c.relowner) as owner from pg_class c where c.relnamespace = current_schema()::regnamespace and c.relname in ('v_a', 'v_b')
        union all select p.proname::text, pg_get_userbyid(p.proowner) from pg_proc p where p.pronamespace = current_schema()::regnamespace and p.proname = 'total_of' order by 1`);

    test('comes back with that owner, and a view whose owner is the user of the run keeps that one', async () => {
        await bare();
        await run(await scriptWithObjects(WITH_FUNCTION, {}));
        await exec("do $$ begin create role keeper; exception when duplicate_object then null; end $$");
        await exec(`grant usage, create on schema ${schema()} to keeper`);
        await exec('alter view v_b owner to keeper');
        await exec('alter function total_of() owner to keeper');
        const [{ me }] = await rows('select current_user::text as me');

        const notices = await run(await scriptWithObjects(WITH_FUNCTION, LONGER));

        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(await owners()).toEqual([{ name: 'total_of', owner: 'keeper' }, { name: 'v_a', owner: me }, { name: 'v_b', owner: 'keeper' }]);
    });
});

// Found by the tester on 2 January 2027: the build read the columns that a part changes from MigQL alone, so a native part that
// gives a column another type with an expression of its own, or drops one, stopped at every view that reads the column.
describe('A native part that changes the type of a column or drops it', () => {
    const native = (statement: string) => ({ '20260302-0900-a': ['parts:', '  - change:', '      native:', `        postgresql: ${statement}`] });
    const typeOf = async (column: string) => (await rows(`select format_type(a.atttypid, a.atttypmod) as type from pg_attribute a where a.attrelid = 'orders'::regclass and a.attname = '${column}'`))[0]?.type;

    test.each([
        ['with using', "alter table orders alter column total type bigint using case when total is null then 0 else total end"],
        ['among several changes of one statement', 'alter table orders add column note varchar(10), alter column total set data type bigint'],
        ['whose names are written in quotes', 'alter table "orders" alter column "total" type bigint'],
    ])('moves the views of schema/ that read the column out of its way and brings them back: a type %s', async (_, statement) => {
        await bare();
        await run(await scriptWithObjects(OBJECTS, {}));

        const notices = await run(await scriptWithObjects(OBJECTS, native(statement)));

        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(await typeOf('total')).toBe('bigint');
        expect(await rows('select total from v_b')).toEqual([{ total: null }]);
    });

    test('moves them for a column that goes, and the view of schema/ that no longer reads it comes back', async () => {
        await bare();
        await run(await scriptWithObjects(OBJECTS, {}));
        const without = OBJECTS.replace('select sum(total) as total from orders', 'select count(*) as total from orders');

        await run(await scriptWith(native('alter table orders drop column total'),
            { schemaFolder: folderWith({ '10-tables.sql': TABLES.replace(', total integer', ''), '20-objects.sql': without }) }));

        expect(await typeOf('total')).toBeUndefined();
        expect(await rows('select total from v_b')).toEqual([{ total: 0 }]);
    });
});

// Found by the tester on 1 January 2027: the run took the views away that block a change of a table, and not those that are built
// on a materialized view which a part drops.
describe('A view over a materialized view that a part drops', () => {
    const BOOK = 'create table book (id bigint primary key, title varchar(50));\n';
    const MID = 'create view mid as select id, title from low;';
    const LOW = 'create materialized view low as select id, title from book;\n';
    const AGAIN = 'create materialized view low as select id, upper(title) as title from book';
    const made = { '20260301-0900-low': ['parts:', '  - low:', '      native:', `        postgresql: ${LOW.trim().slice(0, -1)}`] };
    const again = {
        ...made,
        '20260302-0900-low-again': ['parts:', '  - gone:', '      native:', '        postgresql: drop materialized view low', '  - back:', '      native:', `        postgresql: ${AGAIN}`],
    };
    const withMid = (snippets: Record<string, string[]>, view = MID, low = `${AGAIN};\n`) =>
        scriptWith(snippets, { schemaFolder: folderWith({ '10-tables.sql': `${BOOK}${low}`, '20-objects.sql': view }) });

    test('goes before that part and comes back at the end of the run, as a view over a table does', async () => {
        await bare();
        await run(await withMid(made, MID, LOW));
        await exec("insert into book values (1, 'Emma')");

        await run(await withMid(again));

        expect(await rows('select title from mid')).toEqual([{ title: 'EMMA' }]);
    });

    test('goes for good where schema/ has it no more', async () => {
        await bare();
        await run(await withMid(made, MID, LOW));

        await run(await withMid(again, ''));

        expect(await rows("select to_regclass('mid') is null as gone, to_regclass('low') is not null as there")).toEqual([{ gone: true, there: true }]);
    });
});

// M7.41-AC-11: found by the tester on 1 January 2027. A view could not become a table of the same name, in one release or in two:
// views that schema/ no longer has went after all snippets, and the part that creates the table met the view.
describe('A view that schema/ no longer has, and whose name a part creates as a table', () => {
    const PERSON = 'create table person (id bigint primary key, name varchar(50) not null);\n';
    const VIEWS = 'create view customer as select id, name from person;\ncreate view v_names as select name from customer;\n';
    const TABLE = 'create table customer (id bigint primary key, name varchar(50) not null)';
    const before = () => scriptWith({}, { schemaFolder: folderWith({ '10-tables.sql': PERSON, '20-objects.sql': VIEWS }) });
    const after = (snippets: Record<string, string[]>, objects = 'create view v_names as select name from customer;\n') =>
        scriptWith(snippets, { schemaFolder: folderWith({ '10-tables.sql': `${PERSON}${TABLE};\n`, '20-objects.sql': objects }) });
    const kinds = () => rows("select c.relname as name, c.relkind as kind from pg_class c where c.relnamespace = current_schema()::regnamespace and c.relname in ('customer', 'v_names') order by 1");
    const CREATE = { '20270102-0900-customer': ['parts:', '  - create:', `      do: ${TABLE}`] };

    test('goes before that part, with the view of schema/ that is built on it, which comes back at the end of the run over the table', async () => {
        await bare();
        await run(await before());
        expect(await kinds()).toEqual([{ name: 'customer', kind: 'v' }, { name: 'v_names', kind: 'v' }]);

        const notices = await run(await after(CREATE));

        expect(await kinds()).toEqual([{ name: 'customer', kind: 'r' }, { name: 'v_names', kind: 'v' }]);
        expect(notices).toContain('20270102-0900-customer, part create: done');
        expect(notices.join('\n')).toContain('the view customer has the name of a table that this part creates');
        expect(await rows("select identity from mig_object where kind = 'view' order by 1")).toEqual([{ identity: 'v_names' }]);
    });

    test('goes as native SQL creates the table too, and a second run finds nothing to do', async () => {
        await bare();
        await run(await before());
        const script = await after({ '20270102-0900-customer': ['parts:', '  - create:', '      native:', `        postgresql: ${TABLE}`] });

        await run(script);

        expect((await kinds())[0]).toEqual({ name: 'customer', kind: 'r' });
        expect((await run(script)).at(-1)).toBe('Nothing to do.');
    });

    test('a dry run says before that the view goes, and changes nothing', async () => {
        await bare();
        await run(await before());

        const said = await run(await after(CREATE), { schema: schema(), dry_run: 'yes' });

        expect(said.join('\n')).toContain('customer');
        expect(said.filter(line => line.includes('would take away') || line.includes('would go') || line.includes('would be taken away')).join('\n')).toContain('customer');
        expect(await kinds()).toEqual([{ name: 'customer', kind: 'v' }, { name: 'v_names', kind: 'v' }]);
    });

    test('the other direction: a table that a part drops and a view of its name that schema/ has, which comes at the end of the run', async () => {
        await bare();
        await run(await after({}, ''));
        expect((await kinds())[0]).toEqual({ name: 'customer', kind: 'r' });

        await run(await scriptWith({ '20270103-0900-customer': ['parts:', '  - drop:', '      do: drop table customer'] },
            { schemaFolder: folderWith({ '10-tables.sql': PERSON, '20-objects.sql': VIEWS }) }));

        expect(await kinds()).toEqual([{ name: 'customer', kind: 'v' }, { name: 'v_names', kind: 'v' }]);
    });

    test('a view of that name that is no view of MIG-Ace is left alone, and the part stops with the words of PostgreSQL', async () => {
        await bare();
        await run(await scriptWith({}, { schemaFolder: folderWith({ '10-tables.sql': PERSON }) }));
        await exec('create view customer as select id, name from person');

        const { error } = await runFailing(await after(CREATE, ''));

        expect(error).toContain('relation "customer" already exists');
        expect((await kinds())[0]).toEqual({ name: 'customer', kind: 'v' });
    });
});

describe('An extension that the schema needs', () => {
    test('stops a run on a database without it, before anything changes', async () => {
        await bare();
        const script = await scriptWith(SNIPPET, { schemaFolder: folderWith({ '10.sql': `create extension if not exists no_such_extension;\n${TABLES}` }) });

        const { error } = await runFailing(script);

        expect(error).toBe('The schema needs the extension no_such_extension, which this database does not have. ' +
            'A user who may create extensions creates it once; then run again. This run changes nothing.');
        expect(await rows(`select count(*)::integer as tables from pg_tables where schemaname = '${schema()}'`)).toEqual([{ tables: 0 }]);
    });
});

// M4.6-AC-18, M4.6-AC-19, M4.6-AC-20
describe('An install', () => {
    test('runs every statement of the schema folder as a step, records every snippet as included and every object, and stores the fingerprint', async () => {
        await bare();
        const script = await scriptWith(SNIPPET, { schemaFolder: folderWith({ '10-tables.sql': TABLES, '20-objects.sql': OBJECTS }) });

        const notices = await run(script);

        expect(notices).toEqual([
            'install, part 10-tables.sql: done',
            'view v_a: created', 'view v_b: created', 'function f(): created', 'function tf(): created', 'trigger trg on order_item: created', 'procedure p(): created',
            'Views, functions, procedures and triggers: 6 created, 0 replaced, 0 dropped, 0 left alone.',
            'Installed. Every snippet is recorded as included.',
            'Done: 8 steps ran.',
        ]);
        expect(await rows("select snippet_uid, part, step, steps, state from mig_part_run where snippet_uid = '@install' order by id")).toEqual([
            { snippet_uid: '@install', part: '10-tables.sql', step: 1, steps: 2, state: 'done' },
            { snippet_uid: '@install', part: '10-tables.sql', step: 2, steps: 2, state: 'done' },
        ]);
        expect(await rows('select uid, state from mig_snippet')).toEqual([{ uid: 'UID1', state: 'included' }]);
        // M4.6-AC-14
        expect(await rows('select kind, identity, checksum is not null as known from mig_object order by kind, identity')).toEqual([
            { kind: 'function', identity: 'f()', known: true }, { kind: 'function', identity: 'tf()', known: true }, { kind: 'procedure', identity: 'p()', known: true },
            { kind: 'trigger', identity: 'trg on order_item', known: true }, { kind: 'view', identity: 'v_a', known: true }, { kind: 'view', identity: 'v_b', known: true },
        ]);
        expect(await rows("select value from mig_meta where key = 'fingerprint'")).toEqual([{ value: fingerprintOf(script) }]);
        expect(await rows('select distinct o.run_id = r.id as by_this_run, o.installed_at between r.started_at and r.ended_at as during_it from mig_object o, mig_run r'))
            .toEqual([{ by_this_run: true, during_it: true }]);
        expect(await rows("select obj_description('v_b'::regclass, 'pg_class') as comment")).toEqual([{ comment: 'Built on v_a' }]);
        expect(await rows(`select count(*)::integer as columns from information_schema.columns where table_schema = '${schema()}' and column_name = 'note'`))
            .toEqual([{ columns: 0 }]);
    });

    test('a second run does nothing: no statement of a snippet or an object runs', async () => {
        await bare();
        const script = await scriptWithObjects(OBJECTS);
        await run(script);
        const before = { rows: await rows('select count(*)::integer as rows from mig_part_run'), objects: await rows('select kind, identity, installed_at from mig_object order by 1, 2'), ids: await identifiers() };

        expect(objectNotices(await run(script))).toEqual(['Views, functions, procedures and triggers: 0 created, 0 replaced, 0 dropped, 6 left alone.']);
        expect(await rows('select count(*)::integer as rows from mig_part_run')).toEqual(before.rows);
        expect(await rows('select kind, identity, installed_at from mig_object order by 1, 2')).toEqual(before.objects);
        expect(await identifiers()).toEqual(before.ids);
    });

    test('a snippet added after the install is pending and runs', async () => {
        await bare();
        await run(await scriptWithObjects(OBJECTS));

        const notices = await run(await scriptWithObjects(OBJECTS, { ...SNIPPET, '20260303-0900-b': ['parts:', '  - q:', '      do: alter table orders add column later integer'] }));

        expect(notices.filter(notice => notice.includes('part'))).toEqual(['20260303-0900-b, part q: done']);
        expect(await rows('select uid, state from mig_snippet order by uid')).toEqual([{ uid: 'UID1', state: 'included' }, { uid: 'UID2', state: 'done' }]);
    });

    // M4.6-AC-16
    test('a part of an included snippet never runs, and ran is false for it', async () => {
        await bare();
        await run(await scriptWithObjects(OBJECTS));
        const repair = { '20260303-0900-repair': ['parts:', '  - fix:', '      when: ran a.p', '      do: alter table orders add column fixed integer'] };

        const notices = await run(await scriptWithObjects(OBJECTS, { ...SNIPPET, ...repair }));

        expect(notices.filter(notice => notice.includes('part'))).toEqual(['20260303-0900-repair, part fix: skipped, because this is not true: ran a.p']);
        expect(await rows("select count(*)::integer as rows from mig_part_run where snippet_uid = 'UID1'")).toEqual([{ rows: 0 }]);
    });

    // M4.6-AC-21
    test('that fails stops; the next run continues at the statement that failed', async () => {
        await bare();
        const broken = folderWith({ '10.sql': 'create table a (id bigint primary key);\ncreate table b (id bigint references c);\n' });
        const fixed = folderWith({ '10.sql': 'create table a (id bigint primary key);\ncreate table b (id bigint references a);\n' });

        const { error } = await runFailing(await scriptWith(SNIPPET, { schemaFolder: broken }));
        expect(error).toBe('install, part 10.sql: relation "c" does not exist');

        expect((await run(await scriptWith(SNIPPET, { schemaFolder: fixed }))).filter(notice => notice.startsWith('install'))).toEqual(['install, part 10.sql: done']);
        expect(await rows("select step, state from mig_part_run where snippet_uid = '@install' order by id")).toEqual([
            { step: 1, state: 'done' }, { step: 2, state: 'failed' }, { step: 2, state: 'done' },
        ]);
        expect(await rows("select value from mig_meta where key = 'install'")).toEqual([{ value: 'done' }]);
    });

    // M4.6-AC-17, M4.4-AC-04
    test('of a schema without a ledger happens also when a schema of extra_schemas has one', async () => {
        await bare();
        const first = schema();
        await run(await scriptWithObjects(OBJECTS));
        await bare();

        await run(await scriptWithObjects(OBJECTS), { schema: schema(), extra_schemas: first, install: 'yes' });

        expect(await rows("select value from mig_meta where key = 'install'")).toEqual([{ value: 'done' }]);
        expect(await rows(`select count(*)::integer as runs from ${first}.mig_run`)).toEqual([{ runs: 1 }]);
    });

    // M4.6-AC-23
    test('into a second schema of a database whose first schema is installed works, and the first is unchanged', async () => {
        await bare();
        const first = schema();
        const script = await scriptWithObjects(OBJECTS);
        await run(script);
        const before = await rows(`select count(*)::integer as rows from ${first}.mig_part_run`);
        await bare();

        await run(script);

        expect(await rows("select value from mig_meta where key = 'install'")).toEqual([{ value: 'done' }]);
        expect(await rows(`select count(*)::integer as rows from ${first}.mig_part_run`)).toEqual(before);
    });
});

// M4.6-AC-01, M4.6-AC-02, M4.6-AC-22, M4.6-AC-36, M5.2-AC-31
describe('The bookshop', () => {
    test('installed on an empty database and migrated from release 1.0.0 end in the same schema and the same stored fingerprint', async () => {
        const options = { schemaFolder: BOOKSHOP_SCHEMA };
        const empty = await emptyDatabase();
        const install = await runOn(empty, await scriptOf(BOOKSHOP_MIGRATIONS, options), 'public');
        const installed = await readModel(empty, 'public', 'mig_');
        const script = await scriptOf(BOOKSHOP_MIGRATIONS, options);
        const baseline = await bookshopBaseline();

        const migrate = await runOn(baseline, script, 'public');
        const migrated = await readModel(baseline, 'public', 'mig_');

        expect(differencesText(compare(installed, migrated))).toBe('');
        expect(await baseline.query("select value from mig_meta where key = 'fingerprint'")).toEqual(await empty.query("select value from mig_meta where key = 'fingerprint'"));
        expect(await baseline.query("select value from mig_meta where key = 'fingerprint'")).toEqual([{ value: fingerprintOf(script) }]);
        await expect(install.notices.join('\n') + '\n').toMatchFileSnapshot(path.join(HERE, 'bookshop-install.txt'));
        // The notices of a migration are the committed files of the test in bookshop-run.test.ts.
        expect(migrate.notices.filter(notice => notice.startsWith('Views, functions'))).toEqual(['Views, functions, procedures and triggers: 4 created, 2 replaced, 0 dropped, 0 left alone.']);
    });
});

// M7.28-AC-07: the trigger multiplied a quantity and a price as integers, and an order of expensive books failed with "integer out of range".
describe('The trigger of the bookshop that keeps the total of an order', () => {
    test('holds the sum of items whose price is near the largest integer: its function multiplies and sums as bigint, and the column of the total is one', async () => {
        const empty = await emptyDatabase();
        await runOn(empty, await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA }), 'public');
        await empty.send(`
            insert into customer (id, name, created_at, loyalty_level) values (1, 'Maria Example', now(), 'GOLD');
            insert into book (id, title, author, price_cents, stock) values (1, 'A first edition', 'Franz Kafka', 2147483647, 5);
            insert into orders (id, customer_id, status, created_at, total_cents, status_id) select 1, 1, 'OPEN', now(), 0, s.id from order_status s where s.code = 'OPEN';
            insert into order_item (id, order_id, book_id, quantity, price_cents) values (1, 1, 1, 2, 2147483647), (2, 1, 1, 3, 2147483647)`);

        expect(await empty.query('select total_cents::text as total from orders')).toEqual([{ total: '10737418235' }]);
        expect(await empty.query("select data_type from information_schema.columns where table_name = 'orders' and column_name = 'total_cents'")).toEqual([{ data_type: 'bigint' }]);
    });

    // In a project with rolling upgrades a function that a running release has cannot change: the corrected function has another name.
    test('runs a function with another name than the releases of the bookshop shipped, and the function of before is still there, unchanged and unused', async () => {
        const migrated = await bookshopBaseline();
        const before = await migrated.query("select md5(prosrc) as body from pg_proc where proname = 'refresh_order_total'");

        const run = await runOn(migrated, await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA }), 'public');

        expect(run.notices).toEqual(expect.arrayContaining(['function sum_order_total(): created', 'trigger trg_order_item_total on order_item: replaced']));
        expect(await migrated.query("select p.proname::text as function from pg_trigger g join pg_proc p on p.oid = g.tgfoid where g.tgname = 'trg_order_item_total'")).toEqual([{ function: 'sum_order_total' }]);
        expect(await migrated.query("select md5(prosrc) as body from pg_proc where proname = 'refresh_order_total'")).toEqual(before);
    });
});

// M4.6-AC-15
describe('A ledger of format 1', () => {
    test('is upgraded by a run and then behaves like a new one', async () => {
        await bare();
        for (const statement of baseline()) {
            await exec(statement);
        }
        // What the script of format 1 left: a database migrated by M4.4 and M4.5.
        // That script is older than the parameter install, and installs nothing here: the tables are there.
        // Its statements are those of then; its lines around them are those of the script of today, which a runner of today reads.
        await run(fs.readFileSync(path.join(HERE, 'fixtures', 'bookshop-script-format-1.sql'), 'utf8'), { schema: schema() });
        expect(await rows("select value from mig_meta where key = 'format'")).toEqual([{ value: '1' }]);

        const notices = await run(await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA }));

        expect(await rows("select value from mig_meta where key = 'format'")).toEqual([{ value: String(LEDGER_FORMAT) }]);
        expect(notices.filter(notice => notice.includes('part') && !notice.includes('already done'))).toEqual([
            '20260615-0900-order-total-bigint, part widen-total: the views v_order_totals go for a time. Those of schema/ are created again at the end of the run.',
            '20260615-0900-order-total-bigint, part widen-total: done',
        ]);
        expect(await rows('select count(*)::integer as objects from mig_object where checksum is not null')).toEqual([{ objects: 6 }]);
        expect(objectNotices(await run(await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA }))))
            .toEqual(['Views, functions, procedures and triggers: 0 created, 0 replaced, 0 dropped, 6 left alone.']);
    });
});

describe('Replacing objects', () => {
    const installed = async () => {
        await bare();
        await run(await scriptWithObjects(OBJECTS));
        return identifiers();
    };

    // M4.6-AC-27, M4.6-AC-25
    test('a function with a new body keeps its number, so that what depends on it stays', async () => {
        const before = await installed();

        const notices = await run(await scriptWithObjects(OBJECTS.replace('select 1 $$;\ncreate function tf', () => 'select 2 $$;\ncreate function tf')));

        expect(objectNotices(notices)).toEqual(['function f(): replaced', 'Views, functions, procedures and triggers: 0 created, 1 replaced, 0 dropped, 5 left alone.']);
        expect(await identifiers()).toEqual(before);
        expect(await rows('select f() as value')).toEqual([{ value: 2 }]);
    });

    // M4.6-AC-27
    test('a function is replaced however the author wrote its create: with or replace and more spaces, or indented under comments', async () => {
        const functions = (version: string) => [
            `create  or  replace function g() returns text language sql as $$ select 'create it${version}' $$;`,
            '  -- The answer.',
            '  -- Written by hand.',
            `  create function h() returns text language sql as $$ select 'h${version}' $$;`,
        ].join('\n');
        await bare();
        await run(await scriptWithObjects(functions('')));

        const notices = await run(await scriptWithObjects(functions(' again')));

        expect(objectNotices(notices)).toEqual(['function g(): replaced', 'function h(): replaced', 'Views, functions, procedures and triggers: 0 created, 2 replaced, 0 dropped, 0 left alone.']);
        expect(await rows('select g() as g, h() as h')).toEqual([{ g: 'create it again', h: 'h again' }]);
    });

    // M4.6-AC-27, M4.6-AC-26
    test('a function whose result type changed is dropped and created; one that a view uses fails with what depends on it', async () => {
        await installed();
        const used = OBJECTS + '\ncreate view v_f as select f() as value;';
        await run(await scriptWithObjects(used));

        const { error } = await runFailing(await scriptWithObjects(used.replace('create function f() returns integer language sql as $$ select 1 $$', () => 'create function f() returns text language sql as $$ select \'1\' $$')));

        expect(error).toBe('objects, part function f(): cannot drop function f() because other objects depend on it: view v_f depends on function f()');
        expect(await rows("select state from mig_part_run where snippet_uid = '@objects' and part = 'function f()' order by id")).toEqual([{ state: 'done' }, { state: 'failed' }]);
    });

    // M4.6-AC-28
    test('a view is replaced together with the views built on it, and permissions given on them are kept', async () => {
        const before = await installed();
        await exec('grant select on v_b to public');

        const notices = await run(await scriptWithObjects(OBJECTS.replace('sum(total) as total', 'sum(total) + 0 as total')));

        // M7.16-AC-01: the view built on it goes before it, without cascade, and comes back behind it as every object of schema/ does.
        expect(objectNotices(notices)).toEqual([
            'view v_a: the views v_b go for a time. Those of schema/ are created again at the end of the run.',
            'view v_a: replaced', 'view v_b: created',
            'Views, functions, procedures and triggers: 1 created, 1 replaced, 0 dropped, 4 left alone.',
        ]);
        const after = await identifiers();
        expect([after['view v_a'] === before['view v_a'], after['view v_b'] === before['view v_b'], after['routine f'] === before['routine f']]).toEqual([false, false, true]);
        expect(await rows("select has_table_privilege('public', 'v_b', 'select') as granted, obj_description('v_b'::regclass, 'pg_class') as comment"))
            .toEqual([{ granted: true, comment: 'Built on v_a' }]);
    });

    // M7.16-AC-01, from question 134: the replacement of a view took a function that reads it away with "cascade".
    describe('a view that changed, and what is built on it', () => {
        const BUILT_ON = [
            'create view v_total as select sum(total) as total from orders;',
            'create function total_now() returns bigint begin atomic select total from v_total; end;',
            'create procedure note_total() begin atomic insert into order_item (id, price) select 0, total from v_total; end;',
            'create view v_twice as select total_now() * 2 as twice;',
            'create function plain() returns bigint language sql as $$ select total from v_total $$;',
        ].join('\n');
        const CHANGED = BUILT_ON.replace('sum(total) as total', 'sum(total) + 0 as total');

        test('the functions and procedures whose body PostgreSQL knows go with the views built on it, and all come back with the permissions they had', async () => {
            await bare();
            await run(await scriptWithObjects(BUILT_ON, {}));
            await exec('revoke execute on function total_now() from public');
            await exec("do $$ begin create role shop_reader; exception when duplicate_object then null; end $$");
            await exec('grant execute on function total_now() to shop_reader; grant select on v_twice to shop_reader; grant select on v_total to shop_reader');
            const before = await identifiers();

            const notices = await run(await scriptWithObjects(CHANGED, {}));

            expect(objectNotices(notices)).toEqual([
                'view v_total: the views v_twice go for a time. Those of schema/ are created again at the end of the run.',
                'view v_total: the functions and procedures note_total(), total_now() go for a time. Those of schema/ are created again at the end of the run.',
                'view v_total: replaced', 'function total_now(): created', 'procedure note_total(): created', 'view v_twice: created',
                'Views, functions, procedures and triggers: 3 created, 1 replaced, 0 dropped, 1 left alone.',
            ]);
            const after = await identifiers();
            // A function with a body in a string is not tied to the view, and stays as it was.
            expect(after['routine plain']).toBe(before['routine plain']);
            expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
            expect(await rows(`select has_function_privilege('public', 'total_now()', 'execute') as everybody, has_function_privilege('shop_reader', 'total_now()', 'execute') as reader,
                has_table_privilege('shop_reader', 'v_twice', 'select') as twice, has_table_privilege('shop_reader', 'v_total', 'select') as total`))
                .toEqual([{ everybody: false, reader: true, twice: true, total: true }]);
            expect(await rows('select identity from mig_object where saved_grants is not null')).toEqual([]);
        });

        test('what is built on it and is not in schema/ does not come back: the run says so, and its definition is in the log', async () => {
            await bare();
            await run(await scriptWithObjects(BUILT_ON, {}));
            await exec('create view v_admin as select total from v_total; grant select on v_admin to public');
            await exec('create function admin_total() returns bigint begin atomic select total from v_total; end');

            const notices = await run(await scriptWithObjects(CHANGED, {}));

            expect(notices).toContain('view v_total: the view v_admin is built on the view v_total, which changed. It is not in schema/ and does not come back; its definition is in the log.');
            expect(notices).toContain('view v_total: the function admin_total() is built on the view v_total, which changed. It is not in schema/ and does not come back; its definition is in the log.');
            expect(await rows("select event, snippet_name, part, message from mig_log where event in ('view dropped', 'routine dropped') order by id")).toEqual([
                { event: 'view dropped', snippet_name: 'objects', part: 'view v_total', message: expect.stringMatching(/^create view "?shop_\d+"?\.v_admin as  ?SELECT total\s+FROM v_total;\nalter view .*v_admin owner to \S+;\ngrant select on .*v_admin to public;$/i) },
                { event: 'routine dropped', snippet_name: 'objects', part: 'view v_total', message: expect.stringMatching(/^CREATE OR REPLACE FUNCTION .*admin_total\(\)/) },
            ]);
            expect(Object.keys(await identifiers()).filter(name => name.includes('admin'))).toEqual([]);
        });

        test('a materialized view that is built on it stops the run: it holds data, and a snippet changes it first', async () => {
            await bare();
            await run(await scriptWithObjects(BUILT_ON, {}));
            await exec('create materialized view m_total as select total from v_total');

            const { error } = await runFailing(await scriptWithObjects(CHANGED, {}));

            expect(error).toBe('objects, part view v_total: The materialized view m_total uses the view v_total. It holds data and is not dropped by a run; change it with a snippet first.');
            expect(Object.keys(await identifiers()).sort()).toContain('view v_twice');
        });
    });

    // M4.6-AC-29
    test('a trigger is replaced', async () => {
        const before = await installed();

        const notices = await run(await scriptWithObjects(OBJECTS.replace('before insert on order_item', 'before insert or update on order_item')));

        expect(objectNotices(notices)[0]).toBe('trigger trg on order_item: replaced');
        expect((await identifiers())['trigger trg']).not.toBe(before['trigger trg']);
    });

    // M4.6-AC-30
    test('an object that the ledger has and the script no longer has is dropped: triggers, then views, then functions and procedures', async () => {
        await installed();

        const notices = await run(await scriptWithObjects('create function tf() returns trigger language plpgsql as $$ begin return new; end $$;'));

        expect(objectNotices(notices)).toEqual([
            'trigger trg on order_item: dropped', 'view v_b: dropped', 'view v_a: dropped', 'function f(): dropped', 'procedure p(): dropped',
            'Views, functions, procedures and triggers: 0 created, 0 replaced, 5 dropped, 1 left alone.',
        ]);
        expect(Object.keys(await identifiers()).sort()).toEqual(['routine tf']);
    });

    // M4.6-AC-31
    test('an object of these kinds that is neither in the ledger nor in the script is left alone and listed', async () => {
        await installed();
        await exec('create view v_admin as select count(*) as orders from orders');

        const notices = await run(await scriptWithObjects(OBJECTS));

        expect(notices).toContain('Left alone, not installed by MIG-Ace: view v_admin');
        expect(Object.keys(await identifiers())).toContain('view v_admin');
    });

    // M4.6-AC-32
    test('the parameter replace_objects=all replaces every object, whatever the checksums say', async () => {
        const before = await installed();

        const notices = await run(await scriptWithObjects(OBJECTS), { schema: schema(), replace_objects: 'all' });

        // The view that is built on another one goes with it for a time, and is created again: M7.16-AC-01.
        expect(objectNotices(notices).at(-1)).toBe('Views, functions, procedures and triggers: 1 created, 5 replaced, 0 dropped, 0 left alone.');
        expect((await identifiers())['view v_a']).not.toBe(before['view v_a']);
    });

    // M4.6-AC-33, M4.6-AC-24
    test('a change of white space or comments replaces nothing', async () => {
        const before = await installed();

        const notices = await run(await scriptWithObjects(OBJECTS.replace(/ as /g, '   as\n   ').replace('create view v_a', '-- The total of all orders.\ncreate  view v_a')));

        expect(objectNotices(notices)).toEqual(['Views, functions, procedures and triggers: 0 created, 0 replaced, 0 dropped, 6 left alone.']);
        expect(await identifiers()).toEqual(before);
    });

    // M4.6-AC-34
    test('a jump over several versions replaces what changed once, keeps the rest, and drops what is gone', async () => {
        const before = await installed();
        const now = OBJECTS.replace('sum(total) as total', 'sum(total) + 0 as total').replace('create procedure p() language sql as $$ select 1 $$;', '');

        const notices = await run(await scriptWithObjects(now));

        expect(objectNotices(notices).at(-1)).toBe('Views, functions, procedures and triggers: 1 created, 1 replaced, 1 dropped, 3 left alone.');
        const after = await identifiers();
        expect([after['routine f'] === before['routine f'], after['trigger trg'] === before['trigger trg'], 'routine p' in after]).toEqual([true, true, false]);
    });

    // M4.6-AC-35
    test('a failure while an object is replaced is recorded like a step, nothing after it runs, and the next run continues there', async () => {
        await installed();
        const broken = OBJECTS.replace('sum(total) as total', 'sum(no_such_column) as total').replace('select 1 $$;\ncreate function tf', () => 'select 3 $$;\ncreate function tf');

        const { error } = await runFailing(await scriptWithObjects(broken));

        expect(error).toBe('objects, part view v_a: column "no_such_column" does not exist');
        expect(await rows('select f() as value')).toEqual([{ value: 1 }]);
        const fixed = OBJECTS.replace('select 1 $$;\ncreate function tf', () => 'select 3 $$;\ncreate function tf');
        expect(objectNotices(await run(await scriptWithObjects(fixed))).at(-1)).toBe('Views, functions, procedures and triggers: 0 created, 1 replaced, 0 dropped, 5 left alone.');
        expect(await rows('select f() as value')).toEqual([{ value: 3 }]);
    });

    // M4.6-AC-24
    test('an object that somebody dropped by hand is created again', async () => {
        await installed();
        await exec('drop view v_b');

        expect(objectNotices(await run(await scriptWithObjects(OBJECTS)))[0]).toBe('view v_b: created');
    });
});

// M7.15-AC-07, question 126
describe('The last objects that leave schema/', () => {
    const shipped = new ReleaseSet([{ release: '1.0.0', date: '2026-03-20', basedOn: [], snippets: new Map(), changed: new Map(), objects: [{ kind: 'view', name: 'v_a', statement: 'create view v_a as select 1 as one;' }] }]);
    const none = (options: CompileOptions = {}) => scriptWith(SNIPPET, { schemaFolder: folderWith({ '10-tables.sql': TABLES.replace('total integer', 'total integer, note varchar(10)') }), ...options });

    test('are dropped by the script of a project whose release files have objects: the ledger says what it installed', async () => {
        await bare();
        await run(await scriptWithObjects(OBJECTS, {}));

        const notices = await run(await none({ releases: shipped }));

        expect(objectNotices(notices)).toEqual(['trigger trg on order_item: dropped', 'view v_b: dropped', 'view v_a: dropped', 'function f(): dropped', 'procedure p(): dropped', 'function tf(): dropped',
            'Views, functions, procedures and triggers: 0 created, 0 replaced, 6 dropped, 0 left alone.']);
        expect(await identifiers()).toEqual({});
        expect(await rows('select count(*)::integer as objects from mig_object')).toEqual([{ objects: 0 }]);
    });

    test('have both statements in a script with phases: the one before the parts of the phase finish, and the one at the end', async () => {
        const script = await none({ releases: shipped, ha: true });

        expect(script).toContain('select pg_temp.migace_objects_gone(array[]::text[])');
        expect(script).toContain('select pg_temp.migace_objects_end(array[]::text[])');
    });

    test('leave the script of a project that never had an object as it was: it has no statement for objects', async () => {
        const never = new ReleaseSet([{ release: '1.0.0', date: '2026-03-20', basedOn: [], snippets: new Map(), changed: new Map(), objects: [] }]);

        expect(await none({ releases: never })).toBe(await none());
        expect(await none()).not.toContain('select pg_temp.migace_objects_end(');
        expect(await none({ releases: never, ha: true })).not.toContain('select pg_temp.migace_objects_gone(');
    });
});

// M7.16-AC-02. Question 133 said that a generated column goes with its column without a word. That was PostgreSQL 14,
// which MIG-Ace does not support: since PostgreSQL 15 the database refuses the drop, as it does for a rule or a policy.
describe('A generated column that is built on a column that a part drops', () => {
    const GENERATED = 'alter table orders add column net integer; alter table orders add column gross integer generated always as (net * 2) stored';
    const part = (statement: string) => ({ '20260302-0900-a': ['parts:', '  - change:', `      do: ${statement}`] });
    const columns = async () => (await rows("select column_name from information_schema.columns where table_schema = current_schema() and table_name = 'orders' order by ordinal_position")).map(row => row.column_name);

    test('is not lost without a word: PostgreSQL refuses the part, and the failure names the generated column', async () => {
        await bare();
        await run(await scriptWithObjects('', {}));
        await exec(GENERATED);

        const { error } = await runFailing(await scriptWithObjects('', part('alter table orders drop column net')));

        expect(error).toBe('20260302-0900-a, part change: cannot drop column net of table orders because other objects depend on it');
        expect(await rows("select error_detail from mig_part_run where state = 'failed'")).toEqual([{ error_detail: expect.stringContaining('column gross of table orders depends on column net of table orders') }]);
        expect(await columns()).toEqual(['id', 'total', 'net', 'gross']);
    });

    test('goes when a part drops it by its name, and then the column that it was built on can go too', async () => {
        await bare();
        await run(await scriptWithObjects('', {}));
        await exec(GENERATED);

        await run(await scriptWithObjects('', { '20260302-0900-a': ['parts:', '  - drop-gross:', '      do: alter table orders drop column gross', '  - drop-net:', '      do: alter table orders drop column net'] }));

        expect(await columns()).toEqual(['id', 'total']);
    });
});

describe('Views that block a change of a column', () => {
    const WIDEN = { '20260302-0900-a': ['parts:', '  - widen:', '      do: alter table orders alter column total type bigint'] };

    // M4.6-AC-37, M4.6-AC-38
    test('go before the part and come back at the end of the run, with the permissions they had', async () => {
        await bare();
        await run(await scriptWithObjects(OBJECTS, {}));
        await exec('grant select on v_b to public');

        const notices = await run(await scriptWithObjects(OBJECTS, WIDEN));

        expect(notices.slice(0, 2)).toEqual([
            '20260302-0900-a, part widen: the views v_a, v_b go for a time. Those of schema/ are created again at the end of the run.',
            '20260302-0900-a, part widen: done',
        ]);
        expect(objectNotices(notices)).toEqual(['view v_a: created', 'view v_b: created', 'Views, functions, procedures and triggers: 2 created, 0 replaced, 0 dropped, 4 left alone.']);
        expect(await rows("select has_table_privilege('public', 'v_b', 'select') as granted, data_type from information_schema.columns where table_schema = current_schema() and table_name = 'orders' and column_name = 'total'"))
            .toEqual([{ granted: true, data_type: 'bigint' }]);
    });

    // M4.6-AC-39
    test('a view that is not in the script is named, and its definition is written into the log', async () => {
        await bare();
        await run(await scriptWithObjects(OBJECTS, {}));
        await exec('create view v_admin as select total from orders');

        const notices = await run(await scriptWithObjects(OBJECTS, WIDEN));

        expect(notices).toContain('20260302-0900-a, part widen: the view v_admin uses a column that this part changes. It is not in schema/ and does not come back; its definition is in the log.');
        expect(await rows("select message from mig_log where event = 'view dropped'")).toEqual([{ message: expect.stringMatching(/^create view "?shop_\d+"?\.v_admin as  ?SELECT total\s+FROM orders/) }]);
    });

    // M4.6-AC-40
    test('a run that fails after the drop leaves the views missing; the next run creates them', async () => {
        await bare();
        await run(await scriptWithObjects(OBJECTS, {}));
        const failing = { ...WIDEN, '20260303-0900-b': ['parts:', '  - broken:', '      do: delete from no_such_table'] };

        await runFailing(await scriptWithObjects(OBJECTS, failing));
        expect(Object.keys(await identifiers()).filter(name => name.startsWith('view'))).toEqual([]);

        await exec('create table no_such_table (id bigint)');
        await run(await scriptWithObjects(OBJECTS, failing));
        expect(Object.keys(await identifiers()).filter(name => name.startsWith('view')).sort()).toEqual(['view v_a', 'view v_b']);
    });

    // M4.6-AC-37
    test('the change runs in the same transaction as the drop: when it fails, the views are still there', async () => {
        await bare();
        await run(await scriptWithObjects(OBJECTS, {}));

        await runFailing(await scriptWithObjects(OBJECTS, { '20260302-0900-a': ['parts:', '  - widen:', '      do: alter table orders alter column total type date'] }));

        expect(Object.keys(await identifiers()).filter(name => name.startsWith('view')).sort()).toEqual(['view v_a', 'view v_b']);
    });
});

// M7.15-AC-01
describe('Functions and procedures with a body that PostgreSQL knows, which block a change of a column', () => {
    const WIDEN = { '20260302-0900-a': ['parts:', '  - widen:', '      do: alter table orders alter column total type bigint'] };
    const ROUTINES = [
        'create function has_total() returns boolean begin atomic select exists (select 1 from orders where total > 0); end;',
        'create procedure zero_totals() begin atomic update orders set total = 0; end;',
        'create view v_has as select has_total() as yes;',
        'create function seen() returns boolean return (select yes from v_has);',
        'create function plain_total() returns bigint language sql as $$ select sum(total) from orders $$;',
    ].join('\n');
    const routines = async () => Object.keys(await identifiers()).filter(name => !name.startsWith('trigger')).sort();
    const ALL = ['routine has_total', 'routine plain_total', 'routine seen', 'routine zero_totals', 'view v_has'];

    test('go before the part, with the views and the functions built on them, and come back at the end of the run, with the permissions they had', async () => {
        await bare();
        await run(await scriptWithObjects(ROUTINES, {}));
        await exec('revoke execute on function has_total() from public');
        await exec("do $$ begin create role shop_reader; exception when duplicate_object then null; end $$");
        await exec('grant execute on function has_total() to shop_reader');
        await exec('grant select on v_has to public');
        const before = await identifiers();

        const notices = await run(await scriptWithObjects(ROUTINES, WIDEN));

        expect(notices.slice(0, 3)).toEqual([
            '20260302-0900-a, part widen: the views v_has go for a time. Those of schema/ are created again at the end of the run.',
            '20260302-0900-a, part widen: the functions and procedures has_total(), seen(), zero_totals() go for a time. Those of schema/ are created again at the end of the run.',
            '20260302-0900-a, part widen: done',
        ]);
        expect(objectNotices(notices)).toEqual(['function has_total(): created', 'procedure zero_totals(): created', 'view v_has: created', 'function seen(): created',
            'Views, functions, procedures and triggers: 4 created, 0 replaced, 0 dropped, 1 left alone.']);
        expect(await rows(`select has_function_privilege('public', 'has_total()', 'execute') as has_total, has_function_privilege('shop_reader', 'has_total()', 'execute') as reader,
            has_function_privilege('public', 'zero_totals()', 'execute') as zero_totals,
            has_function_privilege('public', 'seen()', 'execute') as seen, has_table_privilege('public', 'v_has', 'select') as v_has`))
            .toEqual([{ has_total: false, reader: true, zero_totals: true, seen: true, v_has: true }]);
        // The body of the other function is a text for PostgreSQL: nothing ties it to the column, and it stays.
        expect((await identifiers())['routine plain_total']).toBe(before['routine plain_total']);
        expect(await rows('select identity, saved_grants from mig_object where saved_grants is not null')).toEqual([]);
    });

    test('one that uses another column of the table stays, and so does a view on another column', async () => {
        const others = `${ROUTINES}\ncreate function count_ids() returns bigint begin atomic select count(id) from orders; end;\ncreate view v_ids as select id from orders;`;
        await bare();
        await run(await scriptWithObjects(others, {}));
        const before = await identifiers();

        const notices = await run(await scriptWithObjects(others, WIDEN));

        expect(notices.filter(notice => notice.includes('go for a time')).join('\n')).not.toMatch(/count_ids|v_ids/);
        const after = await identifiers();
        expect([after['routine count_ids'], after['view v_ids']]).toEqual([before['routine count_ids'], before['view v_ids']]);
    });

    test('one that is not in the script is named, and its definition is written into the log with its permissions', async () => {
        await bare();
        await run(await scriptWithObjects(ROUTINES, {}));
        await exec('create function admin_total() returns bigint begin atomic select sum(total) from orders; end');
        await exec('revoke execute on function admin_total() from public');

        const notices = await run(await scriptWithObjects(ROUTINES, WIDEN));

        expect(notices).toContain('20260302-0900-a, part widen: the function admin_total() uses a column that this part changes. It is not in schema/ and does not come back; its definition is in the log.');
        expect(notices).toContain('20260302-0900-a, part widen: the functions and procedures admin_total(), has_total(), seen(), zero_totals() go for a time. Those of schema/ are created again at the end of the run.');
        const [{ message }] = await rows("select message from mig_log where event = 'routine dropped'");
        expect(message).toMatch(/^CREATE OR REPLACE FUNCTION "?shop_\d+"?\.admin_total\(\)[^]*BEGIN ATOMIC[^]*;\nalter function "?shop_\d+"?\.admin_total\(\) owner to \S+;\nrevoke execute on function "?shop_\d+"?\.admin_total\(\) from public;$/);
        expect(await routines()).toEqual(ALL);
    });

    test('one that the script no longer has goes before the part that drops its column, with its definition in the log, and leaves the ledger at the end', async () => {
        await bare();
        await run(await scriptWithObjects(ROUTINES, {}));
        const without = ROUTINES.split('\n').filter(line => !/has_total|zero_totals|v_has|seen/.test(line)).join('\n').replace('sum(total)', 'count(*)');
        const dropped = scriptWith({ '20260302-0900-a': ['parts:', '  - drop-total:', '      do: alter table orders drop column total'] },
            { schemaFolder: folderWith({ '10-tables.sql': TABLES.replace(', total integer', ''), '20-objects.sql': without }) });

        const notices = await run(await dropped);

        expect(notices.filter(notice => notice.includes('not in schema/')).map(notice => notice.split(' uses ')[0])).toEqual([
            '20260302-0900-a, part drop-total: the view v_has', '20260302-0900-a, part drop-total: the function has_total()',
            '20260302-0900-a, part drop-total: the function seen()', '20260302-0900-a, part drop-total: the procedure zero_totals()',
        ]);
        expect(objectNotices(notices)).toEqual(['function plain_total(): replaced', 'view v_has: dropped', 'function has_total(): dropped', 'function seen(): dropped', 'procedure zero_totals(): dropped',
            'Views, functions, procedures and triggers: 0 created, 1 replaced, 4 dropped, 0 left alone.']);
        expect(await routines()).toEqual(['routine plain_total']);
        expect(await rows('select kind, identity from mig_object order by identity')).toEqual([{ kind: 'function', identity: 'plain_total()' }]);
    });

    test('the change runs in the same transaction as the drop: when it fails, they are still there', async () => {
        await bare();
        await run(await scriptWithObjects(ROUTINES, {}));
        const before = await identifiers();

        await runFailing(await scriptWithObjects(ROUTINES, { '20260302-0900-a': ['parts:', '  - widen:', '      do: alter table orders alter column total type date'] }));

        expect(await identifiers()).toEqual(before);
    });

    test('a run that fails after the drop leaves them missing; the next run creates them', async () => {
        await bare();
        await run(await scriptWithObjects(ROUTINES, {}));
        const failing = { ...WIDEN, '20260303-0900-b': ['parts:', '  - broken:', '      do: delete from no_such_table'] };

        await runFailing(await scriptWithObjects(ROUTINES, failing));
        expect(await routines()).toEqual(['routine plain_total']);

        await exec('create table no_such_table (id bigint)');
        await run(await scriptWithObjects(ROUTINES, failing));
        expect(await routines()).toEqual(ALL);
    });

    test('one that something else is built on, such as a default of a column, stops the part: PostgreSQL names what depends on it, and nothing goes', async () => {
        await bare();
        await run(await scriptWithObjects(ROUTINES, {}));
        await exec('alter table order_item alter column price set default (case when has_total() then 1 else 0 end)');
        const before = await identifiers();

        const { error } = await runFailing(await scriptWithObjects(ROUTINES, WIDEN));

        expect(error).toContain('cannot drop function has_total() because other objects depend on it: default value for column price of table order_item depends on function has_total()');
        expect(await identifiers()).toEqual(before);
    });
});

// M7.28-AC-04
describe('A view or a function of an administrator that stands in the way of a part', () => {
    const KINDS = [
        ['changes the type of a column', 'alter table orders alter column total type bigint', 'total', 'orders', 'uses a column that this part changes'],
        ['drops a column', 'alter table orders drop column total', 'total', 'orders', 'uses a column that this part changes'],
        ['drops a table', 'drop table order_item', 'price', 'order_item', 'uses a table that this part drops'],
    ] as const;
    const partThat = (statement: string) => ({ '20260302-0900-a': ['parts:', '  - change:', `      do: ${statement}`] });
    /** A view as an administrator makes one: with an option, a comment, an owner of its own and a permission. */
    const viewOfAnAdministrator = async (column: string, table: string) => {
        await exec("do $$ begin create role report_owner; exception when duplicate_object then null; end $$");
        await exec("do $$ begin create role report_reader; exception when duplicate_object then null; end $$");
        await exec(`grant usage on schema ${schema()} to report_owner`);
        await exec(`grant select on ${table} to report_owner`);
        await exec(`create view v_admin with (security_barrier) as select ${column} from ${table}`);
        await exec("comment on view v_admin is 'The report of an administrator''s'");
        await exec('alter view v_admin owner to report_owner');
        await exec('grant select on v_admin to report_reader');
    };
    const asItWas = () => rows(`
        select c.reloptions::text as options, pg_get_userbyid(c.relowner) as owner, obj_description(c.oid, 'pg_class') as comment,
            has_table_privilege('report_reader', c.oid, 'select') as granted
        from pg_class c where c.relnamespace = current_schema()::regnamespace and c.relname = 'v_admin'`);

    test.each(KINDS)('a part that %s takes the view away, names it, and the log keeps every statement that brings it back as it was', async (_, statement, column, table, uses) => {
        await bare();
        await run(await scriptWithObjects('', {}));
        await viewOfAnAdministrator(column, table);

        const notices = await run(await scriptWithObjects('', partThat(statement)));

        expect(notices).toContain(`20260302-0900-a, part change: the view v_admin ${uses}. It is not in schema/ and does not come back; its definition is in the log.`);
        expect(notices).toContain('20260302-0900-a, part change: done');
        expect(await asItWas()).toEqual([]);
        const [{ message }] = await rows("select message from mig_log where event = 'view dropped'");
        const view = `"?${schema()}"?\\.v_admin`;
        expect(message).toMatch(new RegExp(`^create view ${view} with \\(security_barrier=true\\) as  ?SELECT ${column}\\s+FROM ${table};\n`
            + `alter view ${view} owner to report_owner;\ncomment on view ${view} is 'The report of an administrator''s';\ngrant SELECT on ${view} to report_reader;$`));
    });

    test('what the log keeps is run as it stands, and the view is there again with its option, its owner, its comment and its permission', async () => {
        await bare();
        await run(await scriptWithObjects('', {}));
        await viewOfAnAdministrator('total', 'orders');
        const was = await asItWas();
        expect(was).toEqual([{ options: '{security_barrier=true}', owner: 'report_owner', comment: "The report of an administrator's", granted: true }]);

        await run(await scriptWithObjects('', partThat('alter table orders alter column total type bigint')));
        const [{ message }] = await rows("select message from mig_log where event = 'view dropped'");
        await exec(message as string);

        expect(await asItWas()).toEqual(was);
    });

    test('a view without an option and without a comment is logged without them, with its owner', async () => {
        await bare();
        await run(await scriptWithObjects('', {}));
        await exec('create view v_admin as select total from orders');

        await run(await scriptWithObjects('', partThat('alter table orders alter column total type bigint')));

        const [{ message }] = await rows("select message from mig_log where event = 'view dropped'");
        expect(message).toMatch(new RegExp(`^create view "?${schema()}"?\\.v_admin as  ?SELECT total\\s+FROM orders;\nalter view "?${schema()}"?\\.v_admin owner to \\S+;$`));
    });

    test('a function of an administrator is logged with its owner, its comment and its permissions, and what the log keeps brings it back', async () => {
        await bare();
        await run(await scriptWithObjects('', {}));
        await exec("do $$ begin create role report_owner; exception when duplicate_object then null; end $$");
        await exec(`grant usage, create on schema ${schema()} to report_owner`);
        await exec('grant select on order_item to report_owner');
        await exec('create function admin_items() returns bigint begin atomic select sum(price) from order_item; end');
        await exec("comment on function admin_items() is 'Counted for a report'");
        await exec('alter function admin_items() owner to report_owner');
        await exec('revoke execute on function admin_items() from public');
        const asItWas = () => rows(`select pg_get_userbyid(p.proowner) as owner, obj_description(p.oid, 'pg_proc') as comment, has_function_privilege('public', p.oid, 'execute') as open
            from pg_proc p where p.pronamespace = current_schema()::regnamespace and p.proname = 'admin_items'`);
        const was = await asItWas();

        const notices = await run(await scriptWithObjects('', partThat('alter table order_item alter column price type bigint')));

        expect(notices).toContain('20260302-0900-a, part change: the function admin_items() uses a column that this part changes. It is not in schema/ and does not come back; its definition is in the log.');
        expect(await asItWas()).toEqual([]);
        const [{ message }] = await rows("select message from mig_log where event = 'routine dropped'");
        const routine = `function "?${schema()}"?\\.admin_items\\(\\)`;
        expect(message).toMatch(new RegExp(`BEGIN ATOMIC[^]*;\nalter ${routine} owner to report_owner;\ncomment on ${routine} is 'Counted for a report';\nrevoke execute on ${routine} from public;$`));
        await exec(message as string);
        expect(await asItWas()).toEqual(was);
        expect(was).toEqual([{ owner: 'report_owner', comment: 'Counted for a report', open: false }]);
    });

    test('a part that drops a table takes a view of schema/ away for a time, and a view built on a view of an administrator with it', async () => {
        await bare();
        const items = 'create view v_items as select count(*) as items from order_item;';
        await run(await scriptWithObjects(items, {}));
        await exec('create view v_admin as select price from order_item');
        await exec('create view v_admin_sum as select sum(price) as total from v_admin');

        const notices = await run(await scriptWithObjects('create view v_items as select count(*) as items from orders;', partThat('drop table order_item')));

        expect(notices).toContain('20260302-0900-a, part change: the views v_items, v_admin, v_admin_sum go for a time. Those of schema/ are created again at the end of the run.');
        expect(await rows("select message from mig_log where event = 'view dropped' order by id")).toEqual([
            { message: expect.stringContaining('.v_admin as') }, { message: expect.stringContaining('.v_admin_sum as') }]);
        expect(await rows(`select viewname from pg_views where schemaname = '${schema()}'`)).toEqual([{ viewname: 'v_items' }]);
        expect(await rows(`select count(*)::integer as tables from pg_tables where schemaname = '${schema()}' and tablename = 'order_item'`)).toEqual([{ tables: 0 }]);
    });

    test('a part that drops a table which a materialized view reads stops, as one that changes a column does, and nothing goes', async () => {
        await bare();
        await run(await scriptWithObjects('', {}));
        await exec('create materialized view m_items as select price from order_item');

        const { error } = await runFailing(await scriptWithObjects('', partThat('drop table order_item')));

        expect(error).toBe('20260302-0900-a, part change: The materialized view m_items uses a table that this part drops. It holds data and is not dropped by a run; change it with a snippet first.');
        expect(await rows(`select count(*)::integer as tables from pg_tables where schemaname = '${schema()}' and tablename = 'order_item'`)).toEqual([{ tables: 1 }]);
    });

    test('a part that drops a table which is not there fails with the words of PostgreSQL, as before', async () => {
        await bare();
        await run(await scriptWithObjects('', {}));

        const { error } = await runFailing(await scriptWithObjects('', partThat('drop table no_such_table')));

        expect(error).toBe('20260302-0900-a, part change: table "no_such_table" does not exist');
    });

    test('the run counts at its end what it took away and did not bring back, and says nothing of it when there is none', async () => {
        await bare();
        const views = 'create view v_a as select sum(total) as total from orders;';
        await run(await scriptWithObjects(views, {}));
        await exec('create view v_admin as select total from orders');
        await exec('create function admin_total() returns bigint begin atomic select sum(total) from orders; end');

        const notices = await run(await scriptWithObjects(views, partThat('alter table orders alter column total type bigint')));

        expect(notices).toContain('Taken away, not of schema/: 2 (function admin_total(), view v_admin). They do not come back; the log keeps what brings each back.');
        expect((await run(await scriptWithObjects(views, { ...partThat('alter table orders alter column total type bigint'), '20260303-0900-b': ['parts:', '  - more:', '      do: alter table orders add column note varchar(10)'] })))
            .filter(notice => notice.startsWith('Taken away'))).toEqual([]);
    });
});

