import { PGlite } from '@electric-sql/pglite';
import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { BUILT_IN_FUNCTIONS, WRITTEN_FROM } from '../../generators/postgresql/built-in-functions.js';
import { builtInFunctions, callsIn, DEFAULT_POSTGRESQL_VERSION } from '../../generators/postgresql/calls.js';
import { compilePlan, PlanError } from '../../generators/postgresql/plan.js';
import { loadProject } from '../../src/project.js';
import { folderWith, projectWith } from './project-folder.js';

beforeAll(() => loadModule());

const SCHEMA = {
    '101-tables.sql': 'create table orders (id bigint primary key, customer_id bigint, total_cents integer, note text);\n' +
        'create table audit (id bigint primary key, note text);\n',
    '120-functions.sql': [
        'create function order_count(c bigint) returns bigint language sql as $$ select count(*) from orders where customer_id = c $$;',
        'create procedure close_orders() language sql as $$ delete from orders $$;',
        'create function audit_order() returns trigger language plpgsql as $$ begin insert into audit values (new.id, \'x\'); return new; end $$;',
        'create trigger tr_orders_audit after insert on orders for each row execute function audit_order();',
    ].join('\n'),
};

const native = (sql: string, ...more: string[]) => ['parts:', '  - p:', ...more, '      native:', '        postgresql: |', ...sql.split('\n').map(line => `          ${line}`)];

async function problemsOf(lines: string[], postgresqlVersion?: number): Promise<string[]> {
    try {
        await compilePlan(await loadProject(projectWith({ '20260302-0900-a': lines })), { schemaFolder: folderWith(SCHEMA), postgresqlVersion });
        return [];
    } catch (error) {
        return error instanceof PlanError ? error.problems : [String(error)];
    }
}

const PLACE = '20260302-0900-a.migql.yaml, part "p"';
const ALLOWED = (version: number) => `A part may call only the functions that come with PostgreSQL ${version}.`;

describe('The functions that come with PostgreSQL', () => {
    // M4.8-AC-11, M6.5-AC-01
    test('are a committed list of names for each version from 15 to 18, each written from a server of that version', () => {
        expect(Object.keys(BUILT_IN_FUNCTIONS)).toEqual(['15', '16', '17', '18']);
        expect(Object.keys(WRITTEN_FROM)).toEqual(['15', '16', '17', '18']);
        for (const version of [15, 16, 17, 18]) {
            expect(BUILT_IN_FUNCTIONS[version]).toContain('upper');
            expect(WRITTEN_FROM[version]).toMatch(new RegExp(`^${version}\\.\\d+$`));
        }
    });

    // M6.5-AC-06
    test('grow with the versions: any_value comes with 16, to_bin with 17, uuidv7 with 18', () => {
        const since = (name: string) => [15, 16, 17, 18].filter(version => BUILT_IN_FUNCTIONS[version].includes(name));

        expect(since('any_value')).toEqual([16, 17, 18]);
        expect(since('to_bin')).toEqual([17, 18]);
        expect(since('uuidv7')).toEqual([18]);
    });

    // M4.8-AC-11, M6.5-AC-07
    test('of PostgreSQL 18 are those of PGlite, in which MIG-Ace proves, and 18 is the version when a project names none', async () => {
        const pglite = new PGlite();
        const { rows } = await pglite.query<{ proname: string }>("select distinct proname from pg_proc where pronamespace = 'pg_catalog'::regnamespace");
        const { rows: [{ version }] } = await pglite.query<{ version: number }>("select current_setting('server_version_num')::integer / 10000 as version");
        await pglite.close();

        expect(version).toBe(DEFAULT_POSTGRESQL_VERSION);
        expect(rows.map(row => row.proname).sort()).toEqual([...BUILT_IN_FUNCTIONS[18]].sort());
    });

    // M6.5-AC-02: the spec expected this name in no list, as a name of a distributor's build. It comes with the minor
    // releases of the PostgreSQL project since 15.20, 16.16, 17.12 and 18.7, so every list has it; see the journal.
    test('have the names that a minor release added, as the servers of the PostgreSQL project do', () => {
        expect([15, 16, 17, 18].filter(version => BUILT_IN_FUNCTIONS[version].includes('binary_upgrade_set_next_attribute_versions'))).toEqual([15, 16, 17, 18]);
    });

    // M6.5-AC-05
    test('of a version are those of the list of that version; a version above the highest list takes the highest, one below the lowest the lowest', () => {
        expect([14, 15, 16, 17, 18, 19, 20].map(version => builtInFunctions(version).list)).toEqual([15, 15, 16, 17, 18, 18, 18]);
        expect(builtInFunctions(16).names.has('any_value')).toBe(true);
        expect(builtInFunctions(16).names.has('to_bin')).toBe(false);
        expect(builtInFunctions(19).names.has('uuidv7')).toBe(true);
    });
});

