import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { isRefused } from '../../generators/postgresql/native-statements.js';
import { compilePlan, partProblemsOf, PlanError } from '../../generators/postgresql/plan.js';
import { readSchemaFolder } from '../../generators/postgresql/schema-folder.js';
import { partsOf } from '../../src/model/snippet.js';
import { loadProject } from '../../src/project.js';
import { folderWith, projectWith } from './project-folder.js';

beforeAll(() => loadModule());

const SCHEMA = {
    '101-tables.sql': 'create table orders (id bigint primary key, customer_id bigint, total_cents integer, note text);\n' +
        'create table audit (id bigint primary key, note text);\n',
    '110-views.sql': 'create view v_order_totals as select customer_id, sum(total_cents) as total from orders group by customer_id;\n',
    '120-functions.sql': [
        'create function audit_order() returns trigger language plpgsql as $$ begin insert into audit values (new.id, \'x\'); return new; end $$;',
        'create trigger tr_orders_audit after insert on orders for each row execute function audit_order();',
    ].join('\n'),
};

const native = (sql: string) => ['parts:', '  - p:', '      native:', '        postgresql: |', ...sql.split('\n').map(line => `          ${line}`)];

async function problemsOf(snippets: Record<string, string[]>): Promise<string[]> {
    try {
        await compilePlan(await loadProject(projectWith(snippets)), { schemaFolder: folderWith(SCHEMA) });
        return [];
    } catch (error) {
        return error instanceof PlanError ? error.problems : [String(error)];
    }
}

const problemsOfPart = (sql: string) => problemsOf({ '20260302-0900-a': native(sql) });

const PLACE = '20260302-0900-a.migql.yaml, part "p"';
const BELONGS = 'Views, functions, procedures and triggers belong in schema/: a run brings them up to date after the snippets.';
const CASCADE = 'which drops the views and triggers that depend on it without naming them. Leave cascade out: a run drops the views of schema/ that block a change and creates them again.';

// M5.5-AC-01
describe('A native part that changes a view, a function, a procedure or a trigger', () => {
    test('is an error that names the kind and the name and says where such objects belong, also for an object that schema/ does not have', async () => {
        expect(await problemsOfPart('create view v_new as select id from orders')).toEqual([`${PLACE}: creates the view v_new. ${BELONGS}`]);
    });

    test('is one error for an object of schema/, without the finding that the part uses it', async () => {
        expect(await problemsOfPart('create or replace view v_order_totals as select customer_id, 0 as total from orders')).toEqual([
            `${PLACE}: replaces the view v_order_totals. ${BELONGS}`,
        ]);
    });
});

// M5.5-AC-02
describe('The statements that change a view, a function, a procedure or a trigger', () => {
    test.each([
        ['create view v as select 1', 'creates the view v'],
        ['create or replace view v as select 1', 'replaces the view v'],
        ['alter view v_order_totals rename to v_totals', 'renames the view v_order_totals'],
        ['alter view v_order_totals rename column total to sum_total', 'changes the view v_order_totals'],
        ['alter view v_order_totals alter column total set default 0', 'changes the view v_order_totals'],
        ['alter view v_order_totals owner to app', 'changes the view v_order_totals'],
        ['alter view v_order_totals set schema archive', 'changes the view v_order_totals'],
        ['drop view v_order_totals', 'drops the view v_order_totals'],
        ["create function f() returns integer language sql as 'select 1'", 'creates the function f'],
        ["create procedure p() language sql as 'select 1'", 'creates the procedure p'],
        ["create or replace function audit_order() returns trigger language plpgsql as 'begin return new; end'", 'replaces the function audit_order'],
        ['alter function audit_order() stable', 'changes the function audit_order'],
        ['alter function audit_order() rename to audit_new', 'renames the function audit_order'],
        ['alter procedure p() owner to app', 'changes the procedure p'],
        ['alter routine audit_order() set schema archive', 'changes the routine audit_order'],
        ['alter function audit_order() depends on extension hstore', 'changes the function audit_order'],
        ['drop function audit_order()', 'drops the function audit_order'],
        ['drop procedure p()', 'drops the procedure p'],
        ['drop routine audit_order()', 'drops the routine audit_order'],
        ['create trigger tr_new after insert on orders for each row execute function audit_order()', 'creates the trigger tr_new'],
        ['create or replace trigger tr_orders_audit after insert on orders for each row execute function audit_order()', 'replaces the trigger tr_orders_audit'],
        ['alter trigger tr_orders_audit on orders rename to tr_audit', 'renames the trigger tr_orders_audit'],
        ['alter trigger tr_orders_audit on orders depends on extension hstore', 'changes the trigger tr_orders_audit'],
        ['drop trigger tr_orders_audit on orders', 'drops the trigger tr_orders_audit'],
        ["comment on view v_order_totals is 'x'", 'comments on the view v_order_totals'],
        ["comment on function audit_order() is 'x'", 'comments on the function audit_order'],
        ["comment on procedure p() is 'x'", 'comments on the procedure p'],
        ["comment on trigger tr_orders_audit on orders is 'x'", 'comments on the trigger tr_orders_audit'],
        ['grant execute on function audit_order() to app', 'grants rights on the function audit_order'],
        ['revoke execute on procedure p() from app', 'revokes rights on the procedure p'],
        ['grant execute on routine audit_order() to app', 'grants rights on the routine audit_order'],
        ['grant execute on all functions in schema public to app', 'grants rights on the functions in the schema public'],
    ])('%s is refused', async (sql, what) => {
        expect(await problemsOfPart(sql)).toEqual([`${PLACE}: ${what}. ${BELONGS}`]);
    });

    test('each object of a statement is named', async () => {
        expect(await problemsOfPart('drop view v_one, v_two')).toEqual([
            `${PLACE}: drops the view v_one. ${BELONGS}`,
            `${PLACE}: drops the view v_two. ${BELONGS}`,
        ]);
    });

    test('are refused in a do block as well', async () => {
        expect(await problemsOfPart("do $$ begin drop trigger tr_orders_audit on orders; execute 'drop view v_order_totals'; end $$")).toEqual([
            `${PLACE}: drops the trigger tr_orders_audit. ${BELONGS}`,
            `${PLACE}: drops the view v_order_totals. ${BELONGS}`,
        ]);
    });
});

