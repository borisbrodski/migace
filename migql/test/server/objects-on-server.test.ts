import type pg from 'pg';
import { describe, expect, test } from 'vitest';
import { compare, differencesText } from '@openbrod/migace-core';
import { runScript } from '@openbrod/migace-postgresql';
import { folderWith } from '../plan/project-folder.js';
import { BOOKSHOP_MIGRATIONS, BOOKSHOP_SCHEMA, scriptOf, scriptWith } from '../script/support.js';
import { EVERY_STATEMENT, executeOn, RUN_PARAMETERS, useServer } from './support.js';

const { connect, model, rows, run, server } = useServer();

const sleep = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

let count = 0;

/** A new, empty database. */
async function emptyDatabase(): Promise<string> {
    const name = `objects_${++count}`;
    await server().createDatabase(name);
    return name;
}

const TABLES = 'create table orders (id bigint primary key, total integer not null, handled boolean);\n';
const SNIPPET = { '20260302-0900-a': ['parts:', '  - p:', '      do: alter table orders add column note varchar(10)'] };
const scriptWithObjects = (objects: string) => scriptWith(SNIPPET, { schemaFolder: folderWith({ '10-tables.sql': TABLES, '20-objects.sql': objects }) });

/** Runs a statement again and again in its own session until `stop` is set. Returns the errors it got. */
async function keepRunning(database: string, sql: string, stop: { done: boolean }): Promise<string[]> {
    const client: pg.Client = await connect(database);
    const errors: string[] = [];
    while (!stop.done) {
        await client.query(sql).catch((error: Error) => errors.push(error.message));
    }
    await client.end();
    return errors;
}

// M4.6-AC-17
describe('An install on a real server', () => {
    test('does not count the objects of an extension in the schema of the migration', async () => {
        const database = await emptyDatabase();
        const admin = await connect(database);
        await admin.query('create extension "uuid-ossp" with schema public');

        await run(database, await scriptWithObjects('create view v as select sum(total) as total from orders;'));

        expect(await rows(database, "select value from mig_meta where key = 'install'")).toEqual([{ value: 'done' }]);
    });

    // M4.6-AC-21
    test('that loses its connection after any statement ends, after a normal run, in the same model', async () => {
        const script = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });
        const reference = await emptyDatabase();
        let statements = 0;
        const counting = await connect(reference);
        await runScript(script, async (sql, onNotice) => { statements++; return executeOn(counting)(sql, onNotice); }, { parameters: RUN_PARAMETERS });
        const expected = await model(reference);

        for (let last = 1; last < statements; last += EVERY_STATEMENT) {
            const database = await emptyDatabase();
            const client = await connect(database);
            let sent = 0;
            await runScript(script, async (sql, onNotice) => {
                if (sent === last) {
                    await client.end();
                    throw new Error('connection closed by the test');
                }
                sent++;
                return executeOn(client)(sql, onNotice);
            }, { parameters: RUN_PARAMETERS }).catch(() => undefined);

            await run(database, script);

            expect(differencesText(compare(expected, await model(database))), `closed after statement ${last}`).toBe('');
            expect(await rows(database, "select value from mig_meta where key = 'install'"), `closed after statement ${last}`).toEqual([{ value: 'done' }]);
        }
    }, 600_000);
});