describe('The calls in a statement', () => {
    test('are the functions and procedures it names, with their schema when it is written', () => {
        expect(callsIn('update orders set note = upper(trim(note)), total_cents = util.cents(total_cents) where id in (select max(id) from orders)').calls)
            .toEqual([
                { kind: 'function', name: 'upper' },
                { kind: 'function', name: 'btrim', schema: 'pg_catalog' },
                { kind: 'function', name: 'cents', schema: 'util' },
                { kind: 'function', name: 'max' },
            ]);
        expect(callsIn('call close_orders()').calls).toEqual([{ kind: 'procedure', name: 'close_orders' }]);
    });

    // M4.8-AC-13
    test('include those in the code of a do block: declarations, statements, assignments, conditions and loops', () => {
        const code = [
            'do $$',
            'declare v integer := a(1); r record;',
            'begin',
            '    perform b(2);',
            '    v := c(v);',
            '    if d(v) > 0 then update orders set note = e(note); end if;',
            '    for r in select f() as x loop null; end loop;',
            '    while g(v) < 3 loop v := v + 1; end loop;',
            '    return;',
            'end $$',
        ].join('\n');

        expect(callsIn(code).calls.map(call => call.name)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
        expect(callsIn(code).problems).toEqual([]);
    });

    // M4.8-AC-14
    test('include those of a string literal that execute runs; any other execute is a problem', () => {
        expect(callsIn("do $$ begin execute 'update orders set note = h(note)'; end $$").calls).toEqual([{ kind: 'function', name: 'h' }]);
        expect(callsIn("do $$ declare v text := 'x'; begin execute format('select %s', v); end $$").problems).toEqual([
            'executes a text that is built while the do block runs. No parser can check it; write the statement into the part itself.',
        ]);
        expect(callsIn("do $$ declare r record; begin for r in execute 'select 1' || 'x' loop null; end loop; end $$").problems).toHaveLength(1);
    });

    test('of a text that is no SQL are none', () => {
        expect(callsIn('this is not sql')).toEqual({ calls: [], problems: [] });
    });

    test('include those of a do block whose code contains the quote that the check puts around it', () => {
        expect(callsIn("do $q$ begin perform a('$migace$'); perform b('$migace_$'); end $q$").calls.map(call => call.name)).toEqual(['a', 'b']);
    });

    test('a do block that PostgreSQL cannot read is a problem', () => {
        expect(callsIn('do $$ begin perform a(; end $$').problems).toEqual([expect.stringMatching(/^has a do block that PostgreSQL cannot read: /)]);
    });

    // M4.8-AC-14
    test('include those of return query execute and open … for execute with a string literal; any other text is a problem', () => {
        const block = (statement: string) => `do $$ declare c refcursor; begin ${statement}; end $$`;

        expect(callsIn(block("open c for execute 'select k(1)'")).calls).toEqual([{ kind: 'function', name: 'k' }]);
        expect(callsIn(block("open c for execute 'select ' || 'k(1)'")).problems).toHaveLength(1);
        expect(callsIn(block("execute 'select k($1)' using l(2)")).calls.map(call => call.name)).toEqual(['k', 'l']);
    });

    test('a do block in another language than PL/pgSQL is a problem', () => {
        expect(callsIn("do language plperl $$ 1; $$").problems).toEqual(['has a do block in the language plperl, which the build cannot check. Write it in plpgsql.']);
    });
});

describe('A native part', () => {
    // M4.8-AC-10
    test('that calls a function of schema/ is an error that names the function and says what is allowed', async () => {
        expect(await problemsOf(native('select order_count(1)'))).toEqual([`${PLACE}: calls the function order_count of schema/. ${ALLOWED(18)}`]);
    });

    // M4.8-AC-10
    test('that calls a function with another schema in front is an error', async () => {
        expect(await problemsOf(native('update orders set note = util.normalize(note)'))).toEqual([
            `${PLACE}: calls the function util.normalize of the schema util. ${ALLOWED(18)}`,
        ]);
    });

    // M4.8-AC-10, M4.8-AC-11
    test('that calls a function that does not come with the lowest version of the project is an error', async () => {
        expect(await problemsOf(native('update orders set note = uuidv7()::text'), 15)).toEqual([
            `${PLACE}: calls the function uuidv7, which PostgreSQL 15 does not have. ${ALLOWED(15)}`,
        ]);
        expect(await problemsOf(native('update orders set note = uuidv7()::text'), 18)).toEqual([]);
    });

    // M6.5-AC-05, M6.5-AC-06
    test('is checked against the list of the version of the project, and the message names that version', async () => {
        const calls = native("update orders set note = (select any_value(note) from audit) || to_bin(total_cents) || uuidv7()::text");
        const refused = (name: string, version: number) => `${PLACE}: calls the function ${name}, which PostgreSQL ${version} does not have. ${ALLOWED(version)}`;

        expect(await problemsOf(calls, 15)).toEqual([refused('any_value', 15), refused('to_bin', 15), refused('uuidv7', 15)]);
        expect(await problemsOf(calls, 16)).toEqual([refused('to_bin', 16), refused('uuidv7', 16)]);
        expect(await problemsOf(calls, 17)).toEqual([refused('uuidv7', 17)]);
        expect(await problemsOf(calls, 18)).toEqual([]);
        // No list of 19 yet: the list of 18 stands in, and the message still names the version of the project.
        expect(await problemsOf(native('update orders set note = normalize_title(note)'), 19)).toEqual([refused('normalize_title', 19)]);
        expect(await problemsOf(native('update orders set note = normalize_title(note)'))).toEqual([
            `${PLACE}: calls the function normalize_title, which PostgreSQL 18 does not have. ${ALLOWED(18)}`,
        ]);
    });

    // M4.8-AC-11
    test('may call a function with pg_catalog in front, which is checked against the same list', async () => {
        expect(await problemsOf(native('update orders set note = pg_catalog.upper(note)'))).toEqual([]);
        expect(await problemsOf(native('update orders set note = pg_catalog.uuidv7()::text'), 15)).toEqual([
            `${PLACE}: calls the function pg_catalog.uuidv7, which PostgreSQL 15 does not have. ${ALLOWED(15)}`,
        ]);
    });

    test('may call the functions that come with PostgreSQL, also those that the SQL standard spells without brackets', async () => {
        expect(await problemsOf(native("update orders set note = coalesce(upper(trim(both ' ' from note)), substring(note from 1 for 2), 'x') where extract(year from current_date) > 2000"))).toEqual([]);
    });

    // M4.8-AC-12
    test('that calls a procedure of schema/ is an error', async () => {
        expect(await problemsOf(native('call close_orders()'))).toEqual([`${PLACE}: calls the procedure close_orders of schema/. ${ALLOWED(18)}`]);
    });

    // M4.8-AC-13
    test('with a do block that calls a function of schema/ is an error; the finding that a do block was not checked is gone', async () => {
        const lines = native('do $$ begin perform order_count(1); end $$');

        expect(await problemsOf(lines)).toEqual([`${PLACE}: calls the function order_count of schema/. ${ALLOWED(18)}`]);
    });

    // M4.8-AC-13
    test('with a do block that calls only functions of PostgreSQL is accepted, and the build finds nothing to say about it', async () => {
        const plan = await compilePlan(await loadProject(projectWith({ '20260302-0900-a': native("do $$ begin update orders set note = upper(note); end $$") })),
            { schemaFolder: folderWith(SCHEMA) });

        expect(plan.findings).toEqual([]);
    });

    // M4.8-AC-14
    test('with execute of a text built at run time is an error', async () => {
        expect(await problemsOf(native("do $$ begin execute 'update orders set note = ' || quote_literal('x'); end $$"))).toEqual([
            `${PLACE}: executes a text that is built while the do block runs. No parser can check it; write the statement into the part itself.`,
        ]);
    });

    // M4.8-AC-15
    test('that inserts into a table with a trigger of schema/ is accepted: the trigger is not named by the part', async () => {
        expect(await problemsOf(native('insert into orders (id) values (1)'))).toEqual([]);
    });
});

// M4.8-AC-12
describe('A condition of a native part', () => {
    test('is MigQL, which knows its functions; its generated SQL passes the check', async () => {
        expect(await problemsOf(native('delete from orders', '      when: table orders exists', '      verify-after:', '        - none: orders.note is null'))).toEqual([]);
    });
});

// M4.8-AC-16
describe('A statement of MigQL', () => {
    test('keeps its rule: an unknown function is refused by MigQL, before the check of calls', async () => {
        expect(await problemsOf(['parts:', '  - p:', '      do: update orders set note = normalize_title(note)'])).toEqual([
            expect.stringMatching(/Unknown function "normalize_title"/),
        ]);
    });
});
