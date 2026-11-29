import { fileURLToPath } from 'node:url';
import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import type { PlanPart } from '@migace/core';
import { compilePlan, PlanError } from '../../generators/postgresql/plan.js';
import { readSchemaFolder } from '../../generators/postgresql/schema-folder.js';
import { limits, namesIn, objectsUsedBy, viewsGoneFor } from '../../generators/postgresql/schema-uses.js';
import { loadProject } from '../../src/project.js';
import { folderWith, projectWith } from './project-folder.js';

beforeAll(() => loadModule());

const SCHEMA = {
    '101-tables.sql': 'create table orders (id bigint primary key, customer_id bigint, total_cents integer);\n',
    '110-views.sql': 'create view v_order_totals as select customer_id, sum(total_cents) as total from orders group by customer_id;\n',
    '120-functions.sql': [
        'create function order_count(c bigint) returns bigint language sql as $$ select count(*) from orders where customer_id = c $$;',
        'create procedure close_orders() language sql as $$ delete from orders $$;',
    ].join('\n'),
};

async function problemsOf(lines: string[], schema: Record<string, string> = SCHEMA): Promise<string[]> {
    try {
        await compilePlan(await loadProject(projectWith({ '20260302-0900-a': lines })), { schemaFolder: folderWith(schema) });
        return [];
    } catch (error) {
        return error instanceof PlanError ? error.problems : [String(error)];
    }
}

async function findingsOf(lines: string[], schema: Record<string, string> = SCHEMA): Promise<string[]> {
    return (await compilePlan(await loadProject(projectWith({ '20260302-0900-a': lines })), { schemaFolder: folderWith(schema) })).findings;
}

const USES = (kind: string, name: string) => `20260302-0900-a.migql.yaml, part "p": uses the ${kind} ${name} of schema/. ` +
    'Views, functions and procedures of schema/ are installed after the snippets, so a snippet cannot use them.';

// M4.6-AC-09
describe('A snippet that uses an object of schema/', () => {
    test.each([
        ['a view under do', ['parts:', '  - p:', '      do: delete from v_order_totals'], 'view', 'v_order_totals'],
        ['a view in a subquery', ['parts:', '  - p:', '      do: delete from orders where customer_id in (select customer_id from v_order_totals)'], 'view', 'v_order_totals'],
        ['a view as the table of insert', ['parts:', '  - p:', '      insert:', '        into: v_order_totals', '        values:', '          customer_id: 1'], 'view', 'v_order_totals'],
        ['a view in a condition', ['parts:', '  - p:', '      when: exists (select 1 from v_order_totals)', '      do: delete from orders'], 'view', 'v_order_totals'],
        ['a view in a check', ['parts:', '  - p:', '      verify-after:', '        - all: v_order_totals.total > 0', '      do: delete from orders'], 'view', 'v_order_totals'],
        ['a view as the table of an action', ['parts:', '  - p:', '      column-set-not-null: { table: v_order_totals, column: total }'], 'view', 'v_order_totals'],
    ])('%s is an error', async (_what, lines, kind, name) => {
        expect(await problemsOf(lines)).toEqual([USES(kind, name)]);
    });

    test('a table and a function of PostgreSQL are no error', async () => {
        expect(await problemsOf(['parts:', '  - p:', '      do: update orders set total_cents = coalesce(total_cents, 0)'])).toEqual([]);
    });

    test('a function of schema/ in a statement of MigQL is refused already: MigQL knows its functions', async () => {
        expect(await problemsOf(['parts:', '  - p:', '      do: update orders set total_cents = order_count(customer_id)'])).toEqual([
            expect.stringMatching(/^20260302-0900-a\.migql\.yaml:5:\d+: Unknown function "order_count"\. .* Anything else belongs in a native part\.$/),
        ]);
    });
});

// M4.6-AC-10
describe('A native part that uses an object of schema/', () => {
    test.each([
        ['a view', 'select * from v_order_totals', 'view', 'v_order_totals'],
        ['a function', 'select order_count(1)', 'function', 'order_count'],
        ['a procedure in a call', 'call close_orders()', 'procedure', 'close_orders'],
    ])('%s is an error', async (_what, sql, kind, name) => {
        expect(await problemsOf(['parts:', '  - p:', '      native:', `        postgresql: ${sql}`])).toEqual([USES(kind, name)]);
    });
});

// M4.6-AC-11
describe('Code inside a text', () => {
    test('a do block of a native part cannot be checked, and the build says so', async () => {
        expect(await findingsOf(['parts:', '  - p:', '      native:', '        postgresql: do $$ begin perform order_count(1); end $$'])).toEqual([
            '20260302-0900-a.migql.yaml, part "p": the code inside a do block was not checked. It must not use views, functions or procedures of schema/.',
        ]);
    });
});