describe('Replacing objects while the application works', () => {
    const installed = async (objects: string): Promise<string> => {
        const database = await emptyDatabase();
        await run(database, await scriptWithObjects(objects));
        const admin = await connect(database);
        await admin.query('insert into orders (id, total) select id, id from generate_series(1, 100) as id');
        await admin.end();
        return database;
    };

    // M4.6-AC-42
    test('a session that reads a view while it is replaced gets the old or the new view, never an error', async () => {
        const database = await installed('create view v as select sum(total) as total from orders;');
        const stop = { done: false };
        const reading = keepRunning(database, 'select * from v', stop);

        for (let round = 0; round < 6; round++) {
            await run(database, await scriptWithObjects(`create view v as select sum(total) + ${round} as total from orders;`));
        }
        stop.done = true;

        expect(await reading).toEqual([]);
    });

    // M4.6-AC-43
    test('a session that inserts while a trigger is replaced writes no row without the trigger', async () => {
        const trigger = (n: number) => [
            `create function mark() returns trigger language plpgsql as $$ begin new.handled := true; new.total := new.total + ${n} * 0; return new; end $$;`,
            'create trigger trg_mark before insert on orders for each row execute function mark();',
            `-- ${n}`,
        ].join('\n').replace('before insert on', n % 2 === 0 ? 'before insert on' : 'before insert or update on');
        const database = await installed(trigger(0));
        const stop = { done: false };
        const inserting = keepRunning(database, 'insert into orders (id, total) values ((select coalesce(max(id), 0) + 1 from orders), 1)', stop);

        for (let round = 1; round <= 6; round++) {
            await run(database, await scriptWithObjects(trigger(round)));
        }
        stop.done = true;

        expect((await inserting).filter(error => !error.includes('duplicate key'))).toEqual([]);
        expect(await rows(database, 'select count(*)::integer as unhandled from orders where id > 100 and handled is not true')).toEqual([{ unhandled: 0 }]);
        expect((await rows(database, 'select count(*)::integer as inserted from orders where id > 100'))[0].inserted).toBeGreaterThan(0);
    });

    // M4.6-AC-44
    test('a call that runs while its function is replaced ends with the old body; the next call uses the new one', async () => {
        // The call takes five seconds, far longer than a run of the script on the slowest computer of the workflow: the
        // replacement did not wait for the call when the run has ended and the call has not. A limit in milliseconds
        // measured the computer here: on Windows the run once took 1,047 ms against a limit of 700.
        const body = (answer: string) => `create function slow_answer() returns text language plpgsql as $$ begin perform pg_sleep(5); return '${answer}'; end $$;`;
        const database = await installed(body('old'));
        const caller = await connect(database);
        let callEnded = false;

        const running = caller.query('select slow_answer() as answer').then(result => {
            callEnded = true;
            return result;
        });
        await sleep(300);
        await run(database, await scriptWithObjects(body('new')));

        expect(callEnded).toBe(false);
        expect((await running).rows).toEqual([{ answer: 'old' }]);
        expect((await caller.query('select slow_answer() as answer')).rows).toEqual([{ answer: 'new' }]);
    });

    // M4.6-AC-45
    test('the replacement of a view waits for an open transaction that read it, within the limits, and the ledger shows the attempts', async () => {
        const database = await installed('create view v as select sum(total) as total from orders;');
        const reader = await connect(database);
        await reader.query('begin; select * from v');
        const changed = await scriptWithObjects('create view v as select sum(total) + 1 as total from orders;');
        const quick = { lock_timeout: '200ms', lock_pause: '100ms', lock_attempts: '3' };

        // M7.19-AC-09: with a limit of tries the run gives up, and says that nothing is wrong.
        await expect(run(database, changed, quick)).rejects.toThrow('objects, part view v: no lock within 200ms in 3 tries. Locked by another session: orders. '
            + 'Nothing is wrong with the database: start the same run again when the table is free.');
        expect((await rows(database, "select state from mig_part_run where snippet_uid = '@objects' and part = 'view v' order by id")).map(row => row.state))
            .toEqual(['done', 'no lock', 'no lock', 'failed']);

        await reader.query('commit');
        expect(await run(database, changed, quick)).toContain('view v: replaced');
    });
});

