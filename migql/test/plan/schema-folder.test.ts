import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { objectChecksum, readSchemaFolder, statementsOf } from '../../generators/postgresql/schema-folder.js';
import { folderWith } from './project-folder.js';

beforeAll(() => loadModule());

const BOOKSHOP_SCHEMA = fileURLToPath(new URL('../../../examples/bookshop/schema', import.meta.url));

// M4.6-AC-03
describe('The files of schema/', () => {
    test('are split into statements by PostgreSQL\'s parser, in the order of the file names and of each file', () => {
        const folder = folderWith({
            '20-code.sql': [
                "create function f(a integer) returns integer language sql begin atomic select a; select a + 1; end;",
                "create procedure p() language plpgsql as $$ begin raise notice 'one; two'; end $$;",
                "do $$ begin perform 1; end $$;",
                "insert into t (note) values ('a; b');",
            ].join('\n'),
            '10-tables.sql': 'create table t (id bigint primary key, note text);\n',
            'README.md': 'not; sql;',
        });

        const schema = readSchemaFolder(folder);

        expect(schema.problems).toEqual([]);
        expect([...schema.install, ...schema.objects].sort((a, b) => a.order - b.order).map(each => `${each.file}:${each.line}`)).toEqual([
            '10-tables.sql:1', '20-code.sql:1', '20-code.sql:2', '20-code.sql:3', '20-code.sql:4',
        ]);
        expect(schema.install.map(each => each.sql)).toEqual([
            'create table t (id bigint primary key, note text)', 'do $$ begin perform 1; end $$', "insert into t (note) values ('a; b')",
        ]);
    });

    // Found by the tester on 1 January 2027: every pg_dump since August 2025 writes the two lines, and a schema that a project took
    // from pg_dump stopped at the first with a syntax error at a backslash.
    test('a file that pg_dump wrote is read without its lines restrict and unrestrict, which are commands of psql, and every statement keeps its line', () => {
        const folder = folderWith({ '101-schema.sql': ['--', '-- PostgreSQL database dump', '--', '', '\\restrict GwDgeOnE3xYz', '', 'SET statement_timeout = 0;', 'CREATE TABLE public.book (id bigint NOT NULL);', '', '\\unrestrict GwDgeOnE3xYz', ''].join('\n') });

        const read = readSchemaFolder(folder);

        expect(read.problems).toEqual([]);
        expect(read.install.map(statement => [statement.line, statement.sql.split(' ')[0]])).toEqual([[7, 'SET'], [8, 'CREATE']]);
    });

    // Found by the tester on 2 January 2027: pg_dump empties the search path of its session, and the files of schema/ run in one
    // session. A view in a file behind the dump could then be written neither with its schema nor without it.
    test('the statement with which pg_dump empties the search path is left out, so that a file behind the dump finds the schema of the migration', () => {
        const folder = folderWith({
            '101-schema.sql': ['SET statement_timeout = 0;', "SELECT pg_catalog.set_config('search_path', '', false);", 'CREATE TABLE public.book (id bigint NOT NULL);', ''].join('\n'),
            '200-views.sql': 'create view dear as select id from book;\n',
        });

        const read = readSchemaFolder(folder);

        expect(read.problems).toEqual([]);
        expect(read.install.map(statement => [statement.line, statement.sql.split(' ')[0]])).toEqual([[1, 'SET'], [3, 'CREATE']]);
        expect(read.objects.map(object => object.identity)).toEqual(['dear']);
    });

    test('another statement that sets the search path, or a value in it, stays as it is written', () => {
        const read = readSchemaFolder(folderWith({ '10.sql': "select pg_catalog.set_config('search_path', 'public', false);\nset search_path = '';\ncreate table book (id bigint);\n" }));

        expect(read.install).toHaveLength(3);
    });

    test('another command of psql in a schema file is still a problem, which names the line', () => {
        expect(readSchemaFolder(folderWith({ '10.sql': 'create table book (id bigint);\n\\connect other\n' })).problems).toHaveLength(1);
    });

    test('are read in the order of their names, whatever order the file system gives', () => {
        const names = Array.from({ length: 30 }, (_, index) => `${String(30 - index).padStart(2, '0')}-tables.sql`);
        const folder = folderWith(Object.fromEntries(names.map(name => [name, `create table t${name.slice(0, 2)} (id bigint);\n`])));

        expect(readSchemaFolder(folder).install.map(each => each.file)).toEqual([...names].sort());
    });

    test('an empty file and a file with comments only give no statement and no problem', () => {
        expect(readSchemaFolder(folderWith({ '10.sql': '', '20.sql': '\n  \n', '30.sql': '-- Nothing here yet.\n' })))
            .toEqual({ install: [], objects: [], extensions: [], problems: [] });
    });

    // libuv gives the names in the order of their bytes on Linux; Windows gives them without regard to the case of letters.
    test('are read in the order of the characters of their names, also where only the case of a letter differs', () => {
        const folder = folderWith({ '10-a.sql': 'create table a (id bigint);\n', '10-Z.sql': 'create table z (id bigint);\n', '20-b.sql': 'create table b (id bigint);\n' });

        expect(readSchemaFolder(folder).install.map(each => each.file)).toEqual(['10-Z.sql', '10-a.sql', '20-b.sql']);
    });

    test('of the bookshop are read without a problem', () => {
        const schema = readSchemaFolder(BOOKSHOP_SCHEMA);

        expect(schema.problems).toEqual([]);
        expect(schema.objects.map(object => `${object.kind} ${object.identity}`)).toEqual([
            'view v_order_totals', 'view v_top_customers', 'function refresh_order_total()', 'function sum_order_total()', 'trigger trg_order_item_total on order_item',
            'procedure cancel_open_orders(interval)',
        ]);
        expect(schema.extensions).toEqual([]);
    });
});

