import { describe, expect, test } from 'vitest';
import { fingerprintOf, writeScript } from '@openbrod/migace-postgresql';
import type { CompileOptions } from '../../generators/postgresql/plan.js';
import { folderWith, projectWith } from '../plan/project-folder.js';
import { createScriptDatabase, mainAndLast, planOf, upTo } from './support.js';

const { bare, bookshop, interrupted, run, runFailing, rows, exec, schema, session } = createScriptDatabase();

const TABLES = ['create table t_a (id bigint primary key, old_a integer)'];
const FIRST = { '20260301-0900-r': ['parts:', '  - p:', '      do: alter table t_a add column r integer'] };
const SECOND = {
    ...FIRST,
    '20260302-0900-a': ['parts:', '  - add:', '      do: alter table t_a add column new_a integer', '  - fill:', '      do: update t_a set new_a = 100 / old_a',
        '  - drop:', '      do: alter table t_a drop column old_a', '      phase: finish'],
};

const scriptWith = async (snippets: Record<string, string[]>, options: CompileOptions = {}) => writeScript(await planOf(projectWith(snippets), options));
/** A dry run in the schema of the test. The helper checks that the session is afterwards as it was before, as after every run. */
const dry = (script: string, more: Record<string, string> = {}) => run(script, { schema: schema(), ...more, dry_run: 'yes' });
const FIRST_LINE = 'A dry run: it says what a run of this script would do here, and changes nothing.';
const NOTHING_LEFT = 'Dry run: nothing is left to run. Nothing was changed.';
const OBJECTS_LEFT = 'Dry run: no part would run. The views, functions, procedures and triggers above would change, and the fingerprint of this script would be stored. Nothing was changed.';

/** Everything a run could change: the tables of the ledger, row for row, and what the catalog has of the schema. */
const everything = async () => ({
    ledger: Object.fromEntries(await Promise.all(['run', 'part_run', 'snippet', 'meta', 'log', 'object', 'batch']
        .map(async table => [table, await rows(`select * from mig_${table} t order by t::text`)] as const))),
    columns: await rows(`select table_name, column_name, data_type from information_schema.columns where table_schema = '${schema()}' order by 1, 2`),
    views: await rows(`select viewname, definition from pg_views where schemaname = '${schema()}' order by 1`),
    rows: await rows('select * from t_a order by id'),
});

