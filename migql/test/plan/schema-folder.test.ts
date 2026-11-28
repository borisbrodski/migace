import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { objectChecksum, readSchemaFolder } from '../../generators/postgresql/schema-folder.js';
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

    test('of the bookshop are read without a problem', () => {
        const schema = readSchemaFolder(BOOKSHOP_SCHEMA);

        expect(schema.problems).toEqual([]);
        expect(schema.objects.map(object => `${object.kind} ${object.identity}`)).toEqual([
            'view v_order_totals', 'view v_top_customers', 'function refresh_order_total()', 'trigger trg_order_item_total on order_item',
            'procedure cancel_open_orders(interval)',
        ]);
        expect(schema.extensions).toEqual(['pg_trgm']);
    });
});

// M4.6-AC-04, M4.6-AC-05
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