// M5.5-AC-06
describe('The check of one part, for the examples of the website', () => {
    test('finds what the build of a project finds: a view of schema/ that the part uses, and a refused statement', async () => {
        const project = await loadProject(projectWith({ '20260302-0900-a': ['parts:',
            '  - uses:', '      native:', '        postgresql: select count(*) from v_order_totals',
            '  - drops:', '      native:', '        postgresql: drop view v_new'] }));
        const objects = readSchemaFolder(folderWith(SCHEMA)).objects;

        expect(partsOf(project.snippets[0].snippet).map(part => partProblemsOf(part, objects))).toEqual([
            ['uses the view v_order_totals of schema/. Views of schema/ are installed after the snippets, so a snippet cannot use them.'],
            [`drops the view v_new. ${BELONGS}`],
        ]);
    });
});

// M5.5-AC-01
describe('The same statements on a table, a type or a sequence', () => {
    test.each([
        'alter table orders owner to app',
        'alter table audit set schema archive',
        'alter type order_state owner to app',
        'alter sequence seq_orders set schema archive',
        "comment on table orders is 'Orders of customers'",
        "comment on column orders.note is 'A note'",
        'grant select on orders to app',
        'revoke select on all tables in schema public from app',
        'alter table orders rename to orders_old',
    ])('%s is allowed', async sql => {
        expect(await problemsOfPart(sql)).toEqual([]);
    });
});

describe('A statement that is no statement', () => {
    test('a part of only a comment is not refused', () => {
        expect(isRefused('-- nothing to do')).toBe(false);
    });

    test('SQL that PostgreSQL cannot parse is not refused here: the check of the syntax names it', () => {
        expect(isRefused('create vew v as select 1')).toBe(false);
    });
});

// M5.5-AC-03
describe('Switching a trigger off and on', () => {
    test.each([
        'alter table orders disable trigger tr_orders_audit',
        'alter table orders enable trigger tr_orders_audit',
        'alter table orders disable trigger user',
        'alter table orders enable trigger all',
    ])('%s is allowed', async sql => {
        expect(await problemsOfPart(sql)).toEqual([]);
    });

    test('a part switches a trigger of schema/ off, and a later part switches it on again', async () => {
        expect(await problemsOf({
            '20260302-0900-a': ['parts:', '  - off:', '      native:', '        postgresql: alter table orders disable trigger tr_orders_audit',
                '  - fill:', '      do: update orders set note = \'x\'',
                '  - on:', '      native:', '        postgresql: alter table orders enable trigger tr_orders_audit'],
        })).toEqual([]);
    });
});

// M5.5-AC-04
describe('cascade in a native part', () => {
    test.each([
        ['drop table audit cascade', 'drops the table audit with cascade'],
        ['drop sequence seq_orders cascade', 'drops the sequence seq_orders with cascade'],
        ['drop type order_state cascade', 'drops the type order_state with cascade'],
        ['drop materialized view mv_totals cascade', 'drops the materialized view mv_totals with cascade'],
        ['alter table orders drop column note cascade', 'drops the column note of orders with cascade'],
    ])('%s is an error', async (sql, what) => {
        expect(await problemsOfPart(sql)).toEqual([`${PLACE}: ${what}, ${CASCADE}`]);
    });

    test.each([
        'drop table audit',
        'drop sequence if exists seq_orders',
        'drop type if exists order_state',
        'drop materialized view if exists mv_totals',
        'alter table orders drop column note',
    ])('%s without cascade is allowed', async sql => {
        expect(await problemsOfPart(sql)).toEqual([]);
    });
});

// M5.5-AC-05
describe('Materialized views in a native part', () => {
    test.each([
        'create materialized view mv_totals as select customer_id, count(*) as n from orders group by customer_id',
        'refresh materialized view mv_totals',
        'alter materialized view mv_totals rename to mv_order_totals',
        'drop materialized view mv_totals',
        'create index ix_mv_totals on mv_totals (customer_id)',
    ])('%s is allowed', async sql => {
        expect(await problemsOfPart(sql)).toEqual([]);
    });
});