// M7.21-AC-26, M7.21-AC-28: what `status` said with a query of its own, the script says itself.
describe('A dry run of a script', () => {
    test('names every part of the script in its order, says which ones are done and which would run, with the phase, and changes nothing', async () => {
        await bookshop(...TABLES);
        const before = await scriptWith(FIRST, { ha: true });
        await run(before);
        const upgrade = await scriptWith(SECOND, { ha: true, compatible: [fingerprintOf(before)!] });
        const was = await everything();

        expect(await dry(upgrade)).toEqual([
            FIRST_LINE,
            '20260301-0900-r, part p: already done (phase start)',
            '20260302-0900-a, part add: would run (phase start)',
            '20260302-0900-a, part fill: would run (phase start)',
            '20260302-0900-a, part drop: would run (phase finish)',
            'Dry run: the phase start has 2 parts to run, the phase finish 1. Nothing was changed.',
        ]);
        expect(await everything()).toEqual(was);

        await run(upgrade, { schema: schema(), phase: 'start' });
        // A run says nothing of a phase behind a part: that is for the reader of a dry run.
        expect(await run(upgrade, { schema: schema(), phase: 'start' })).toEqual(['20260301-0900-r, part p: already done', '20260302-0900-a, part add: already done',
            '20260302-0900-a, part fill: already done', 'Nothing to do.']);
        const started = await everything();
        expect(await dry(upgrade)).toEqual([
            FIRST_LINE,
            '20260301-0900-r, part p: already done (phase start)',
            '20260302-0900-a, part add: already done (phase start)',
            '20260302-0900-a, part fill: already done (phase start)',
            '20260302-0900-a, part drop: would run (phase finish)',
            'Dry run: the phase start has no part to run, the phase finish 1. Nothing was changed.',
        ]);
        expect(await everything()).toEqual(started);
    });

    test('of one phase says what that phase would run, and leaves the parts of the other out as a run of it does', async () => {
        await bookshop(...TABLES);
        const before = await scriptWith(FIRST, { ha: true });
        await run(before);
        const upgrade = await scriptWith(SECOND, { ha: true, compatible: [fingerprintOf(before)!] });
        const was = await everything();

        expect(await dry(upgrade, { phase: 'start' })).toEqual([
            FIRST_LINE,
            '20260301-0900-r, part p: already done (phase start)',
            '20260302-0900-a, part add: would run (phase start)',
            '20260302-0900-a, part fill: would run (phase start)',
            'Dry run of the phase start: 2 parts would run. Nothing was changed.',
        ]);
        // The phase finish is refused here, as its run would be: the dry run ends with the same words, and the mark of the phase is not made.
        const refused = await runFailing(upgrade, { schema: schema(), phase: 'finish', dry_run: 'yes' });
        expect(await everything()).toEqual(was);
        const real = await runFailing(upgrade, { schema: schema(), phase: 'finish' });
        expect(refused.error).toBe(real.error);
        expect(refused.error).toContain('runs after its phase start, and start has not run here.');
    });

    test('of the phase finish on a database that is started says what it would run and that it would mark the database, and makes no mark', async () => {
        await bookshop(...TABLES);
        const before = await scriptWith(FIRST, { ha: true });
        await run(before);
        const upgrade = await scriptWith(SECOND, { ha: true, compatible: [fingerprintOf(before)!] });
        await run(upgrade, { schema: schema(), phase: 'start' });
        const was = await everything();

        expect((await dry(upgrade, { phase: 'finish' })).slice(-2)).toEqual([
            '20260302-0900-a, part drop: would run (phase finish)',
            'Dry run of the phase finish: 1 part would run. It would mark the database as finished at this release. Nothing was changed.',
        ]);
        expect(await everything()).toEqual(was);
        expect(was.ledger.meta).toContainEqual({ key: 'phase', value: `started ${fingerprintOf(upgrade)}` });
    });

    test('names a part with several steps once, and a part with steps in both phases once for each phase', async () => {
        await bookshop('create table t_a (id bigint primary key, old_a integer, must integer not null)');
        const before = await scriptWith(FIRST, { ha: true });
        await run(before);
        const steps = {
            ...FIRST,
            '20260302-0900-a': ['parts:', '  - mandatory:', '      column-set-not-null: { table: t_a, column: old_a }', '  - drop:', '      do: alter table t_a drop column must'],
        };
        const script = await scriptWith(steps, { ha: true, compatible: [fingerprintOf(before)!] });
        // The part that makes a column mandatory has four steps; the drop of a mandatory column lifts the rule at start and drops at finish.
        expect(script.match(/select pg_temp\.migace_begin\('UID2', '20260302-0900-a', 'mandatory'/g)).toHaveLength(4);

        expect(await dry(script)).toEqual([
            FIRST_LINE,
            '20260301-0900-r, part p: already done (phase start)',
            '20260302-0900-a, part mandatory: would run (phase start)',
            '20260302-0900-a, part drop: would run (phase start)',
            '20260302-0900-a, part drop: would run (phase finish)',
            'Dry run: the phase start has 2 parts to run, the phase finish 1. Nothing was changed.',
        ]);
    });

    test('says of a script without phases that its parts would run, without a phase', async () => {
        await bookshop(...TABLES);
        await run(await scriptWith(FIRST));

        expect(await dry(await scriptWith(SECOND))).toEqual([
            FIRST_LINE,
            '20260301-0900-r, part p: already done',
            '20260302-0900-a, part add: would run',
            '20260302-0900-a, part fill: would run',
            '20260302-0900-a, part drop: would run',
            'Dry run: 3 parts would run. Nothing was changed.',
        ]);
    });

    test('says of a part that failed at its last try that it would run again, and of a retired part that it never runs', async () => {
        await bookshop(...TABLES);
        await exec('insert into t_a (id, old_a) values (1, 0)');
        await run(await scriptWith(FIRST));
        await runFailing(await scriptWith(SECOND));
        const retired = { ...SECOND, '20260301-0900-r': ['parts:', '  - p:', '      retired: No longer wanted', '      do: alter table t_a add column r integer'] };
        const was = await everything();

        expect(await dry(await scriptWith(retired))).toEqual([
            FIRST_LINE,
            '20260301-0900-r, part p: retired, never runs: No longer wanted',
            '20260302-0900-a, part add: already done',
            '20260302-0900-a, part fill: would run again: it failed at its last try',
            '20260302-0900-a, part drop: would run',
            'Dry run: 2 parts would run. Nothing was changed.',
        ]);
        // Not even the record of the retired part, which a run writes once.
        expect(await everything()).toEqual(was);
    });

    test('says of a part whose last try never ended, because its session was lost, that it would run again', async () => {
        await bookshop(...TABLES);
        await run(await scriptWith(FIRST));
        const script = await scriptWith(SECOND);
        // The session ends when the try of the second part has begun and its statement has not run.
        await interrupted(upTo(script, "select pg_temp.migace_step('UID2', '20260302-0900-a', 'fill'"));

        expect((await dry(script)).slice(1, 5)).toEqual([
            '20260301-0900-r, part p: already done',
            '20260302-0900-a, part add: already done',
            '20260302-0900-a, part fill: would run again: its last try did not end',
            '20260302-0900-a, part drop: would run',
        ]);
        // The try is as the lost session left it: a dry run does not clear it away as a run does.
        expect(await rows("select state from mig_part_run where part = 'fill'")).toEqual([{ state: 'started' }]);
    });

    // M7.28-AC-03: nothing is left only for the script whose fingerprint the database holds.
    test('finds a part that ran under a former name; nothing is left to run for the script that ran, and for another script whose parts are all done the fingerprint is left to store', async () => {
        await bookshop(...TABLES);
        await run(await scriptWith(FIRST));
        const renamed = { '20260301-0900-r': ['parts:', '  - add-r:', '      former-names: [p]', '      do: alter table t_a add column r integer'] };

        expect(await dry(await scriptWith(FIRST))).toEqual([FIRST_LINE, '20260301-0900-r, part p: already done', NOTHING_LEFT]);
        expect(await dry(await scriptWith(renamed))).toEqual([FIRST_LINE, '20260301-0900-r, part add-r: already done',
            'Dry run: no part would run, and no view, function, procedure or trigger would change. A run would store the fingerprint of this script, which this database does not hold. Nothing was changed.']);
    });

    // M7.21-AC-28: what a dry run cannot know.
    test('asks the condition of a part as the database is now, and does not ask it for a part behind one that has not run', async () => {
        await bookshop(...TABLES);
        await run(await scriptWith(FIRST));
        const conditions = {
            ...FIRST,
            '20260302-0900-a': ['parts:',
                '  - not-now:', '      when: column t_a.no_such_column exists', '      do: delete from t_a',
                '  - now:', '      when: column t_a.old_a exists', '      do: alter table t_a add column new_a integer',
                '  - behind:', '      when: column t_a.new_a exists', '      do: update t_a set new_a = 1',
                '  - plain:', '      do: alter table t_a drop column old_a'],
        };
        const was = await everything();

        expect(await dry(await scriptWith(conditions))).toEqual([
            FIRST_LINE,
            '20260301-0900-r, part p: already done',
            '20260302-0900-a, part not-now: would be left out as the database is now, because this is not true: column t_a.no_such_column exists',
            '20260302-0900-a, part now: would run',
            '20260302-0900-a, part behind: would be tried: a part before it has not run, so its condition is asked when it runs',
            '20260302-0900-a, part plain: would run',
            'Dry run: 3 parts would run. Nothing was changed.',
        ]);
        expect(await everything()).toEqual(was);
    });

    test('says what would happen to the views of schema/, and replaces none', async () => {
        await bare();
        const tables = 'create table orders (id bigint primary key, total integer);\n';
        const withViews = (total: string) => scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: alter table orders add column note varchar(10)'] },
            { schemaFolder: folderWith({ '10-tables.sql': tables, '20-objects.sql': `create view v_totals as select id, ${total} from orders;\ncreate view v_ids as select id from orders;\n` }) });
        await run(await withViews('total'));
        const definition = () => rows(`select definition from pg_views where schemaname = '${schema()}' and viewname = 'v_totals'`);
        const was = await definition();

        const said = await dry(await withViews('total * 2 as total'));

        // M7.28-AC-03: a run whose only work is an object has work left.
        expect(said).toEqual([FIRST_LINE, 'view v_totals: would be replaced', 'Views, functions, procedures and triggers: 0 would be created, 1 replaced, 0 dropped, 1 left alone.',
            OBJECTS_LEFT]);
        expect(await definition()).toEqual(was);
        expect(await rows('select count(*)::integer as runs from mig_run')).toEqual([{ runs: 1 }]);

        // A view that the script no longer has would go, and one that is new would come.
        const other = await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: alter table orders add column note varchar(10)'] },
            { schemaFolder: folderWith({ '10-tables.sql': tables, '20-objects.sql': 'create view v_totals as select id, total from orders;\ncreate view v_new as select total from orders;\n' }) });
        expect(await dry(other)).toEqual([FIRST_LINE, 'view v_new: would be created', 'view v_ids: would be dropped',
            'Views, functions, procedures and triggers: 1 would be created, 0 replaced, 1 dropped, 1 left alone.', OBJECTS_LEFT]);
        expect(await rows(`select viewname from pg_views where schemaname = '${schema()}' order by 1`)).toEqual([{ viewname: 'v_ids' }, { viewname: 'v_totals' }]);
    });
});