// M4.6-AC-04, M4.6-AC-05
// M7.41-AC-09: found by the tester on 1 January 2027. A comment on a view that a release has could not be shipped: it was no part
// of the checksum that decides whether a run replaces the view.
describe('The checksum of a view, a function, a procedure and a trigger', () => {
    const VIEW = 'create view v_books as select 1 as n;\n';
    const checksumOf = (text: string, name = 'v_books') => readSchemaFolder(folderWith({ '10.sql': text })).objects.find(object => object.name === name)!.checksum;

    test('covers its comments and its grants: another comment, a new grant or one that goes is another checksum', () => {
        const plain = checksumOf(VIEW);
        const commented = checksumOf(`${VIEW}comment on view v_books is 'the books';\n`);

        expect(commented).not.toBe(plain);
        expect(checksumOf(`${VIEW}comment on view v_books is 'all books';\n`)).not.toBe(commented);
        expect(checksumOf(`${VIEW}grant select on v_books to public;\n`)).not.toBe(plain);
        expect(checksumOf(`${VIEW}comment on view v_books is 'the books';\ngrant select on v_books to public;\n`)).not.toBe(commented);
        // Every comment and grant counts, not the last one alone.
        expect(checksumOf(`${VIEW}comment on view v_books is 'all books';\ngrant select on v_books to public;\n`))
            .not.toBe(checksumOf(`${VIEW}comment on view v_books is 'the books';\ngrant select on v_books to public;\n`));
    });

    test('is the one of the statement alone for an object without a comment and a grant, and does not change with white space or with a comment of SQL', () => {
        expect(checksumOf(VIEW)).toBe(objectChecksum('create view v_books as select 1 as n'));
        expect(checksumOf(`${VIEW}-- a note\ncomment   on view v_books\n  is 'the books';\n`)).toBe(checksumOf(`${VIEW}comment on view v_books is 'the books';\n`));
    });

    test('of a function and of a trigger covers theirs too, and the comment of one object does not change the checksum of another', () => {
        const code = "create function f() returns trigger language plpgsql as 'begin return new; end';\ncreate table t (id bigint);\ncreate trigger trg before insert on t for each row execute function f();\n";

        expect(checksumOf(`${code}comment on function f() is 'marks';\n`, 'f')).not.toBe(checksumOf(code, 'f'));
        expect(checksumOf(`${code}comment on trigger trg on t is 'marks';\n`, 'trg')).not.toBe(checksumOf(code, 'trg'));
        expect(checksumOf(`${code}comment on trigger trg on t is 'marks';\n`, 'f')).toBe(checksumOf(code, 'f'));
    });
});