// M7.11-AC-11: a view and a column, from question 123. Without rolling upgrades.
describe('A view of an older release on a column that a snippet of a newer release changes', () => {
    const OLDER = {
        tables: 'create table orders (id bigint primary key, total integer not null, handled boolean, note varchar(10));\n',
        objects: 'create view v_totals as select sum(total) as total from orders;\ncreate view v_handled as select id from orders where handled;\ncreate view v_both as select t.total, h.id from v_totals t, v_handled h;\n',
    };
    const CHANGE = {
        '20260302-0900-a': SNIPPET['20260302-0900-a'],
        '20260309-0900-b': ['parts:', '  - widen:', '      do: alter table orders alter column total type bigint', '  - drop:', '      do: alter table orders drop column handled'],
    };
    const NEWER = {
        tables: 'create table orders (id bigint primary key, total bigint not null, note varchar(10));\n',
        // The view of the totals in a new form; the view on the column that goes, and the view built on both, are gone.
        objects: 'create view v_totals as select sum(total) as total, count(*) as orders from orders;\n',
    };
    const scriptOfRelease = (snippets: Record<string, string[]>, schema: { tables: string, objects: string }) =>
        scriptWith(snippets, { schemaFolder: folderWith({ '10-tables.sql': schema.tables, '20-objects.sql': schema.objects }) });

    test('upgrades: the views that use the column go before the part, the view of schema/ comes back in its new form, and the views that schema/ no longer has stay gone', async () => {
        const database = await emptyDatabase();
        await run(database, await scriptOfRelease(SNIPPET, OLDER));
        const admin = await connect(database);
        await admin.query('insert into orders (id, total, handled) select id, id, id % 2 = 0 from generate_series(1, 100) as id');
        await admin.query('grant select on v_totals to public');
        await admin.end();
        const fresh = await emptyDatabase();
        await run(fresh, await scriptOfRelease(CHANGE, NEWER));

        const { failure } = await run(database, await scriptOfRelease(CHANGE, NEWER)).then(() => ({ failure: undefined }), (error: Error) => ({ failure: error.message }));

        expect(failure).toBeUndefined();
        expect(await rows(database, "select viewname from pg_views where schemaname = 'public' order by viewname")).toEqual([{ viewname: 'v_totals' }]);
        expect(await rows(database, 'select total::text, orders::text from v_totals')).toEqual([{ total: '5050', orders: '100' }]);
        expect(await rows(database, "select data_type from information_schema.columns where table_name = 'orders' and column_name in ('total', 'handled')")).toEqual([{ data_type: 'bigint' }]);
        expect(await rows(database, "select has_table_privilege('public', 'v_totals', 'select') as granted")).toEqual([{ granted: true }]);
        expect(differencesText(compare(await model(fresh), await model(database)))).toBe('');
        // The ledger says what went, and keeps the definition of a view that does not come back.
        const log = await rows(database, "select event, part, message from mig_log where event in ('view dropped', 'views dropped') order by id");
        expect(log.map(each => `${each.event} at ${each.part}: ${String(each.message).split(' as ')[0]}`)).toEqual([
            'view dropped at widen: create view public.v_both',
            'views dropped at widen: v_totals, v_both',
            'view dropped at drop: create view public.v_handled',
            'views dropped at drop: v_handled',
        ]);
    });

    test('runs a second time and does nothing', async () => {
        const database = await emptyDatabase();
        await run(database, await scriptOfRelease(SNIPPET, OLDER));
        await run(database, await scriptOfRelease(CHANGE, NEWER));
        const before = await rows(database, 'select count(*)::integer as runs from mig_part_run');

        await run(database, await scriptOfRelease(CHANGE, NEWER));

        expect(await rows(database, 'select count(*)::integer as runs from mig_part_run')).toEqual(before);
    });
});