// M7.28-AC-08, M7.28-AC-09, M7.28-AC-10
describe('A dry run on a database where a run of the same script left a part out', () => {
    const PARTS = { ...FIRST, '20260302-0900-a': ['parts:', '  - copy:', '      when: column t_a.legacy exists', '      do: update t_a set old_a = legacy', '  - other:', '      do: alter table t_a add column a integer'] };
    const leftOutAndNowTrue = async () => {
        await bookshop(...TABLES);
        const script = await scriptWith(PARTS);
        await run(script);
        await exec('alter table t_a add column legacy integer default 7');
        return script;
    };
    const today = async () => (await rows("select to_char(current_date, 'YYYY-MM-DD') as day"))[0].day as string;

    test('says that the part is left out by its condition, with the day of the decision, counts it among what is done, and agrees with the run', async () => {
        const script = await leftOutAndNowTrue();
        const decided = `20260302-0900-a, part copy: left out by its condition, decided on ${await today()}`;

        expect(await dry(script)).toEqual([FIRST_LINE, '20260301-0900-r, part p: already done', decided, '20260302-0900-a, part other: already done', NOTHING_LEFT]);
        expect(await run(script)).toEqual(['20260301-0900-r, part p: already done', decided, '20260302-0900-a, part other: already done', 'Nothing to do.']);
    });

    test('with decide_again says what a run with decide_again would do, and that run does it', async () => {
        const script = await leftOutAndNowTrue();
        const again = { schema: schema(), decide_again: 'yes' };

        expect(await run(script, { ...again, dry_run: 'yes' })).toEqual([FIRST_LINE, '20260301-0900-r, part p: already done', '20260302-0900-a, part copy: would run',
            '20260302-0900-a, part other: already done', 'Dry run: 1 part would run. Nothing was changed.']);
        expect(await run(script, again)).toEqual(['20260301-0900-r, part p: already done', '20260302-0900-a, part copy: done', '20260302-0900-a, part other: already done', 'Done: 1 step ran.']);
        expect(await dry(script)).toEqual([FIRST_LINE, '20260301-0900-r, part p: already done', '20260302-0900-a, part copy: already done', '20260302-0900-a, part other: already done', NOTHING_LEFT]);
    });

    test('with decide_again and a condition that is still false says that the part would be left out as the database is now', async () => {
        await bookshop(...TABLES);
        const script = await scriptWith(PARTS);
        await run(script);

        expect((await run(script, { schema: schema(), decide_again: 'yes', dry_run: 'yes' }))[2]).toBe('20260302-0900-a, part copy: would be left out as the database is now, because this is not true: column t_a.legacy exists');
    });

    test('in a script with phases names the phase behind the decision', async () => {
        await bookshop(...TABLES);
        const script = await scriptWith(PARTS, { ha: true });
        await run(script);

        expect((await dry(script))[2]).toBe(`20260302-0900-a, part copy: left out by its condition, decided on ${await today()} (phase start)`);
    });
});