describe('Replaceable objects and install statements', () => {
    const folder = () => folderWith({
        '10.sql': [
            'create table orders (id bigint primary key, total integer);',
            '-- The totals.',
            'create view v_totals as select sum(total) as total from orders;',
            "comment on view v_totals is 'All orders';",
            'grant select on v_totals to public;',
            'create materialized view m_totals as select sum(total) as total from orders;',
            'create function f(a integer, b text default \'x\', out c integer) language sql as $$ select a $$;',
            "comment on function f(integer, text) is 'F';",
            'grant execute on function f(integer, text) to public;',
            'create procedure p(n bigint[]) language sql as $$ select 1 $$;',
            'create function tf() returns trigger language plpgsql as $$ begin return new; end $$;',
            'create trigger trg after insert on orders for each row execute function tf();',
            "comment on table orders is 'Orders';",
        ].join('\n'),
    });

    test('a view, a function, a procedure and a trigger are objects; their identity has the types of the parameters and the table', () => {
        const schema = readSchemaFolder(folder());

        expect(schema.objects.map(object => [object.kind, object.name, object.identity])).toEqual([
            ['view', 'v_totals', 'v_totals'],
            ['function', 'f', 'f(integer, text)'],
            ['procedure', 'p', 'p(bigint[])'],
            ['function', 'tf', 'tf()'],
            ['trigger', 'trg', 'trg on orders'],
        ]);
    });

    test('the text of an object is taken as written, with its comments', () => {
        const [view] = readSchemaFolder(folder()).objects;

        expect(view.sql).toBe('-- The totals.\ncreate view v_totals as select sum(total) as total from orders');
    });

    // M7.8, choice 4
    test('a trigger with the comment "-- @migace phase finish" above it is of the phase finish; the line is no part of its text or of its checksum', () => {
        const trigger = 'create trigger trg before insert on t for each row execute function f();';
        const marked = readSchemaFolder(folderWith({ '10.sql': `-- Checks a new row.\n-- @migace phase finish\n${trigger}\n` })).objects[0];
        const plain = readSchemaFolder(folderWith({ '10.sql': `-- Checks a new row.\n${trigger}\n` })).objects[0];

        expect(marked.phase).toBe('finish');
        expect(plain.phase).toBeUndefined();
        expect(marked.sql).toBe('-- Checks a new row.\ncreate trigger trg before insert on t for each row execute function f()');
        expect(marked.sql).toBe(plain.sql);
        expect(marked.checksum).toBe(plain.checksum);
    });

    // M7.9-AC-17
    test('the comment "-- @migace phase finish" above a statement that is no trigger is a problem, with the file and the line where the statement starts', () => {
        const schema = readSchemaFolder(folderWith({
            '10.sql': [
                '-- @migace phase finish', 'create table t (id bigint primary key);',
                '-- The totals.', '-- @migace phase finish', 'create view v as select count(*) from t;',
                '-- @migace phase finish', 'create function f() returns trigger language plpgsql as $$ begin return new; end $$;',
                '-- @migace phase finish', 'create trigger trg before insert on t for each row execute function f();',
                '',
            ].join('\n'),
        }));

        const only = 'Only a trigger takes it: a rolling upgrade replaces the trigger in its phase finish.';
        expect(schema.problems).toEqual([
            `10.sql:1: the comment "-- @migace phase finish" stands above a statement that is no trigger. ${only}`,
            `10.sql:3: the comment "-- @migace phase finish" stands above the view v. ${only}`,
            `10.sql:6: the comment "-- @migace phase finish" stands above the function f(). ${only}`,
        ]);
        expect(schema.objects.filter(object => object.phase === 'finish').map(object => object.identity)).toEqual(['trg on t']);
    });

    test('a comment and a grant on an object belong to it; every other statement is an install statement, a materialized view as well', () => {
        const schema = readSchemaFolder(folder());

        expect(schema.objects.map(object => object.extras)).toEqual([
            ["comment on view v_totals is 'All orders'", 'grant select on v_totals to public'],
            ["comment on function f(integer, text) is 'F'", 'grant execute on function f(integer, text) to public'],
            [], [], [],
        ]);
        expect(schema.install.map(each => each.sql)).toEqual([
            'create table orders (id bigint primary key, total integer)',
            'create materialized view m_totals as select sum(total) as total from orders',
            "comment on table orders is 'Orders'",
        ]);
    });
});

