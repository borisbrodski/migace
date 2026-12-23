import { fileURLToPath } from 'node:url';
import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import type { PlanPart } from '@openbrod/migace-core';
import { type CompileOptions, compilePlan, PlanError } from '../../generators/postgresql/plan.js';
import { readSchemaFolder } from '../../generators/postgresql/schema-folder.js';
import { limits, namesIn, objectsUsedBy, routinesGoneFor, viewsGoneFor } from '../../generators/postgresql/schema-uses.js';
import { loadProject } from '../../src/project.js';
import { ReleaseSet } from '../../src/releases/guard.js';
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

async function problemsOf(lines: string[], schema: Record<string, string> = SCHEMA, options: CompileOptions = {}): Promise<string[]> {
    try {
        await compilePlan(await loadProject(projectWith({ '20260302-0900-a': lines })), { schemaFolder: folderWith(schema), ...options });
        return [];
    } catch (error) {
        return error instanceof PlanError ? error.problems : [String(error)];
    }
}

async function findingsOf(lines: string[], schema: Record<string, string> = SCHEMA): Promise<string[]> {
    return (await compilePlan(await loadProject(projectWith({ '20260302-0900-a': lines })), { schemaFolder: folderWith(schema) })).findings;
}

const USES = (kind: string, name: string) => `20260302-0900-a.migql.yaml, part "p": uses the ${kind} ${name} of schema/. ` +
    'Views of schema/ are installed after the snippets, so a snippet cannot use them.';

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
describe('A native part that uses a view of schema/', () => {
    test('is an error; a function or a procedure of schema/ is refused by the check of calls (M4.8-AC-10)', async () => {
        expect(await problemsOf(['parts:', '  - p:', '      native:', '        postgresql: select * from v_order_totals'])).toEqual([USES('view', 'v_order_totals')]);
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

// M7.15-AC-01
describe('A part that makes functions and procedures go for a time', () => {
    const schema = {
        ...SCHEMA,
        '120-functions.sql': [
            'create function order_count(c bigint) returns bigint language sql as $$ select count(*) from orders where customer_id = c $$;',
            'create function total_of(c bigint) returns bigint begin atomic select sum(total_cents) from orders where customer_id = c; end;',
            'create procedure free_orders() begin atomic update orders set total_cents = 0; end;',
        ].join('\n'),
    };

    test('is reported with their names, next to the views: those with a body that PostgreSQL knows, never one whose body is a text', async () => {
        expect(await findingsOf(['parts:', '  - p:', '      do: alter table orders alter column total_cents type bigint'], schema)).toEqual([
            '20260302-0900-a.migql.yaml, part "p": the views v_order_totals go for a time: a run drops them before this part and creates them again at its end. ' +
                'An application that reads them meanwhile gets an error.',
            '20260302-0900-a.migql.yaml, part "p": the functions and procedures total_of(bigint), free_orders() go for a time: a run drops them before this part and creates them again at its end. ' +
                'An application that calls them meanwhile gets an error.',
        ]);
    });

    test('a part that changes a column that only a body as a text names is not reported', async () => {
        expect(await findingsOf(['parts:', '  - p:', '      do: alter table orders alter column id type numeric(20)'], schema)).toEqual([]);
    });

    // M7.15-AC-03
    test('is an error in a project with rolling upgrades, for the views and for the functions and procedures: the application runs meanwhile', async () => {
        const widen = ['parts:', '  - p:', '      do: alter table orders alter column total_cents type bigint'];
        const WHY = 'In a rolling upgrade the application runs during the run and would miss them. Change the column in a way that leaves them, such as a new column next to the old one, '
            + 'or take them out of schema/ a release earlier.';

        expect(await problemsOf(widen, schema, { ha: true })).toEqual([
            `20260302-0900-a.migql.yaml, part "p": the views v_order_totals go for a time: a run drops them before this part and creates them again at its end. ${WHY}`,
            `20260302-0900-a.migql.yaml, part "p": the functions and procedures total_of(bigint), free_orders() go for a time: a run drops them before this part and creates them again at its end. ${WHY}`,
        ]);
        expect(await problemsOf([...widen, '      phase: finish'], schema, { ha: true })).toHaveLength(2);
        expect(await problemsOf(widen, schema)).toEqual([]);
    });

    // M7.13-AC-04, finding 12 of the trial: "move the HA baseline behind it" did not say where to
    test('names, for a snippet that is released, the release to move the HA baseline to; a snippet that no release has gets no such way out', async () => {
        const widen = ['parts:', '  - p:', '      do: alter table orders alter column total_cents type bigint'];
        const record = { name: '20260302-0900-a', parts: new Map([['p', 'v1:9f3e21ab77c0']]) };
        const releases = new ReleaseSet([
            { release: '1.1.0', date: '2026-03-20', basedOn: [], snippets: new Map(), changed: new Map() },
            { release: '1.2.0', date: '2026-03-20', basedOn: ['1.1.0'], snippets: new Map([['UID1', record]]), changed: new Map() },
            { release: '1.3.0', date: '2026-03-20', basedOn: ['1.2.0'], snippets: new Map(), changed: new Map() },
        ]);

        const [first] = await problemsOf(widen, schema, { ha: true, releases });

        expect(first).toMatch(/or take them out of schema\/ a release earlier\. If no instance of a release before 1\.2\.0 runs any more, move the HA baseline there: mig ha-baseline 1\.2\.0\.$/);
        expect((await problemsOf(widen, schema, { ha: true, releases: new ReleaseSet([]) }))[0]).toMatch(/a release earlier\.$/);
    });

    // M7.15-AC-03: found with the bookshop, whose widening of the order total is older than any rolling upgrade
    test('stays a warning for a snippet that the HA baseline has: every database of a rolling upgrade has run it, with the application stopped or not there yet', async () => {
        const widen = ['parts:', '  - p:', '      do: alter table orders alter column total_cents type bigint'];
        const compiled = (ranBeforeRolling: string[]) => loadProject(projectWith({ '20260302-0900-a': widen })).then(project => compilePlan(project, { schemaFolder: folderWith(schema), ha: true, ranBeforeRolling: new Set(ranBeforeRolling) }));

        expect((await compiled(['UID1'])).findings).toEqual([
            expect.stringMatching(/^20260302-0900-a\.migql\.yaml, part "p": the views v_order_totals go for a time: .* An application that reads them meanwhile gets an error\.$/),
            expect.stringMatching(/^20260302-0900-a\.migql\.yaml, part "p": the functions and procedures .* An application that calls them meanwhile gets an error\.$/),
        ]);
        await expect(compiled(['UID2'])).rejects.toThrow(PlanError);
    });
});

const objectsOf = (sql: string) => readSchemaFolder(folderWith({ '10.sql': sql }));
const partWith = (sql: string): PlanPart => ({ name: 'p', checksum: 'v1:x', verifyBefore: [], verifyAfter: [], steps: [{ sql, outsideTransaction: false }] });

describe('The names in a statement', () => {
    test('are its relations and functions without a schema in front, and the last name of every column, a star as well', () => {
        const names = namesIn('select o.total, *, count(x.id) from orders o join sales.region r on true where lower(o.note) = pg_catalog.upper(r.name)');

        expect([names.relations, [...names.functions].sort(), [...names.columns].sort()])
            .toEqual([['orders'], ['count', 'lower'], ['*', 'id', 'name', 'note', 'total']]);
    });

    test('of a statement that PostgreSQL cannot read are none', () => {
        expect(namesIn('this is not sql')).toEqual({ relations: [], functions: [], columns: [] });
    });
});

describe('The objects that a part uses', () => {
    test('a table is no view, also where a function has its name; a call is no view, also where a view has its name', () => {
        const { objects } = objectsOf([
            'create table orders (id bigint, note text);',
            'create function orders() returns bigint language sql as $$ select 1::bigint $$;',
            'create view lower as select 1 as one;',
        ].join('\n'));

        expect(objectsUsedBy(partWith('update orders set note = lower(note)'), objects)).toEqual([]);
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

describe('The functions and procedures that go for a time', () => {
    const SQL = [
        'create table orders (id bigint, total_cents integer, note text, handled boolean);',
        'create table audit (id bigint, total_cents integer);',
        'create function f_text() returns bigint language sql as $$ select sum(total_cents) from orders $$;',
        'create function f_sum() returns bigint begin atomic select sum(total_cents) from orders; end;',
        'create function f_return() returns bigint return (select max(o.total_cents) from orders o);',
        'create function f_other() returns bigint return (select max(total_cents) from audit);',
        'create procedure p_update() begin atomic update orders set note = null; end;',
        "create procedure p_insert() begin atomic insert into orders (id, handled) values (1, true); end;",
        'create procedure p_all() begin atomic insert into audit select id, 0 from (select * from orders) o; end;',
        'create procedure p_row() begin atomic insert into orders values (1, 2, null, true); end;',
        'create view v_sum as select f_sum() as total;',
        'create function f_on_view() returns bigint return (select total from v_sum);',
        'create function f_on_function(p bigint) returns bigint return f_on_view() + p;',
        'create view v_on_function as select f_on_function(1) as total;',
    ].join('\n');

    test('are those whose body names the table and the column, or all its columns, and those built on them through views and calls', () => {
        const { objects } = objectsOf(SQL);

        expect(routinesGoneFor(['orders.total_cents'], objects)).toEqual(['function f_sum()', 'function f_return()', 'procedure p_all()', 'procedure p_row()', 'function f_on_view()', 'function f_on_function(bigint)']);
        expect(viewsGoneFor(['orders.total_cents'], objects)).toEqual(['v_sum', 'v_on_function']);
    });

    test('include one that writes the column: in the list of an update, in the columns of an insert, and in an insert that names no column and so writes all', () => {
        const { objects } = objectsOf(SQL);

        expect(routinesGoneFor(['orders.note'], objects)).toEqual(['procedure p_update()', 'procedure p_all()', 'procedure p_row()']);
        expect(routinesGoneFor(['orders.handled'], objects)).toEqual(['procedure p_insert()', 'procedure p_all()', 'procedure p_row()']);
        expect(routinesGoneFor(['audit.id'], objects)).toEqual(['procedure p_all()']);
    });

    test('are none for a column of a table that no body names, whatever the name of the column', () => {
        expect(routinesGoneFor(['book.total_cents'], objectsOf(`create table book (id bigint, total_cents integer);\n${SQL}`).objects)).toEqual([]);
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