// M7.28-AC-04
describe('A dry run before a part that takes away what is not of schema/', () => {
    const TABLES = 'create table orders (id bigint primary key, total integer);\ncreate table order_item (id bigint primary key, price integer);\n';
    const VIEW = 'create view v_totals as select sum(total) as total from orders;\ncreate function total_of_all() returns bigint begin atomic select sum(total) from orders; end;\n';
    const withParts = (...parts: string[]) => scriptWith({ '20260302-0900-a': ['parts:', ...parts] }, { schemaFolder: folderWith({ '10-tables.sql': TABLES, '20-objects.sql': VIEW }) });
    /** The schema is installed by a script without a snippet: the snippet of a test is new to the database. */
    const installed = async () => {
        await bare();
        await run(await scriptWith({}, { schemaFolder: folderWith({ '10-tables.sql': TABLES, '20-objects.sql': VIEW }) }));
    };
    const WIDEN = ['  - widen:', '      do: alter table orders alter column total type bigint'];
    const SUMMARY = 'Views, functions, procedures and triggers: 0 would be created, 0 replaced, 0 dropped, 2 left alone.';

    test('names the view and the function of an administrator with the part that would take them away, counts them, and takes nothing away; a view and a function of schema/ are not named', async () => {
        await installed();
        await exec('create view v_admin as select total from orders');
        await exec('create view v_admin_twice as select total * 2 as twice from v_admin');
        await exec('create function admin_total() returns bigint begin atomic select sum(total) from orders; end');
        const views = () => rows(`select viewname from pg_views where schemaname = '${schema()}' order by 1`);
        const was = await views();

        const said = await dry(await withParts(...WIDEN));

        expect(said).toEqual([
            FIRST_LINE,
            '20260302-0900-a, part widen: would run',
            '20260302-0900-a, part widen: would take away the view v_admin, which uses a column that this part changes. It is not in schema/ and would not come back; a run keeps in the log what brings it back.',
            '20260302-0900-a, part widen: would take away the view v_admin_twice, which uses a column that this part changes. It is not in schema/ and would not come back; a run keeps in the log what brings it back.',
            '20260302-0900-a, part widen: would take away the function admin_total(), which uses a column that this part changes. It is not in schema/ and would not come back; a run keeps in the log what brings it back.',
            SUMMARY,
            'Would be taken away, not of schema/: 3. This is as the database is now: a view that is made before the run is not in this list.',
            'Dry run: 1 part would run. Nothing was changed.',
        ]);
        expect(await views()).toEqual(was);
        expect(await rows("select count(*)::integer as logged from mig_log where event in ('view dropped', 'routine dropped')")).toEqual([{ logged: 0 }]);
    });

    test('names the view that reads a table which a part would drop, and says that a part would stop at a materialized view', async () => {
        await installed();
        await exec('create view v_admin_items as select price from order_item');
        await exec('create materialized view m_totals as select total from orders');

        const said = await dry(await withParts(...WIDEN, '  - drop-items:', '      do: drop table order_item'));

        expect(said.filter(line => /would (take away|stop)|Would be taken/.test(line))).toEqual([
            '20260302-0900-a, part widen: would stop: the materialized view m_totals uses a column that this part changes. It holds data and is not dropped by a run; change it with a snippet first.',
            '20260302-0900-a, part drop-items: would take away the view v_admin_items, which uses a table that this part drops. It is not in schema/ and would not come back; a run keeps in the log what brings it back.',
            'Would be taken away, not of schema/: 1. This is as the database is now: a view that is made before the run is not in this list.',
        ]);
    });

    test('says nothing for a part that is done, for a part that its condition leaves out, and when nothing of an administrator is in the way', async () => {
        await installed();
        await run(await withParts(...WIDEN));
        await exec('create view v_admin as select total from orders');

        expect((await dry(await withParts(...WIDEN))).filter(line => /would take away|Would be taken/.test(line))).toEqual([]);
        expect((await dry(await withParts(...WIDEN, '  - never:', '      when: column orders.no_such_column exists', '      do: alter table orders alter column total type numeric')))
            .filter(line => /would take away|Would be taken/.test(line))).toEqual([]);
        await exec('drop view v_admin');
        expect((await dry(await withParts(...WIDEN, '  - again:', '      do: alter table orders alter column total type numeric'))).filter(line => /would take away|Would be taken/.test(line))).toEqual([]);
    });

    test('names what is built on a view of schema/ that would be replaced, as the run does when it replaces the view', async () => {
        await installed();
        await exec('create view v_admin as select total from v_totals');
        const changed = await scriptWith({}, { schemaFolder: folderWith({ '10-tables.sql': TABLES, '20-objects.sql': VIEW.replace('sum(total) as total', 'sum(total) * 2 as total') }) });

        expect(await dry(changed)).toEqual([
            FIRST_LINE,
            'view v_totals: would be replaced',
            'view v_totals: would take away the view v_admin, which is built on the view v_totals, which would change. It is not in schema/ and would not come back; a run keeps in the log what brings it back.',
            'Views, functions, procedures and triggers: 0 would be created, 1 replaced, 0 dropped, 1 left alone.',
            'Would be taken away, not of schema/: 1. This is as the database is now: a view that is made before the run is not in this list.',
            OBJECTS_LEFT,
        ]);
        const notices = await run(changed);
        expect(notices).toContain('view v_totals: the view v_admin is built on the view v_totals, which changed. It is not in schema/ and does not come back; its definition is in the log.');
        expect(notices).toContain('Taken away, not of schema/: 1 (view v_admin). They do not come back; the log keeps what brings each back.');
    });

    test('names it too for a part whose condition is asked only when it runs', async () => {
        await installed();
        await exec('create view v_admin as select total from orders');

        const said = await dry(await withParts('  - first:', '      do: alter table orders add column more integer',
            '  - widen:', '      when: column orders.more exists', '      do: alter table orders alter column total type bigint'));

        expect(said.filter(line => line.includes('part widen'))).toEqual([
            '20260302-0900-a, part widen: would be tried: a part before it has not run, so its condition is asked when it runs',
            '20260302-0900-a, part widen: would take away the view v_admin, which uses a column that this part changes. It is not in schema/ and would not come back; a run keeps in the log what brings it back.',
        ]);
    });
});