// Found by the tester on 1 January 2027: the comment went to the statements of an install, which run before the view is made.
describe('A comment on a column', () => {
    const schema = () => readSchemaFolder(folderWith({ '10.sql': [
        'create table book (id bigint primary key, title text);', "comment on column book.title is 'As printed';",
        'create view v_titles as select id, title from book;', "comment on column v_titles.title is 'The title';", "comment on column public.v_titles.id is 'The key';",
    ].join('\n') }));

    test('of a view belongs to the view, with or without a schema before its name, and comes back with it', () => {
        expect(schema().objects.map(object => [object.identity, object.extras])).toEqual([
            ['v_titles', ["comment on column v_titles.title is 'The title'", "comment on column public.v_titles.id is 'The key'"]],
        ]);
    });

    test('of a table is a statement of an install', () => {
        expect(schema().install.map(each => each.sql)).toEqual(['create table book (id bigint primary key, title text)', "comment on column book.title is 'As printed'"]);
    });
});

// M4.6-AC-07
describe('The text of a statement', () => {
    const textsOf = (text: string) => {
        const schema = readSchemaFolder(folderWith({ '10.sql': text }));
        return [...schema.install, ...schema.objects].sort((a, b) => a.order - b.order).map(each => [each.line, each.sql]);
    };

    test('keeps the comment lines right above it, above the first statement of a file and where they are indented; its line is the first of them', () => {
        expect(textsOf([
            '-- The orders.', '-- One row per order.', 'create table orders (id bigint);',
            '', '  -- The orders,', '  -- per customer.', '  create view v_orders as select count(*) as orders from orders;',
        ].join('\n'))).toEqual([
            [1, '-- The orders.\n-- One row per order.\ncreate table orders (id bigint)'],
            [5, '-- The orders,\n  -- per customer.\n  create view v_orders as select count(*) as orders from orders'],
        ]);
    });

    test('does not keep a comment that an empty line separates from it, nor one at the end of the line before', () => {
        expect(textsOf(['create table orders (id bigint); -- the end of orders', '-- Not about the view.', '', 'create view v as select 1 as one;'].join('\n')))
            .toEqual([[1, 'create table orders (id bigint)'], [4, 'create view v as select 1 as one']]);
        expect(textsOf(['create table orders (id bigint); -- the end of orders', '-- The view.', 'create view v as select 1 as one;'].join('\n')))
            .toEqual([[1, 'create table orders (id bigint)'], [2, '-- The view.\ncreate view v as select 1 as one']]);
    });

    test('of two statements on one line, each has its own text, also on the last line without a line break', () => {
        expect(textsOf('create table a (id bigint); create view v as select 1 as one;\n')).toEqual([[1, 'create table a (id bigint)'], [1, 'create view v as select 1 as one']]);
        expect(textsOf('-- About a.\ncreate table a (id bigint); create view v as select 1 as one')).toEqual([
            [1, '-- About a.\ncreate table a (id bigint)'], [2, 'create view v as select 1 as one'],
        ]);
    });
});

describe('Comments and grants of every kind of object', () => {
    test('belong to their procedure, routine or trigger; a grant on two objects at once is an install statement', () => {
        const schema = readSchemaFolder(folderWith({
            '10.sql': [
                'create table orders (id bigint primary key);',
                'create view v as select id from orders;',
                'create procedure p(n bigint[]) language sql as $$ select 1 $$;',
                'create function f(a integer) returns integer language sql as $$ select a $$;',
                'create function tf() returns trigger language plpgsql as $$ begin return new; end $$;',
                'create trigger trg after insert on orders for each row execute function tf();',
                "comment on procedure p(bigint[]) is 'P';",
                'grant execute on procedure p(bigint[]) to public;',
                'grant execute on routine f(integer) to public;',
                "comment on trigger trg on orders is 'T';",
                'grant select on orders, v to public;',
                'create view last as select 1 as one',
            ].join('\n'),
        }));

        expect(schema.objects.map(object => [object.identity, object.extras])).toEqual([
            ['v', []],
            ['p(bigint[])', ["comment on procedure p(bigint[]) is 'P'", 'grant execute on procedure p(bigint[]) to public']],
            ['f(integer)', ['grant execute on routine f(integer) to public']],
            ['tf()', []],
            ['trg on orders', ["comment on trigger trg on orders is 'T'"]],
            ['last', []],
        ]);
        expect(schema.install.map(each => each.sql)).toEqual(['create table orders (id bigint primary key)', 'grant select on orders, v to public']);
    });

    test('a grant on a routine and a comment on a function without its parameters belong to their object', () => {
        const schema = readSchemaFolder(folderWith({
            '10.sql': [
                'create procedure p() language sql as $$ select 1 $$;',
                'create function f() returns integer language sql as $$ select 1 $$;',
                'grant execute on routine p() to public;',
                "comment on function f is 'F';",
            ].join('\n'),
        }));

        expect(schema.objects.map(object => [object.identity, object.extras])).toEqual([['p()', ['grant execute on routine p() to public']], ['f()', ["comment on function f is 'F'"]]]);
    });

    test.each([
        ['a grant on two views at once', 'grant select on v, w to public'],
        ['a grant on all tables of the schema', 'grant select on all tables in schema public to public'],
        ['a grant on a sequence', 'grant usage on sequence s to public'],
        ['a comment on a table', "comment on table t is 'T'"],
    ])('%s is an install statement', (_what, statement) => {
        const schema = readSchemaFolder(folderWith({
            '10.sql': ['create table t (id bigint);', 'create sequence s;', 'create view v as select 1 as one;', 'create view w as select 2 as two;', `${statement};`].join('\n'),
        }));

        expect(schema.objects.flatMap(object => object.extras)).toEqual([]);
        expect(schema.install.map(each => each.sql).at(-1)).toBe(statement);
    });

    test('a function that returns a table is known by the types of its parameters only', () => {
        const schema = readSchemaFolder(folderWith({ '10.sql': 'create function f(x integer) returns table (a integer, b text) language sql as $$ select x, \'b\' $$;' }));

        expect(schema.objects.map(object => object.identity)).toEqual(['f(integer)']);
    });
});