// M7.15-AC-01: the probe of the review of M7.11. Without rolling upgrades.
describe('A procedure of an older release, with a body that PostgreSQL knows, on a column that a snippet of a newer release changes', () => {
    const OLDER = {
        tables: 'create table orders (id bigint primary key, total integer not null, handled boolean, note varchar(10));\n',
        objects: [
            'create procedure cancel_small() begin atomic delete from orders where total < 10; end;',
            'create function open_orders() returns bigint begin atomic select count(*) from orders where not handled; end;',
            'create view v_open as select open_orders() as orders;',
            'create procedure handle_all() begin atomic update orders set handled = true; end;',
            '',
        ].join('\n'),
    };
    const CHANGE = {
        '20260302-0900-a': SNIPPET['20260302-0900-a'],
        '20260309-0900-b': ['parts:', '  - widen:', '      do: alter table orders alter column total type bigint', '  - drop:', '      do: alter table orders drop column handled'],
    };
    const NEWER = {
        tables: 'create table orders (id bigint primary key, total bigint not null, note varchar(10));\n',
        // The procedure on the column with the new type stays as it is; what used the column that goes is gone.
        objects: 'create procedure cancel_small() begin atomic delete from orders where total < 10; end;\n',
    };
    const scriptOfRelease = (snippets: Record<string, string[]>, schema: { tables: string, objects: string }) =>
        scriptWith(snippets, { schemaFolder: folderWith({ '10-tables.sql': schema.tables, '20-objects.sql': schema.objects }) });
    const routines = (database: string) => rows(database, "select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace order by p.proname").then(found => found.map(each => each.proname));

    test('upgrades: the procedure goes before the part and comes back with the permissions it had, and what schema/ no longer has stays gone; the result is an installed database', async () => {
        const database = await emptyDatabase();
        await run(database, await scriptOfRelease(SNIPPET, OLDER));
        const admin = await connect(database);
        await admin.query('insert into orders (id, total, handled) select id, id, id % 2 = 0 from generate_series(1, 100) as id');
        await admin.query('revoke execute on procedure cancel_small() from public');
        await admin.end();
        const fresh = await emptyDatabase();
        await run(fresh, await scriptOfRelease(CHANGE, NEWER));

        const { failure } = await run(database, await scriptOfRelease(CHANGE, NEWER)).then(() => ({ failure: undefined }), (error: Error) => ({ failure: error.message }));

        expect(failure).toBeUndefined();
        expect(await routines(database)).toEqual(['cancel_small']);
        expect(await rows(database, "select viewname from pg_views where schemaname = 'public'")).toEqual([]);
        expect(await rows(database, "select data_type from information_schema.columns where table_name = 'orders' and column_name in ('total', 'handled')")).toEqual([{ data_type: 'bigint' }]);
        expect(await rows(database, "select has_function_privilege('public', 'cancel_small()', 'execute') as granted")).toEqual([{ granted: false }]);
        expect(differencesText(compare(await model(fresh), await model(database)))).toBe('');
        const admin2 = await connect(database);
        await admin2.query('call cancel_small()');
        await admin2.end();
        expect(await rows(database, 'select count(*)::integer as orders from orders')).toEqual([{ orders: 91 }]);
        const log = await rows(database, "select event, part, message from mig_log where event in ('view dropped', 'views dropped', 'routine dropped', 'routines dropped') order by id");
        expect(log.map(each => `${each.event} at ${each.part}: ${String(each.message).split(/\n| as /)[0]}`)).toEqual([
            'routines dropped at widen: cancel_small()',
            'view dropped at drop: create view public.v_open',
            'views dropped at drop: v_open',
            'routine dropped at drop: CREATE OR REPLACE PROCEDURE public.handle_all()',
            'routine dropped at drop: CREATE OR REPLACE FUNCTION public.open_orders()',
            'routines dropped at drop: handle_all(), open_orders()',
        ]);
        expect(await rows(database, 'select kind, identity from mig_object order by identity')).toEqual([{ kind: 'procedure', identity: 'cancel_small()' }]);
    });

    test('runs a second time and does nothing', async () => {
        const database = await emptyDatabase();
        await run(database, await scriptOfRelease(SNIPPET, OLDER));
        await run(database, await scriptOfRelease(CHANGE, NEWER));
        const before = await rows(database, "select p.oid::text from pg_proc p where p.pronamespace = 'public'::regnamespace");
        const parts = await rows(database, 'select count(*)::integer as runs from mig_part_run');

        await run(database, await scriptOfRelease(CHANGE, NEWER));

        expect(await rows(database, "select p.oid::text from pg_proc p where p.pronamespace = 'public'::regnamespace")).toEqual(before);
        expect(await rows(database, 'select count(*)::integer as runs from mig_part_run')).toEqual(parts);
    });
});

// M7.16-AC-01, from question 134: the replacement of a view took a function that reads it away, with "cascade".
describe('A view of schema/ that changed, with a function and a view that are built on it', () => {
    const objects = (total: string) => [
        `create view v_total as select ${total} as total from orders;`,
        'create function total_now() returns bigint begin atomic select total from v_total; end;',
        'create view v_twice as select total_now() * 2 as twice;',
        '',
    ].join('\n');
    const names = (database: string) => rows(database, `select 'view ' || viewname as name from pg_views where schemaname = 'public'
        union all select 'routine ' || p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace order by 1`).then(found => found.map(each => each.name));

    test('is replaced without cascade: what schema/ has comes back with the permissions it had, what an administrator built is gone with its definition in the log, and the result is an installed database', async () => {
        const database = await emptyDatabase();
        await run(database, await scriptWithObjects(objects('sum(total)')));
        const admin = await connect(database);
        await admin.query('insert into orders (id, total) select id, id from generate_series(1, 100) as id');
        await admin.query('revoke execute on function total_now() from public');
        await admin.query('create view v_admin as select total from v_total');
        await admin.query('create function admin_total() returns bigint begin atomic select total from v_total; end');
        await admin.end();
        const fresh = await emptyDatabase();
        await run(fresh, await scriptWithObjects(objects('sum(total) + 1')));

        const notices = await run(database, await scriptWithObjects(objects('sum(total) + 1')));

        expect(notices).toContain('view v_total: replaced');
        expect(notices).toContain('view v_total: the view v_admin is built on the view v_total, which changed. It is not in schema/ and does not come back; its definition is in the log.');
        expect(await names(database)).toEqual(['routine total_now', 'view v_total', 'view v_twice']);
        expect(await rows(database, 'select twice::integer as twice from v_twice')).toEqual([{ twice: 10102 }]);
        expect(await rows(database, "select has_function_privilege('public', 'total_now()', 'execute') as granted")).toEqual([{ granted: false }]);
        expect(await rows(database, "select event, part from mig_log where event in ('view dropped', 'routine dropped') order by id")).toEqual([
            { event: 'view dropped', part: 'view v_total' }, { event: 'routine dropped', part: 'view v_total' },
        ]);
        expect(differencesText(compare(await model(fresh), await model(database)))).toBe('');
        // A second run finds everything as the script has it.
        expect((await run(database, await scriptWithObjects(objects('sum(total) + 1')))).at(-1)).toBe('Nothing to do.');
    });
});