// M7.28-AC-03: the play of the tester
describe('A dry run after a run that was stopped behind its last part', () => {
    test('names the view of schema/ that the run did not get to, says that work is left, and the next run does it', async () => {
        await bare();
        const tables = 'create table orders (id bigint primary key, total integer, note varchar(10));\n';
        const part = { '20260302-0900-a': ['parts:', '  - p:', '      do: alter table orders add column note varchar(10)'] };
        await run(await scriptWith(part, { schemaFolder: folderWith({ '10-tables.sql': tables, '20-objects.sql': 'create view v_totals as select id, total from orders;\n' }) }));
        const next = await scriptWith({ ...part, '20260303-0900-b': ['parts:', '  - q:', '      do: alter table orders add column seen integer'] },
            { schemaFolder: folderWith({ '10-tables.sql': tables.replace('note varchar(10)', 'note varchar(10), seen integer'),
                '20-objects.sql': 'create view v_totals as select id, total from orders;\ncreate view v_seen as select id, seen from orders;\n' }) });
        // The session of the run ends behind the last part, before the first object of schema/.
        await interrupted(upTo(next, 'select pg_temp.migace_object('));
        expect(await rows("select part, state from mig_part_run where part = 'q'")).toEqual([{ part: 'q', state: 'done' }]);

        const said = await dry(next);

        expect(said).toEqual([FIRST_LINE, '20260303-0900-b, part q: already done', 'view v_seen: would be created',
            'Views, functions, procedures and triggers: 1 would be created, 0 replaced, 0 dropped, 1 left alone.', OBJECTS_LEFT]);
        expect(await run(next, { schema: schema() })).toContain('view v_seen: created');
        expect((await dry(next)).at(-1)).toBe(NOTHING_LEFT);

        // A view that somebody dropped is work for the script that the database holds: the fingerprint is stored already.
        await exec('drop view v_seen');
        expect((await dry(next)).slice(-2)).toEqual(['Views, functions, procedures and triggers: 1 would be created, 0 replaced, 0 dropped, 1 left alone.',
            'Dry run: no part would run. The views, functions, procedures and triggers above would change. Nothing was changed.']);
    });
});