// M4.6-AC-06
describe('Errors in the files of schema/', () => {
    test('a file that the parser refuses, with file and line', () => {
        const schema = readSchemaFolder(folderWith({ '10.sql': 'create table t (id bigint);\n\ncreate view as select 1;\n' }));

        expect(schema.problems).toEqual(['10.sql:3: PostgreSQL cannot read this file: syntax error at or near "as"']);
    });

    test('the same object twice', () => {
        const schema = readSchemaFolder(folderWith({
            '10.sql': 'create view v as select 1;\n',
            '20.sql': '\ncreate view v as select 2;\ncreate function f(a integer) returns integer language sql as $$ select a $$;\ncreate function f(b int4) returns integer language sql as $$ select b $$;\n',
        }));

        expect(schema.problems).toEqual([
            '20.sql:2: the view v is defined a second time; the first is at 10.sql:1.',
            '20.sql:4: the function f(integer) is defined a second time; the first is at 20.sql:3.',
        ]);
    });

    test('a procedure with the identity of a function: PostgreSQL keeps both in one list', () => {
        const schema = readSchemaFolder(folderWith({
            '10.sql': 'create function f() returns integer language sql as $$ select 1 $$;\ncreate procedure f() language sql as $$ select 1 $$;\n',
        }));

        expect(schema.problems).toEqual(['10.sql:2: the procedure f() is defined a second time; the first is at 10.sql:1.']);
    });

    test('a name with a schema in front', () => {
        const schema = readSchemaFolder(folderWith({
            '10.sql': 'create view shop.v as select 1;\ncreate function shop.f() returns integer language sql as $$ select 1 $$;\ncreate trigger t after insert on shop.orders for each row execute function g();\n',
        }));

        expect(schema.problems).toEqual([
            '10.sql:1: the view shop.v names a schema. A run puts its objects into the schema of the migration; write the name without it.',
            '10.sql:2: the function shop.f names a schema. A run puts its objects into the schema of the migration; write the name without it.',
            '10.sql:3: the trigger t names a schema. A run puts its objects into the schema of the migration; write the name without it.',
        ]);
    });
});