// M7.28-AC-04: the three kinds of part that take a view away, each with a view as an administrator makes one.
describe('Views of an administrator that stand in the way of a part, on a real server', () => {
    const SCHEMA = { tables: 'create table orders (id bigint primary key, total integer not null, handled boolean);\ncreate table order_item (id bigint primary key, price integer);\n', objects: '' };
    const PARTS = {
        '20260309-0900-b': ['parts:',
            '  - widen:', '      do: alter table orders alter column total type bigint',
            '  - drop-column:', '      do: alter table orders drop column handled',
            '  - drop-table:', '      do: drop table order_item'],
    };
    const VIEWS = [['v_by_type', 'total', 'orders'], ['v_by_column', 'handled', 'orders'], ['v_by_table', 'price', 'order_item']] as const;
    const scriptOf = (snippets: Record<string, string[]>) => scriptWith(snippets, { schemaFolder: folderWith({ '10-tables.sql': SCHEMA.tables, '20-objects.sql': SCHEMA.objects }) });
    const asTheyAre = (database: string) => rows(database, `
        select c.relname::text as view, c.reloptions::text as options, pg_get_userbyid(c.relowner) as owner, obj_description(c.oid, 'pg_class') as comment,
            has_table_privilege('report_reader', c.oid, 'select') as granted
        from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' order by 1`);

    test('a dry run names each with its part, the run takes them away and counts them, and the log keeps what brings a view back with its option, its owner, its comment and its permission', async () => {
        const database = await emptyDatabase();
        await run(database, await scriptOf({}));
        const admin = await connect(database);
        for (const role of ['report_owner', 'report_reader']) {
            await admin.query(`do $$ begin create role ${role}; exception when duplicate_object then null; end $$`);
        }
        await admin.query('grant select on orders, order_item to report_owner');
        for (const [view, column, table] of VIEWS) {
            await admin.query(`create view ${view} with (security_barrier) as select ${column} from ${table}`);
            await admin.query(`comment on view ${view} is 'A report of an administrator''s'`);
            await admin.query(`alter view ${view} owner to report_owner`);
            await admin.query(`grant select on ${view} to report_reader`);
        }
        const were = await asTheyAre(database);
        expect(were).toHaveLength(3);
        const wouldGo = (view: string, part: string, uses: string) => `20260309-0900-b, part ${part}: would take away the view ${view}, which uses ${uses}. `
            + 'It is not in schema/ and would not come back; a run keeps in the log what brings it back.';

        const said = await run(database, await scriptOf(PARTS), { dry_run: 'yes' });

        expect(said.filter(line => /would take away|Would be taken/.test(line))).toEqual([
            wouldGo('v_by_type', 'widen', 'a column that this part changes'),
            wouldGo('v_by_column', 'drop-column', 'a column that this part changes'),
            wouldGo('v_by_table', 'drop-table', 'a table that this part drops'),
            'Would be taken away, not of schema/: 3. This is as the database is now: a view that is made before the run is not in this list.',
        ]);
        expect(await asTheyAre(database)).toEqual(were);

        const notices = await run(database, await scriptOf(PARTS));

        expect(notices).toContain('Taken away, not of schema/: 3 (view v_by_column, view v_by_table, view v_by_type). They do not come back; the log keeps what brings each back.');
        expect(await asTheyAre(database)).toEqual([]);
        const logged = await rows(database, "select part, message from mig_log where event = 'view dropped' order by id");
        expect(logged.map(each => each.part)).toEqual(['widen', 'drop-column', 'drop-table']);
        // PostgreSQL before 16 writes the column of a view with its table before it.
        expect(logged[1].message).toMatch(new RegExp(['^create view public\\.v_by_column with \\(security_barrier=true\\) as  ?SELECT (orders\\.)?handled\\s+FROM orders;', 'alter view public\\.v_by_column owner to report_owner;',
            "comment on view public\\.v_by_column is 'A report of an administrator''s';", 'grant SELECT on public\\.v_by_column to report_reader;$'].join('\n')));
        // The view on the column that only got another type can come back as it was: its statements run as they stand.
        await admin.query(String(logged[0].message));
        await admin.end();
        expect(await asTheyAre(database)).toEqual([were[2]]);
    });
});