// M7.28-AC-03
describe('A dry run of a script with phases whose parts are all done', () => {
    const tables = 'create table orders (id bigint primary key, total integer);\n';
    const withView = (total: string, options: CompileOptions = {}) => scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: alter table orders add column note varchar(10)'] },
        { ha: true, ...options, schemaFolder: folderWith({ '10-tables.sql': tables, '20-objects.sql': `create view v_totals as select id, ${total} from orders;\n` }) });

    test('says that nothing is left only on a database that is finished at the script; a view that would change, and the fingerprint, are work that is left', async () => {
        await bare();
        const first = await withView('total');
        await run(first);

        expect((await dry(first)).at(-1)).toBe(NOTHING_LEFT);
        expect((await dry(await withView('total * 2 as total', { compatible: [fingerprintOf(first)!] }))).slice(-2)).toEqual([
            'Views, functions, procedures and triggers: 0 would be created, 1 replaced, 0 dropped, 0 left alone.', OBJECTS_LEFT]);
    });
});

// M7.21-AC-26
describe('A dry run on a schema without a ledger', () => {
    test('says what a run with the permission to install would do, and builds nothing', async () => {
        await bare();
        const script = await scriptWith(FIRST, { schemaFolder: folderWith({ '10-tables.sql': 'create table t_a (id bigint primary key, r integer);\ncreate table t_b (id bigint primary key);\n',
            '20-objects.sql': 'create view v_a as select id from t_a;\n' }) });

        expect(await dry(script, { install: 'yes' })).toEqual([FIRST_LINE,
            `Dry run: the schema ${schema()} is empty, and this run may install. It would run the 2 statements of schema/, create 1 view, function, procedure or trigger, and record every snippet as included: no part would run. Nothing was changed.`]);
        expect(await rows(`select count(*)::integer as relations from pg_class c where c.relnamespace = '${schema()}'::regnamespace`)).toEqual([{ relations: 0 }]);
    });

    test('without that permission it ends as the run would: with the words of the refusal', async () => {
        await bare();
        const script = await scriptWith(FIRST);

        const refused = await runFailing(script, { schema: schema(), dry_run: 'yes' });

        expect(refused.error).toBe((await runFailing(script, { schema: schema() })).error);
        expect(refused.error).toContain('is empty: it has no ledger of MIG-Ace and no table.');
        expect(await rows(`select count(*)::integer as relations from pg_class c where c.relnamespace = '${schema()}'::regnamespace`)).toEqual([{ relations: 0 }]);
    });
});

// M7.21-AC-26
describe('A dry run on a ledger of an older format', () => {
    test('says that a run would bring the ledger to the format of the script first, and leaves the ledger as it is', async () => {
        await bookshop(...TABLES);
        await run(await scriptWith(FIRST));
        await exec("update mig_meta set value = '3' where key = 'format'");
        const was = await everything();

        expect(await dry(await scriptWith(SECOND))).toEqual([FIRST_LINE,
            'Dry run: the ledger of this database has the format 3, and a run of this script brings it to the format 5 first. What the run would do after that, a dry run cannot say from the ledger as it is. Nothing was changed.']);
        expect(await everything()).toEqual(was);
    });
});