// M4.6-AC-07
describe('The checksum of an object', () => {
    const VIEW = "create view v_totals as select o.customer_id, sum(o.total) as total from orders o where o.note <> 'a_b' group by o.customer_id";
    const FUNCTION = 'create function f(a integer) returns integer language plpgsql as $$\nbegin\n  return a + 1;\nend $$';

    test('names the version of its rule', () => {
        expect(objectChecksum(VIEW)).toMatch(/^v1:[0-9a-f]{64}$/);
    });

    test('does not change with white space and comments, also inside the code of a function', () => {
        const gaps = fc.constantFrom(' ', '  ', '\n', '\n  ', ' -- note\n', ' /* note */ ');
        const spaced = (text: string) => fc.array(gaps, { minLength: 200, maxLength: 200 })
            .map(choices => text.split(' ').map((piece, index) => piece + (index < text.split(' ').length - 1 ? choices[index] : '')).join(''));

        fc.assert(fc.property(spaced(VIEW), spaced(FUNCTION), (view, code) => {
            expect(objectChecksum(view)).toBe(objectChecksum(VIEW));
            expect(objectChecksum(code)).toBe(objectChecksum(FUNCTION));
        }), { seed: 20261129, numRuns: 200 });
    });

    test('does not change with the case of keywords and of names without quotes', () => {
        const lower = 'create view v_totals as select sum(total) as total from orders';

        expect(objectChecksum(lower.toUpperCase())).toBe(objectChecksum(lower));
        expect(objectChecksum('create view V_Totals as select sum(Total) as Total from Orders')).toBe(objectChecksum(lower));
        expect(objectChecksum('CREATE VIEW v_totals AS SELECT SUM(total) AS total FROM orders')).toBe(objectChecksum(lower));
    });

    test('does not change with white space in code between dollar quotes with a name', () => {
        const code = 'create function f() returns integer language plpgsql as $body$ begin return 1; end $body$';

        expect(objectChecksum(code.replace('begin return', 'begin\n    return'))).toBe(objectChecksum(code));
    });

    test('of code that the scanner cannot read counts its text, with white space folded', () => {
        const code = "create function f() returns text language plpgsql as $$ begin return 'x; end $$";

        expect(objectChecksum(code.replace('begin return', 'begin\n    return'))).toBe(objectChecksum(code));
        expect(objectChecksum(code.replace('$$ begin', () => '$$begin').replace('end $$', () => 'end$$'))).toBe(objectChecksum(code));
        expect(objectChecksum(code.replace("'x;", "'y;"))).not.toBe(objectChecksum(code));
        expect(objectChecksum(code.replace('begin return', 'beginreturn'))).not.toBe(objectChecksum(code));
    });

    test.each([
        ['a name', VIEW, VIEW.replace('sum(o.total)', 'sum(o.amount)')],
        ['a number', FUNCTION, FUNCTION.replace('a + 1', 'a + 2')],
        ['a text', VIEW, VIEW.replace("'a_b'", "'a b'")],
        ['an operator', VIEW, VIEW.replace('<>', '=')],
        ['a word of the code', FUNCTION, FUNCTION.replace('return a + 1', 'return a - 1')],
        ['a name in quotes', VIEW, VIEW.replace('as total', 'as "Total"')],
    ])('changes with %s', (_what, original, changed) => {
        expect(objectChecksum(changed)).not.toBe(objectChecksum(original));
    });
});

// M4.6-AC-08
describe('Extensions', () => {
    test('are listed and not installed', () => {
        const schema = readSchemaFolder(folderWith({ '10.sql': 'create extension if not exists pg_trgm;\ncreate extension "uuid-ossp";\ncreate table t (id bigint);\n' }));

        expect(schema.extensions).toEqual(['pg_trgm', 'uuid-ossp']);
        expect(schema.install.map(each => each.sql)).toEqual(['create table t (id bigint)']);
    });
});

// M5.2-AC-06, M5.2-AC-09
describe('The statements of a file of SQL', () => {
    test('are split by PostgreSQL\'s parser, each with its line and its text as written', () => {
        expect(statementsOf('-- the customers\ncreate table c (id bigint);\n\ninsert into c values (1);\r\ninsert into c values (2)')).toEqual([
            { line: 1, sql: '-- the customers\ncreate table c (id bigint)' },
            { line: 4, sql: 'insert into c values (1)' },
            { line: 5, sql: 'insert into c values (2)' },
        ]);
    });

    test('of a text that PostgreSQL cannot read is an error with the line', () => {
        expect(() => statementsOf('create table c (id bigint);\ncreate tabel d (id bigint);\n')).toThrow(/^2: syntax error at or near "tabel"$/);
    });

    test('are cut at the right places after characters outside ASCII, which PostgreSQL counts in bytes', () => {
        expect(statementsOf("insert into book values ('Pedro Páramo', 'Juan Rulfo');\ninsert into book values ('Ελληνικά', '日本語');\ninsert into book values ('x', 'y')")).toEqual([
            { line: 1, sql: "insert into book values ('Pedro Páramo', 'Juan Rulfo')" },
            { line: 2, sql: "insert into book values ('Ελληνικά', '日本語')" },
            { line: 3, sql: "insert into book values ('x', 'y')" },
        ]);
    });

    test('of an empty text are none', () => {
        expect(statementsOf('')).toEqual([]);
        expect(statementsOf('-- nothing\n')).toEqual([]);
    });
});