// M4.6-AC-12
describe('An index, a default or a constraint in schema/ that uses a function of schema/', () => {
    test('is reported once as a limit of this version, with the object and the function', async () => {
        const schema = {
            ...SCHEMA,
            '102-indexes.sql': 'create index ix_orders_count on orders (order_count(customer_id));\ncreate index ix_orders_count_2 on orders (order_count(customer_id));\n',
            '103-defaults.sql': 'alter table orders alter column total_cents set default order_count(0);\n',
        };

        expect(await findingsOf(['parts:', '  - p:', '      do: delete from orders'], schema)).toEqual([
            'schema/102-indexes.sql:1: the index ix_orders_count uses the function order_count of schema/. This version cannot create it: the install runs it before the functions, and a snippet cannot use them (question 68).',
            'schema/102-indexes.sql:2: the index ix_orders_count_2 uses the function order_count of schema/. This version cannot create it: the install runs it before the functions, and a snippet cannot use them (question 68).',
            'schema/103-defaults.sql:1: the table orders uses the function order_count of schema/. This version cannot create it: the install runs it before the functions, and a snippet cannot use them (question 68).',
        ]);
    });
});

// M4.6-AC-13
describe('The bookshop', () => {
    test('its snippets use no object of its schema/; the widening of the order total makes two views go for a time', async () => {
        const plan = await compilePlan(await loadProject(fileURLToPath(new URL('../../../examples/bookshop/migrations', import.meta.url))),
            { schemaFolder: fileURLToPath(new URL('../../../examples/bookshop/schema', import.meta.url)) });

        expect(plan.findings).toEqual([
            '20260615-0900-order-total-bigint.migql.yaml, part "widen-total": the views v_order_totals, v_top_customers go for a time: ' +
                'a run drops them before this part and creates them again at its end. An application that reads them meanwhile gets an error.',
        ]);
    });
});

// M4.6-AC-41
describe('A part that makes views go for a time', () => {
    test('is reported with the names of the views, those built on them included', async () => {
        const schema = {
            ...SCHEMA,
            '110-views.sql': [
                'create view v_order_totals as select customer_id, sum(total_cents) as total from orders group by customer_id;',
                'create view v_top as select customer_id from v_order_totals where total > 100;',
                'create view v_ids as select id from orders;',
            ].join('\n'),
        };

        expect(await findingsOf(['parts:', '  - p:', '      do: alter table orders alter column total_cents type bigint'], schema)).toEqual([
            '20260302-0900-a.migql.yaml, part "p": the views v_order_totals, v_top go for a time: a run drops them before this part and creates them again at its end. ' +
                'An application that reads them meanwhile gets an error.',
        ]);
    });

    test('a part that changes no column that a view uses is not reported', async () => {
        expect(await findingsOf(['parts:', '  - p:', '      do: alter table orders alter column id type numeric(20)'])).toEqual([]);
    });
});

const objectsOf = (sql: string) => readSchemaFolder(folderWith({ '10.sql': sql }));
const partWith = (sql: string): PlanPart => ({ name: 'p', checksum: 'v1:x', verifyBefore: [], verifyAfter: [], steps: [{ sql, outsideTransaction: false }] });

describe('The names in a statement', () => {
    test('are its relations and functions without a schema in front, and the last name of every column, a star as well', () => {
        const names = namesIn('select o.total, *, count(x.id) from orders o join sales.region r on true where lower(o.note) = pg_catalog.upper(r.name)');

        expect([names.relations, [...names.functions].sort(), [...names.columns].sort(), names.textCode])
            .toEqual([['orders'], ['count', 'lower'], ['*', 'id', 'name', 'note', 'total'], false]);
    });

    test('of a statement that PostgreSQL cannot read are none', () => {
        expect(namesIn('this is not sql')).toEqual({ relations: [], functions: [], columns: [], textCode: false });
    });

    test('of a do block say that it has code in a text', () => {
        expect(namesIn('do $$ begin delete from orders; end $$').textCode).toBe(true);
    });
});

describe('The objects that a part uses', () => {
    test('a table is no view, also where a function has its name; a call is no view, also where a view has its name', () => {
        const { objects } = objectsOf([
            'create table orders (id bigint, note text);',
            'create function orders() returns bigint language sql as $$ select 1::bigint $$;',
            'create view lower as select 1 as one;',
        ].join('\n'));

        expect(objectsUsedBy(partWith('update orders set note = lower(note)'), objects)).toEqual({ uses: [], textCode: false });
    });
});

describe('The views that go for a time', () => {
    test('include a view that takes every column of the table, and never a function', () => {
        const { objects } = objectsOf([
            'create table orders (id bigint, total_cents integer);',
            'create view v_all as select * from orders;',
            'create function f() returns bigint language sql begin atomic select sum(total_cents) from orders; end;',
        ].join('\n'));

        expect(viewsGoneFor(['orders.total_cents'], objects)).toEqual(['v_all']);
    });
});

describe('The limits of this version', () => {
    test('count functions of schema/ only: not one of PostgreSQL, not a view with the name of a function', () => {
        expect(limits(objectsOf('create table book (title text);\ncreate view lower as select 1 as one;\ncreate index ix_book_title_lower on book (lower(title));'))).toEqual([]);
    });

    test('name the table of a default', () => {
        expect(limits(objectsOf('create function zero() returns integer language sql as $$ select 0 $$;\ncreate table t (n integer default zero());'))).toEqual([
            'schema/10.sql:2: the table t uses the function zero of schema/. This version cannot create it: the install runs it before the functions, and a snippet cannot use them (question 68).',
        ]);
    });
});