// M7.21-AC-27
describe('The session of a dry run', () => {
    test('is read-only from the moment the functions of the script exist: the database itself refuses a write, whatever the script would try', async () => {
        await bookshop(...TABLES);
        await run(await scriptWith(FIRST));
        const [main, last] = mainAndLast(await scriptWith(SECOND));
        await session(`select set_config('migace.parameters', 'schema,dry_run', false), set_config('migace.schema', '${schema()}', false), set_config('migace.dry_run', 'yes', false)`);
        const readOnly = async () => (await session("select current_setting('default_transaction_read_only') as value"))[0].value;
        expect(await readOnly()).toBe('off');

        // Up to the first statement about a snippet: the functions exist then.
        const walk = main.findIndex(statement => statement.includes('select pg_temp.migace_known('));
        for (const statement of main.slice(0, walk)) {
            await session(statement);
        }
        expect(await readOnly()).toBe('on');
        // M7.21-AC-26: the lock of a dry run is a shared one, which keeps no run and no check away and which a run that goes on refuses.
        expect(await session("select mode from pg_locks where locktype = 'advisory'")).toEqual([{ mode: 'ShareLock' }]);
        await expect(session('insert into t_a (id, old_a) values (9, 9)')).rejects.toThrow('cannot execute INSERT in a read-only transaction');
        await expect(session('alter table t_a add column sneaked integer')).rejects.toThrow('cannot execute ALTER TABLE in a read-only transaction');
        await expect(session("insert into mig_meta (key, value) values ('sneaked', 'x')")).rejects.toThrow('cannot execute INSERT in a read-only transaction');

        for (const statement of [...main.slice(walk), ...last]) {
            await session(statement);
        }
        // The end of the script gives the session back as every run does.
        expect(await readOnly()).toBe('off');
        await exec('insert into t_a (id, old_a) values (9, 9)');
    });

    test('a value of the parameter that is neither yes nor no stops the run before it does anything', async () => {
        await bookshop(...TABLES);

        const { error } = await runFailing(await scriptWith(FIRST), { schema: schema(), dry_run: 'perhaps' });

        expect(error).toBe('The parameter dry_run is "perhaps". It takes yes or no.');
        expect(await rows('select count(*)::integer as runs from mig_run')).toEqual([{ runs: 0 }]);
    });

    test('with the value no, a run is a run', async () => {
        await bookshop(...TABLES);

        expect(await run(await scriptWith(FIRST), { schema: schema(), dry_run: 'no' })).toEqual(['20260301-0900-r, part p: done', 'Done: 1 step ran.']);
    });
});

// M7.32-AC-11: after the first `mig archive` of a project every dry run ended with "cannot execute CREATE FUNCTION in a
// read-only transaction", because the section of the archived snippets made a function of its own behind that point.
describe('The functions of a script and the read-only session of a dry run', () => {
    const READ_ONLY = "select set_config('default_transaction_read_only', 'on', false)";
    const ARCHIVED = [{ uid: 'UID-OLD', name: '20250301-0900-old' }];
    /** A plan with every kind of section: archived snippets, an install, objects that are gone and objects of schema/, snippets with a batch and a statement outside a transaction, with phases and without. */
    const plans = async () => {
        const snippets = {
            ...SECOND,
            '20260303-0900-b': ['parts:', '  - portions:', '      do: update t_a set r = 1', '      batch: 10 by id',
                '  - index:', '      do: create index concurrently ix_a on t_a (r)'],
        };
        const schemaFolder = folderWith({ '10-tables.sql': `${TABLES[0]};\n`, '20-views.sql': 'create view v_a as select id from t_a;\n' });
        const plain = await planOf(projectWith(snippets), { schemaFolder });
        const phases = await planOf(projectWith(snippets), { schemaFolder, ha: true, compatible: [] });
        return [plain, phases].map(plan => ({ ...plan, archived: ARCHIVED, shippedObjects: true }));
    };

    test('every function and procedure of a script is made before the session of a dry run becomes read-only', async () => {
        for (const plan of await plans()) {
            const script = writeScript(plan);
            const at = script.indexOf(READ_ONLY);

            expect(at).toBeGreaterThan(0);
            expect(script.indexOf(READ_ONLY, at + 1)).toBe(-1);
            // The plan has what the test is about: the section of the archived snippets, with its call behind that point.
            expect(script.indexOf('select pg_temp.migace_archived(')).toBeGreaterThan(at);
            // A function is made by a statement of its own or inside one that names the schema of the run: found either way.
            expect(script.slice(at).match(/create (or replace )?(function|procedure) pg_temp\.migace_\w+/g) ?? []).toEqual([]);
            expect(script.slice(0, at).match(/create (or replace )?(function|procedure) pg_temp\.migace_\w+/g)!.length).toBeGreaterThan(50);
        }
    });

    test('a dry run of a script with archived snippets ends without an error and changes nothing', async () => {
        await bookshop(...TABLES);
        await run(await scriptWith(FIRST));
        await exec("insert into mig_snippet (uid, name, state, updated_at) values ('UID-OLD', '20250301-0900-old', 'done', now())");
        const script = writeScript({ ...await planOf(projectWith(SECOND)), archived: ARCHIVED });
        const was = await everything();

        const notices = await dry(script);

        expect(notices[0]).toBe(FIRST_LINE);
        expect(notices.some(notice => notice.includes('would run'))).toBe(true);
        expect(await everything()).toEqual(was);
    });
});

// M7.32-AC-18: what a run cannot carry over, it says before it starts.
describe('A dry run before a rename, with what an administrator has put on the old column', () => {
    const RENAME = {
        ...FIRST,
        '20260302-0900-a': ['parts:', '  - rename:', '      column-rename: { table: t_a, from: old_a, to: new_a }',
            '      new-column:', '        - alter table t_a add column new_a integer', '        - create index ix_carried on t_a (new_a)'],
    };
    /** A database at the release before, whose table has an index that the description of the new column names. */
    async function atTheReleaseBefore(...ofAnAdministrator: string[]): Promise<string> {
        await bookshop(...TABLES);
        const before = await scriptWith(FIRST, { ha: true });
        await run(before);
        for (const statement of ['create index ix_carried on t_a (old_a)', ...ofAnAdministrator]) {
            await exec(statement);
        }
        return scriptWith(RENAME, { ha: true, compatible: [fingerprintOf(before)!] });
    }
    const about = (notices: string[], word: string) => notices.filter(notice => notice.includes(word));

    test('an index, a check constraint and extended statistics that the description does not name would go with the old column, and the dry run says so for each; what the description names is not said', async () => {
        const upgrade = await atTheReleaseBefore('create index ix_of_a_report on t_a (old_a, id)', 'alter table t_a add constraint ck_of_a_report check (old_a <> 7)',
            'create statistics st_of_a_report on old_a, id from t_a');

        const notices = await dry(upgrade);

        const WHAT = 'names the column t_a.old_a, and the description of the new column does not name it: it would go with the old column in the phase finish, and new_a would have none. '
            + 'Name it under new-column, or make it again for new_a afterwards.';
        expect(about(notices, 'would lose')).toEqual([
            `20260302-0900-a, part rename: would lose the index ix_of_a_report, which ${WHAT}`,
            `20260302-0900-a, part rename: would lose the check constraint ck_of_a_report, which ${WHAT}`,
            `20260302-0900-a, part rename: would lose the extended statistics st_of_a_report, which ${WHAT}`,
        ]);
    });

    test('a policy and a trigger that name the old column would stop the phase finish, and the dry run says so; the trigger of MIG-Ace between the phases is none of them', async () => {
        const upgrade = await atTheReleaseBefore('create policy p_of_a_report on t_a using (old_a > 0)',
            "create function f_of_a_report() returns trigger language plpgsql as 'begin return new; end'",
            'create trigger tr_of_a_report before update of old_a on t_a for each row execute function f_of_a_report()');
        const STOPS = 'names the column t_a.old_a, and PostgreSQL does not let a column go or change its type while it does. '
            + 'Take it away for the upgrade and bring it back afterwards, or change it so that it names the column no more.';
        const expected = [
            `20260302-0900-a, part rename: would stop: the policy p_of_a_report of the table t_a ${STOPS}`,
            `20260302-0900-a, part rename: would stop: the trigger tr_of_a_report of the table t_a ${STOPS}`,
        ];

        expect(about(await dry(upgrade), 'would stop')).toEqual(expected);

        // Between the phases the table has the trigger of MIG-Ace that keeps both columns the same: it goes with the rename.
        await run(upgrade, { schema: schema(), phase: 'start' });
        expect(about(await dry(upgrade), 'would stop')).toEqual(expected);
    });

    test('a part that drops a column says the same of a policy that names it, in a project without phases too', async () => {
        await bookshop(...TABLES);
        await run(await scriptWith(FIRST));
        // Another schema of this database has a table of the same name with a policy of another name: that one is not meant.
        await exec('create policy p_of_another_report on t_a using (old_a > 0)');
        const drop = await scriptWith({ ...FIRST, '20260302-0900-a': ['parts:', '  - drop:', '      do: alter table t_a drop column old_a'] });

        expect(about(await dry(drop), 'would stop')).toEqual([expect.stringMatching(/^20260302-0900-a, part drop: would stop: the policy p_of_another_report of the table t_a names the column t_a\.old_a/)]);
        expect(about(await dry(drop), 'would lose')).toEqual([]);
    });
});

