import { describe, expect, test } from 'vitest';
import { fingerprintOf } from '@openbrod/migace-postgresql';
import { folderWith } from '../plan/project-folder.js';
import { createScriptDatabase, mainAndLast, scriptWith, upTo } from './support.js';
import type { CompileOptions } from '../../generators/postgresql/plan.js';

const { bare, bookshop, interrupted, launch, run, runFailing, rows, exec, schema, session } = createScriptDatabase();

/** Two tables that the snippets of these tests change, each with a column that an older application still reads. */
const TABLES = ['create table t_a (id bigint primary key, old_a integer)', 'create table t_b (id bigint primary key, old_b integer)'];

/** The release before: one snippet without phases. A database that ran it is finished at its fingerprint. */
const BEFORE = { '20260301-0900-r': ['parts:', '  - p:', '      do: alter table t_a add column r integer'] };

/** The upgrade: two snippets, each with a part that is safe while the older application runs and one that breaks it. */
const UPGRADE = {
    ...BEFORE,
    '20260302-0900-a': ['parts:', '  - add:', '      do: alter table t_a add column new_a integer', '  - drop:', '      do: alter table t_a drop column old_a', '      phase: finish'],
    '20260303-0900-b': ['parts:', '  - add:', '      do: alter table t_b add column new_b integer', '  - drop:', '      do: alter table t_b drop column old_b', '      phase: finish'],
};

const before = () => scriptWith(BEFORE, { ha: true });
const upgrade = async (more: Record<string, string[]> = {}) => scriptWith({ ...UPGRADE, ...more }, { ha: true, compatible: [fingerprintOf(await before())!] });

/** A database that is finished at the release before. */
async function finishedBefore(): Promise<void> {
    await bookshop(...TABLES);
    await run(await before());
}

const done = (notices: string[]) => notices.filter(notice => /, part .*: done$/.test(notice));
const columns = async (table: string) => (await rows(`select column_name from information_schema.columns where table_schema = '${schema()}' and table_name = '${table}' order by ordinal_position`)).map(row => row.column_name);
const meta = async (key: string) => (await rows(`select value from mig_meta where key = '${key}'`)).map(row => row.value);

// M7.8-AC-15
describe('A project without ha.enabled', () => {
    test('gets a script without phases: its one word of a phase is the question whether a rolling upgrade is unfinished, and the parameter phase is one that the script does not know', async () => {
        await bookshop(...TABLES);
        const script = await scriptWith(BEFORE);

        // M7.13-AC-03: a project that switched rolling upgrades off asks the database once whether an upgrade is unfinished,
        // and keeps the state of the phases in step at its end.
        expect(script).not.toMatch(/migace\.phase|migace_phases|migace\.part_phase/);
        // And the first query of a launcher reads the key twice (M7.33-AC-09): a later release that has started is no rest.
        expect(script.split('\n').filter(line => !line.startsWith('-- @migace stored-fingerprint')).join('\n').match(/key = 'phase'/g)).toHaveLength(2);
        expect(script.match(/key = 'phase'/g)).toHaveLength(4);
        expect(script).toBe(await scriptWith(BEFORE, { ha: false }));
        const { error } = await runFailing(script, { schema: schema(), phase: 'start' });
        expect(error).toContain('phase');
    });
});

// M7.13-AC-03
describe('The script of a project that switched rolling upgrades off', () => {
    /** The same snippets, built without rolling upgrades: the phase of a part means nothing there. */
    const withoutPhases = () => scriptWith(UPGRADE);

    test('stops on a database that is started and not finished, says that the phase finish must run first, and changes nothing', async () => {
        await finishedBefore();
        const started = await upgrade();
        await run(started, { schema: schema(), phase: 'start' });
        const stored = await meta('fingerprint');

        const { error } = await runFailing(await withoutPhases());

        expect(error).toBe(`This database is in the middle of a rolling upgrade: it is started at ${fingerprintOf(started)}, and the phase finish of that script has not run. `
            + 'This script has no phases, because the project has no ha.enabled, and it changes nothing here. '
            + 'Run the phase finish of that script first, which is the script of the project with ha.enabled; then run this one.');
        expect(await meta('fingerprint')).toEqual(stored);
        expect(await meta('phase')).toEqual([`started ${fingerprintOf(started)}`]);
        expect(await columns('t_a')).toEqual(['id', 'old_a', 'r', 'new_a']);
    });

    test('stops as well on a database whose phase finish began and did not end', async () => {
        await finishedBefore();
        const started = await upgrade();
        await run(started, { schema: schema(), phase: 'start' });
        await exec(`update mig_meta set value = 'finishing ${fingerprintOf(started)}' where key = 'phase'`);

        expect((await runFailing(await withoutPhases())).error).toContain('is in the middle of a rolling upgrade');
    });

    test('runs on a database that is finished, and on one that never had a phase', async () => {
        await finishedBefore();
        const started = await upgrade();
        await run(started, { schema: schema(), phase: 'start' });
        await run(started, { schema: schema(), phase: 'finish' });
        const script = await withoutPhases();

        await run(script);

        expect(await meta('fingerprint')).toEqual([fingerprintOf(script)]);
        expect(await columns('t_a')).toEqual(['id', 'r', 'new_a']);

        await bookshop(...TABLES);
        expect(done(await run(script)).length).toBe(5);
    });

    // Found when the trial switched on a second time: the state of the phases named a script of long ago.
    test('keeps the state of the phases in step, so that the project can switch on again: the database is finished at this script', async () => {
        await finishedBefore();
        const started = await upgrade();
        await run(started, { schema: schema(), phase: 'start' });
        await run(started, { schema: schema(), phase: 'finish' });
        const plain = await withoutPhases();

        await run(plain);

        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(plain)}`]);
        // On again, with one more snippet: the phase start runs from the release that the script without phases left.
        const again = await scriptWith({ ...UPGRADE, '20260304-0900-c': ['parts:', '  - add:', '      do: alter table t_b add column c integer'] }, { ha: true, compatible: [fingerprintOf(plain)!] });
        expect(done(await run(again, { schema: schema(), phase: 'start' }))).toEqual(['20260304-0900-c, part add: done']);
    });

    test('writes no state of phases into a database that never had one', async () => {
        await bookshop(...TABLES);

        await run(await withoutPhases());

        expect(await meta('phase')).toEqual([]);
    });
});

describe('The phase of a run', () => {
    // M7.8-AC-03, M7.8-AC-04
    test('start runs the start parts of every snippet in their order and no finish part; finish runs the finish parts in the same order', async () => {
        await finishedBefore();
        const script = await upgrade();

        const started = await run(script, { schema: schema(), phase: 'start' });

        expect(done(started)).toEqual(['20260302-0900-a, part add: done', '20260303-0900-b, part add: done']);
        expect(await columns('t_a')).toEqual(['id', 'old_a', 'r', 'new_a']);
        expect(await columns('t_b')).toEqual(['id', 'old_b', 'new_b']);

        const finished = await run(script, { schema: schema(), phase: 'finish' });

        expect(done(finished)).toEqual(['20260302-0900-a, part drop: done', '20260303-0900-b, part drop: done']);
        expect(await columns('t_a')).toEqual(['id', 'r', 'new_a']);
        expect(await columns('t_b')).toEqual(['id', 'new_b']);
    });

    // M7.8-AC-03, M7.8-AC-08
    test('without the parameter, and with all, a run does everything in the order of the snippets, as a script without phases does', async () => {
        for (const parameters of [{ schema: '' }, { schema: '', phase: 'all' }]) {
            await finishedBefore();

            const notices = await run(await upgrade(), { ...parameters, schema: schema() });

            expect(done(notices)).toEqual(['20260302-0900-a, part add: done', '20260302-0900-a, part drop: done', '20260303-0900-b, part add: done', '20260303-0900-b, part drop: done']);
            expect(await columns('t_b')).toEqual(['id', 'new_b']);
        }
    });

    // M7.8-AC-03
    test('another value of the parameter stops the run before it changes anything, with the three values in the message', async () => {
        await finishedBefore();

        const { error } = await runFailing(await upgrade(), { schema: schema(), phase: 'later' });

        expect(error).toBe('The parameter phase is "later". It takes start, finish or all.');
        expect(await columns('t_a')).toEqual(['id', 'old_a', 'r']);
    });

    // M7.8-AC-03, M7.21-AC-04: a value alone is never taken for the phase, and never ignored either, because a run of every phase in its place would finish the upgrade.
    test('a phase that stands in the session and that the list of the parameters does not name stops the run before it changes anything', async () => {
        await finishedBefore();
        const [main, last] = mainAndLast(await upgrade());
        await session(`select set_config('migace.parameters', 'schema', false), set_config('migace.schema', '${schema()}', false), set_config('migace.phase', 'start', false)`);

        let error: string | undefined;
        for (const statement of main) {
            error ??= await session(statement).then(() => undefined, (failure: Error) => failure.message);
        }
        for (const statement of last) {
            await session(statement);
        }

        expect(error).toContain('The setting migace.phase has a value, and migace.parameters does not name it.');
        expect(await columns('t_a')).toEqual(['id', 'old_a', 'r']);
        // The last statements of the script took the values of the session away: the next run is one of every phase.
        expect(await session("select current_setting('migace.phase') as phase")).toEqual([{ phase: '' }]);
        expect(done(await run(await upgrade())).length).toBe(4);
    });

    // M7.8-AC-04
    test('a part that fails stops the run of its phase, and the next run of the phase goes on there', async () => {
        await finishedBefore();
        const script = await upgrade();
        await exec('alter table t_b add column new_b integer');

        const { error, notices } = await runFailing(script, { schema: schema(), phase: 'start' });

        expect(error).toContain('20260303-0900-b, part add:');
        expect(done(notices)).toEqual(['20260302-0900-a, part add: done']);

        await exec('alter table t_b drop column new_b');
        expect(done(await run(script, { schema: schema(), phase: 'start' }))).toEqual(['20260303-0900-b, part add: done']);
    });
});

// M7.8-AC-05
describe('The state of the phases in the meta table', () => {
    test('is started with the fingerprint after start, and finished with it after finish; a database of a run without phases is finished too', async () => {
        await finishedBefore();
        const script = await upgrade();
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(await before())}`]);

        await run(script, { schema: schema(), phase: 'start' });
        expect(await meta('phase')).toEqual([`started ${fingerprintOf(script)}`]);

        await run(script, { schema: schema(), phase: 'finish' });
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(script)}`]);
    });

    test('a start run that is killed in the middle leaves the state before', async () => {
        await finishedBefore();
        const script = await upgrade();
        // The run is lost after the start part of the first snippet.
        await interrupted(upTo(script, '-- snippet 20260303-0900-b'), { schema: schema(), phase: 'start' });

        expect(await columns('t_a')).toEqual(['id', 'old_a', 'r', 'new_a']);
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(await before())}`]);
    });

    test('a finish run that is killed in the middle leaves the state finishing', async () => {
        await finishedBefore();
        const script = await upgrade();
        await run(script, { schema: schema(), phase: 'start' });
        await interrupted(upTo(script, '-- snippet 20260303-0900-b'), { schema: schema(), phase: 'finish' });

        expect(await columns('t_a')).toEqual(['id', 'r', 'new_a']);
        expect(await columns('t_b')).toEqual(['id', 'old_b', 'new_b']);
        expect(await meta('phase')).toEqual([`finishing ${fingerprintOf(script)}`]);
    });
});

// M7.8-AC-06
describe('The phase start', () => {
    test('goes on a database that it has started itself, and finds nothing to do on one that it is finishing or has finished', async () => {
        await finishedBefore();
        const script = await upgrade();
        await run(script, { schema: schema(), phase: 'start' });

        expect(done(await run(script, { schema: schema(), phase: 'start' }))).toEqual([]);
        expect(await meta('phase')).toEqual([`started ${fingerprintOf(script)}`]);

        await run(script, { schema: schema(), phase: 'finish' });
        expect(done(await run(script, { schema: schema(), phase: 'start' }))).toEqual([]);
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(script)}`]);
    });

    test('stops before the first part on a database that is finished at a release which the script does not name, with the state and the two ways out', async () => {
        await finishedBefore();
        const script = await scriptWith(UPGRADE, { ha: true, compatible: ['s1:0000000000000000000000000000000000000000000000000000000000000000'] });

        const { error, notices } = await runFailing(script, { schema: schema(), phase: 'start' });

        expect(error).toBe(`The database is finished at ${fingerprintOf(await before())}. The phase start of this script, ${fingerprintOf(script)}, ` +
            'runs on a database that is finished at a release which the script names as compatible, or that it has started itself. ' +
            'Two ways out: finish the upgrade before, with the phase finish of its script; or upgrade with the application stopped, without a phase.');
        expect(done(notices)).toEqual([]);
        expect(await columns('t_a')).toEqual(['id', 'old_a', 'r']);
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(await before())}`]);
    });

    // M7.13-AC-04, finding 5 of the trial: two fingerprints told nobody which releases were meant
    test('names the releases that are compatible, where the project has their names: a database at none of them has run another script', async () => {
        await finishedBefore();
        const [first, second] = ['s1:0000000000000000000000000000000000000000000000000000000000000000', 's1:1111111111111111111111111111111111111111111111111111111111111111'];
        const refusal = async (options: CompileOptions) => (await runFailing(await scriptWith(UPGRADE, { ha: true, ...options }), { schema: schema(), phase: 'start' })).error;

        expect(await refusal({ compatible: [first, second], compatibleNames: { [first]: '1.2.0', [second]: '1.2.1' } })).toContain(
            `or that it has started itself. Compatible are the releases 1.2.0 (${first}) and 1.2.1 (${second}); this database holds the fingerprint of neither. It has run another script: `
            + 'one that was built before a release, or one that no release file records. Two ways out: ');
        expect(await refusal({ compatible: [first], compatibleNames: { [first]: '1.2.0', [second]: '1.2.1' } })).toContain(
            `Compatible is the release 1.2.0 (${first}); this database does not hold its fingerprint. It has run another script: `);
        const third = 's1:2222222222222222222222222222222222222222222222222222222222222222';
        expect(await refusal({ compatible: [first, second, third], compatibleNames: { [first]: '1.2.0', [second]: '1.2.1', [third]: '1.3.0' } })).toContain(
            `Compatible are the releases 1.2.0 (${first}), 1.2.1 (${second}) and 1.3.0 (${third}); this database holds the fingerprint of none of them. `);
        expect(await refusal({ compatible: [], compatibleNames: {} })).toContain('or that it has started itself. The script names no release as compatible: no release of the project has ha-relevant: true from the HA baseline on. Two ways out: ');
    });

    // The script of a release is written before the release has a file: its own name must not change it.
    test('is the same script whatever names the project has for releases that are not on its list', async () => {
        const [first, second] = ['s1:0000000000000000000000000000000000000000000000000000000000000000', 's1:1111111111111111111111111111111111111111111111111111111111111111'];

        expect(await scriptWith(UPGRADE, { ha: true, compatible: [first], compatibleNames: { [first]: '1.2.0', [second]: '1.2.1' } }))
            .toBe(await scriptWith(UPGRADE, { ha: true, compatible: [first], compatibleNames: { [first]: '1.2.0' } }));
    });

    test('stops on a database that another script has started and not finished', async () => {
        await finishedBefore();
        const first = await upgrade();
        await run(first, { schema: schema(), phase: 'start' });
        const next = await upgrade({ '20260304-0900-c': ['parts:', '  - add:', '      do: alter table t_b add column c integer'] });

        const { error } = await runFailing(next, { schema: schema(), phase: 'start' });

        expect(error).toContain(`The database is started at ${fingerprintOf(first)}. The phase start of this script, ${fingerprintOf(next)}, runs on a database that is finished at`);
        expect(await columns('t_b')).toEqual(['id', 'old_b', 'new_b']);
    });

    test('runs on a database that a script without phases brought up to date, when the script names its fingerprint', async () => {
        await bookshop(...TABLES);
        const plain = await scriptWith(BEFORE);
        await run(plain);
        expect(await meta('phase')).toEqual([]);

        const notices = await run(await scriptWith(UPGRADE, { ha: true, compatible: [fingerprintOf(plain)!] }), { schema: schema(), phase: 'start' });

        expect(done(notices)).toEqual(['20260302-0900-a, part add: done', '20260303-0900-b, part add: done']);
    });
});

// M7.8-AC-07
describe('The phase finish', () => {
    // M7.17-AC-01
    test('names the release at which the database is, with its fingerprint, where the script knows the name', async () => {
        await finishedBefore();
        const at = fingerprintOf(await before())!;
        const script = await scriptWith(UPGRADE, { ha: true, compatible: [at], compatibleNames: { [at]: '1.2.0' } });

        const { error } = await runFailing(script, { schema: schema(), phase: 'finish' });

        expect(error).toBe(`The database is finished at 1.2.0 (${at}). The phase finish of this script, ${fingerprintOf(script)}, runs after its phase start, and start has not run here.`);
    });

    test('stops when start of the script has not run here, and says so', async () => {
        await finishedBefore();
        const script = await upgrade();

        const { error } = await runFailing(script, { schema: schema(), phase: 'finish' });

        expect(error).toBe(`The database is finished at ${fingerprintOf(await before())}. The phase finish of this script, ${fingerprintOf(script)}, runs after its phase start, and start has not run here.`);
        expect(await columns('t_a')).toEqual(['id', 'old_a', 'r']);
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(await before())}`]);
    });

    test('finds nothing to do on a database that it has finished', async () => {
        await finishedBefore();
        const script = await upgrade();
        await run(script, { schema: schema(), phase: 'start' });
        await run(script, { schema: schema(), phase: 'finish' });

        expect(done(await run(script, { schema: schema(), phase: 'finish' }))).toEqual([]);
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(script)}`]);
    });

    // M7.16-AC-03
    test('says that the database is finished at this release and that an older release cannot start any more, also when it has no part to run', async () => {
        await finishedBefore();
        const withParts = await upgrade();
        await run(withParts, { schema: schema(), phase: 'start' });
        const ended = (notices: string[]) => notices.slice(notices.findIndex(notice => /^(Done|Nothing|No part)/.test(notice)));
        const marked = (script: string) => `The database is marked as finished at this release, ${fingerprintOf(script)}. Instances of an older release cannot start from now on.`;

        expect(ended(await run(withParts, { schema: schema(), phase: 'finish' }))).toEqual(['Done: 2 steps ran.', marked(withParts)]);
        // The next release has parts of the phase start only: its phase finish runs no part, and still locks the older release out.
        const startOnly = await scriptWith({ ...UPGRADE, '20260304-0900-c': ['parts:', '  - add:', '      do: alter table t_a add column newer integer'] }, { ha: true, compatible: [fingerprintOf(withParts)!] });
        // The phase start marks the database as started, which locks nobody out, and says nothing of a mark.
        expect(ended(await run(startOnly, { schema: schema(), phase: 'start' }))).toEqual(['Done: 1 step ran.']);

        expect(ended(await run(startOnly, { schema: schema(), phase: 'finish' }))).toEqual(['No part of the phase finish had to run.', marked(startOnly)]);
        // A second time there is nothing to do, and nothing is marked.
        expect(ended(await run(startOnly, { schema: schema(), phase: 'finish' }))).toEqual(['Nothing to do.']);
        // The phase start marks nothing as finished, and a run without phases is one with the application stopped.
        expect((await run(startOnly, { schema: schema(), phase: 'start' })).filter(notice => notice.includes('marked as finished'))).toEqual([]);
        expect((await run(startOnly)).filter(notice => notice.includes('marked as finished'))).toEqual([]);
    });

    test('on a new database the phase finish installs, as every run does there: no older release is locked out, and nothing says so', async () => {
        await bare();
        const notices = await run(await upgrade(), { schema: schema(), phase: 'finish', install: 'yes' });

        expect(notices.filter(notice => notice.includes('marked as finished'))).toEqual([]);
        expect(notices).toContain('Installed. Every snippet is recorded as included.');
    });

    test('goes on after a finish that failed: the state stays finishing until every finish part ran', async () => {
        await finishedBefore();
        const script = await upgrade();
        await run(script, { schema: schema(), phase: 'start' });
        await exec('alter table t_b drop column old_b');

        const { error, notices } = await runFailing(script, { schema: schema(), phase: 'finish' });

        expect(error).toContain('20260303-0900-b, part drop:');
        expect(done(notices)).toEqual(['20260302-0900-a, part drop: done']);
        expect(await meta('phase')).toEqual([`finishing ${fingerprintOf(script)}`]);

        await exec('alter table t_b add column old_b integer');
        expect(done(await run(script, { schema: schema(), phase: 'finish' }))).toEqual(['20260303-0900-b, part drop: done']);
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(script)}`]);
    });
});

// M7.8-AC-08
describe('A run without a phase on a database with phases', () => {
    test('finishes what is pending and runs the rest, whatever the state is', async () => {
        await finishedBefore();
        const script = await upgrade();
        await run(script, { schema: schema(), phase: 'start' });

        expect(done(await run(script))).toEqual(['20260302-0900-a, part drop: done', '20260303-0900-b, part drop: done']);
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(script)}`]);
    });

    test('has no rule of compatible releases: the application is stopped', async () => {
        await finishedBefore();
        const script = await scriptWith(UPGRADE, { ha: true });

        expect(done(await run(script)).length).toBe(4);
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(script)}`]);
    });
});

// M7.8-AC-11, M7.8-AC-16: an older release reads the keys fingerprint and run, with the check of M9.2.
describe('What the check of an older release reads', () => {
    const read = async () => Object.fromEntries((await rows("select key, value from mig_meta where key in ('fingerprint', 'run')")).map(row => [row.key, row.value]));

    test('stays the fingerprint of its release and a run that is done while start runs, after start, and after a start part failed', async () => {
        await finishedBefore();
        const older = { fingerprint: fingerprintOf(await before()), run: 'done' };
        expect(await read()).toEqual(older);
        // A part of the phase start looks at the two keys while it runs.
        const script = await upgrade({ '20260304-0900-c': ['parts:', '  - look:', '      native:', '        postgresql: create table seen as select key, value from mig_meta where key in (\'fingerprint\', \'run\', \'phase-run\')'] });
        await exec('alter table t_b add column new_b integer');

        await runFailing(script, { schema: schema(), phase: 'start' });
        expect(await read()).toEqual(older);
        // The state of the run of the phase is kept under another key, with the snippet and the part.
        expect(await meta('phase-run')).toEqual(['failed: 20260303-0900-b, part add']);

        await exec('alter table t_b drop column new_b');
        await run(script, { schema: schema(), phase: 'start' });
        expect(await read()).toEqual(older);
        expect(Object.fromEntries((await rows('select key, value from seen')).map(row => [row.key, row.value])))
            .toEqual({ ...older, 'phase-run': 'running: 20260304-0900-c, part look' });
        expect(await meta('phase-run')).toEqual(['done']);
    });

    test('is the fingerprint of the new release from the mark finishing on', async () => {
        await finishedBefore();
        const script = await upgrade();
        await run(script, { schema: schema(), phase: 'start' });
        // The run is lost right after its mark, before the first part.
        const mark = 'select pg_temp.migace_phases()';
        await interrupted(`${script.slice(0, script.indexOf(mark) + mark.length)}\n;\n`, { schema: schema(), phase: 'finish' });

        expect(await meta('phase')).toEqual([`finishing ${fingerprintOf(script)}`]);
        expect((await read()).fingerprint).toBe(fingerprintOf(script));
        expect(await columns('t_a')).toEqual(['id', 'old_a', 'r', 'new_a']);
    });

    test('a run without a phase shows it running and failed, as a script without phases does', async () => {
        await finishedBefore();
        const script = await upgrade();
        await exec('alter table t_b add column new_b integer');

        await runFailing(script);

        expect(await read()).toEqual({ fingerprint: fingerprintOf(await before()), run: 'failed: 20260303-0900-b, part add' });
    });
});

// M7.8-AC-12
describe('The mark finishing', () => {
    // M7.21-AC-07
    test('a script with phases has one statement that takes the mark back, behind a guard and behind a variable that is false for psql', async () => {
        const script = await upgrade();

        expect(script.split('\n')[0]).toBe('-- @migace script format=3');
        expect(script).toContain(['select pg_temp.migace_phases()', ';', 'select pg_temp.migace_marked_now() as migace_guard', '\\gset', '\\if :migace_guard',
            '\\set migace_veto false', '\\if :migace_veto', 'select pg_temp.migace_take_back()', ';', '\\endif', '\\endif', ''].join('\n'));
        // A script without phases has the same format, and nothing to take back.
        const without = await scriptWith(BEFORE);
        expect(without.split('\n')[0]).toBe('-- @migace script format=3');
        expect(without).not.toContain('migace_veto');
    });

    test('can be taken back by the caller of the runner before the first part: the state is started again, and an older release reads its own fingerprint', async () => {
        await finishedBefore();
        const script = await upgrade();
        await run(script, { schema: schema(), phase: 'start' });
        let asked = 0;

        const refused = await launch(script, { schema: schema(), phase: 'finish' }, { always: true, veto: () => { asked++; return Promise.resolve('An older instance is still running.'); } })
            .then(() => undefined, (error: Error) => error.message);

        expect(refused).toBe('An older instance is still running.');
        expect(asked).toBe(1);
        expect(await meta('phase')).toEqual([`started ${fingerprintOf(script)}`]);
        expect(await meta('fingerprint')).toEqual([fingerprintOf(await before())]);
        expect(await meta('fingerprint-before')).toEqual([]);
        expect(await columns('t_a')).toEqual(['id', 'old_a', 'r', 'new_a']);
        expect(await rows('select outcome from mig_run order by id desc limit 1')).toEqual([{ outcome: 'taken back' }]);

        // The same call, and the caller agrees: finish runs.
        const { notices } = await launch(script, { schema: schema(), phase: 'finish' }, { always: true, veto: () => Promise.resolve(undefined) });
        expect(done(notices)).toEqual(['20260302-0900-a, part drop: done', '20260303-0900-b, part drop: done']);
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(script)}`]);
    });

    test('the caller is asked by the run that makes the mark, and by no other: not in start, not without a phase, and not when finish goes on', async () => {
        await finishedBefore();
        const script = await upgrade();
        let asked = 0;
        const veto = () => { asked++; return Promise.resolve('no'); };

        await launch(script, { schema: schema(), phase: 'start' }, { always: true, veto });
        expect(asked).toBe(0);

        // A finish that failed after its mark goes on without a question: its parts have begun.
        await exec('alter table t_b drop column old_b');
        await launch(script, { schema: schema(), phase: 'finish' }, { always: true, veto: () => Promise.resolve(undefined) }).catch(() => undefined);
        expect(await meta('phase')).toEqual([`finishing ${fingerprintOf(script)}`]);
        await exec('alter table t_b add column old_b integer');
        await launch(script, { schema: schema(), phase: 'finish' }, { always: true, veto });
        expect(asked).toBe(0);
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(script)}`]);

        await finishedBefore();
        await launch(script, { schema: schema() }, { always: true, veto });
        expect(asked).toBe(0);
    });
});

// M7.8-AC-09
describe('The first check of a launcher with phases', () => {
    const sent = async (script: string, phase?: string) => (await launch(script, { schema: schema(), ...(phase ? { phase } : {}) })).statements;

    test('in the phase start it sends nothing to a database that is started, finishing or finished at the fingerprint of the script', async () => {
        await finishedBefore();
        const script = await upgrade();
        expect(await sent(script, 'start')).toBeGreaterThan(10);
        expect(await meta('phase')).toEqual([`started ${fingerprintOf(script)}`]);

        expect(await sent(script, 'start')).toBe(0);

        await exec("update mig_meta set value = replace(value, 'started', 'finishing') where key = 'phase'");
        expect(await sent(script, 'start')).toBe(0);
        await exec("update mig_meta set value = replace(value, 'finishing', 'finished') where key = 'phase'");
        expect(await sent(script, 'start')).toBe(0);
    });

    test('in the phase finish and without a phase it sends nothing only to a database that is finished at it', async () => {
        await finishedBefore();
        const script = await upgrade();
        await run(script, { schema: schema(), phase: 'start' });

        expect(await sent(script, 'finish')).toBeGreaterThan(10);
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(script)}`]);
        expect(await sent(script, 'finish')).toBe(0);
        expect(await sent(script)).toBe(0);
        expect(await sent(script, 'start')).toBe(0);

        // Started and not finished: a run without a phase has work left.
        await finishedBefore();
        await run(script, { schema: schema(), phase: 'start' });
        expect(await sent(script)).toBeGreaterThan(10);
    });

    // M7.32-AC-24: the query took the fingerprint from the key of the phases and did not look at the last run.
    test.each(['failed: 20260518-1000-order-status, part link-status', 'running: 20260518-1000-order-status, part link-status', 'no lock: 20260518-1000-order-status, part link-status'])(
        'it sends the script to a database that is finished at it and whose last whole run did not end well (%s)', async state => {
            await finishedBefore();
            const script = await upgrade();
            await run(script, { schema: schema() });
            expect(await sent(script)).toBe(0);
            await exec(`insert into mig_meta (key, value) values ('run', '${state}') on conflict (key) do update set value = excluded.value`);

            expect(await sent(script)).toBeGreaterThan(10);

            await exec("update mig_meta set value = 'done' where key = 'run'");
            expect(await sent(script)).toBe(0);
        });

    // M7.32-AC-24, M7.33-AC-09
    test.each(['start', 'finish', undefined])('it sends the script after a run of one phase that did not end well, whatever the phase of this run is (%s)', async phase => {
        await finishedBefore();
        const script = await upgrade();
        await run(script, { schema: schema() });
        expect(await sent(script, phase)).toBe(0);
        // The phase start of a later release failed: the key of the phases still names this script.
        await exec("insert into mig_meta (key, value) values ('phase-run', 'failed: 20260601-0900-later, part p') on conflict (key) do update set value = excluded.value");

        expect(await sent(script, phase)).toBeGreaterThan(0);

        await exec("update mig_meta set value = 'done' where key = 'phase-run'");
        expect(await sent(script, phase)).toBe(0);
    });

    // M7.33-AC-09
    test('the script of a release without phases is sent to a database on which a later release has started a rolling upgrade', async () => {
        await bookshop(...TABLES);
        const plain = await scriptWith(BEFORE);
        await run(plain);
        expect((await launch(plain, { schema: schema() })).statements).toBe(0);
        // A later release with phases has run its phase start: the key fingerprint still holds the one of the plain script.
        await exec(`insert into mig_meta (key, value) values ('phase', 'started s1:${'0'.repeat(64)}')`);

        const again = await launch(plain, { schema: schema() }).then(result => result.statements, () => 'sent');

        expect(again).not.toBe(0);
    });

    test('the script of a release without phases is not sent to a database that a script with phases finished at its fingerprint', async () => {
        await bookshop(...TABLES);
        const plain = await scriptWith(BEFORE);
        await run(plain);
        await exec(`insert into mig_meta (key, value) values ('phase', 'finished ${fingerprintOf(plain)}')`);

        expect((await launch(plain, { schema: schema() })).statements).toBe(0);
        // Started at it and not finished is no rest for a script that knows no phase.
        await exec("update mig_meta set value = replace(value, 'finished', 'started') where key = 'phase'");
        expect(await launch(plain, { schema: schema() }).then(result => result.statements, () => 'sent')).not.toBe(0);
    });

    test('a database of a script without phases is asked as before, and one that is finished at another release gets the script', async () => {
        await bookshop(...TABLES);
        const plain = await scriptWith(BEFORE);
        await run(plain);
        const script = await scriptWith(UPGRADE, { ha: true, compatible: [fingerprintOf(plain)!] });

        expect(await sent(script, 'start')).toBeGreaterThan(10);
        expect(await sent(script, 'start')).toBe(0);
    });
});

// M7.8, choice 4
describe('Views, functions and triggers in the two phases', () => {
    const TABLE = 'create table t_a (id bigint primary key, old_a integer, r integer);\ncreate table t_b (id bigint primary key, old_b integer);\n';
    const TRIGGER_FUNCTION = 'create function check_row() returns trigger language plpgsql as $$ begin return new; end $$;\n';
    const OLDER = [
        TRIGGER_FUNCTION,
        'create view v_gone as select 1 as n;',
        'create view v_changed as select 1 as n;',
        'create function f_changed() returns integer language sql as $$ select 1 $$;',
        'create trigger trg_start before insert on t_a for each row execute function check_row();',
        'create trigger trg_finish before insert on t_b for each row execute function check_row();',
    ].join('\n');
    const NEWER = [
        TRIGGER_FUNCTION,
        'create view v_changed as select 2 as n;',
        'create function f_changed() returns integer language sql as $$ select 2 $$;',
        'create view v_new as select 3 as n;',
        'create function f_new() returns integer language sql as $$ select 3 $$;',
        'create trigger trg_start before insert or update on t_a for each row execute function check_row();',
        '-- @migace phase finish\ncreate trigger trg_finish before insert or update on t_b for each row execute function check_row();',
    ].join('\n');
    const withObjects = (objects: string, options: object) => scriptWith(BEFORE, { ...options, schemaFolder: folderWith({ '10-tables.sql': TABLE, '20-objects.sql': objects }) });
    const seen = async () => (await rows(`select
        (select n from v_changed) as v_changed, f_changed() as f_changed,
        to_regclass('v_gone') is not null as v_gone, to_regclass('v_new') is not null as v_new, to_regprocedure('f_new()') is not null as f_new,
        (select pg_get_triggerdef(oid) like '%UPDATE%' from pg_trigger where tgname = 'trg_start' and tgrelid = 't_a'::regclass) as trg_start_new,
        (select pg_get_triggerdef(oid) like '%UPDATE%' from pg_trigger where tgname = 'trg_finish' and tgrelid = 't_b'::regclass) as trg_finish_new`))[0];

    test('start creates what is new and replaces a trigger that changed; a view and a function that exist stay, and nothing is dropped. finish does the rest', async () => {
        await bookshop(...TABLES);
        const older = await withObjects(OLDER, { ha: true });
        await run(older);
        const newer = await withObjects(NEWER, { ha: true, compatible: [fingerprintOf(older)!] });

        await run(newer, { schema: schema(), phase: 'start' });

        expect(await seen()).toEqual({ v_changed: 1, f_changed: 1, v_gone: true, v_new: true, f_new: true, trg_start_new: true, trg_finish_new: false });

        await run(newer, { schema: schema(), phase: 'finish' });

        expect(await seen()).toEqual({ v_changed: 2, f_changed: 2, v_gone: false, v_new: true, f_new: true, trg_start_new: true, trg_finish_new: true });
        // A second run of each phase finds nothing to do.
        expect((await run(newer, { schema: schema(), phase: 'finish' })).filter(notice => /: (created|replaced|dropped)$/.test(notice))).toEqual([]);
    });

    // M7.12-AC-12
    test('finish drops what schema/ no longer has before its parts run: a view and a function on a column that a finish part drops do not stop it', async () => {
        const KEPT = 'create view v_kept as select id from t_a;\n';
        const ON_THE_COLUMN = 'create view v_on_old as select old_a from t_a;\ncreate function f_on_old() returns bigint language sql begin atomic select count(old_a) from t_a; end;\n';
        const DROP = { ...BEFORE, '20260302-0900-a': ['parts:', '  - drop:', '      do: alter table t_a drop column old_a', '      phase: finish'] };
        const script = (snippets: Record<string, string[]>, objects: string, options: object) =>
            scriptWith(snippets, { ...options, schemaFolder: folderWith({ '10-tables.sql': TABLE, '20-objects.sql': objects }) });
        await bookshop(...TABLES);
        const older = await script(BEFORE, KEPT + ON_THE_COLUMN, { ha: true });
        await run(older);
        const newer = await script(DROP, KEPT, { ha: true, compatible: [fingerprintOf(older)!] });
        const there = async () => (await rows("select to_regclass('v_on_old') is not null as view, to_regprocedure('f_on_old()') is not null as function"))[0];

        await run(newer, { schema: schema(), phase: 'start' });
        expect(await there()).toEqual({ view: true, function: true });
        const notices = await run(newer, { schema: schema(), phase: 'finish' });

        expect(notices.filter(notice => /: dropped$|: done$|FAILED/.test(notice))).toEqual(['view v_on_old: dropped', 'function f_on_old(): dropped', '20260302-0900-a, part drop: done']);
        expect(await there()).toEqual({ view: false, function: false });
        expect(await columns('t_a')).toEqual(['id', 'r']);
    });

    test('a finish that has nothing left drops nothing before its parts, and a script without any object has no such step', async () => {
        await bookshop(...TABLES);
        const older = await withObjects(OLDER, { ha: true });
        await run(older);
        const newer = await withObjects(NEWER, { ha: true, compatible: [fingerprintOf(older)!] });
        await run(newer, { schema: schema(), phase: 'start' });
        await run(newer, { schema: schema(), phase: 'finish' });

        expect((await run(newer, { schema: schema(), phase: 'finish' })).filter(notice => /: dropped$/.test(notice))).toEqual([]);
        expect(await scriptWith(BEFORE, { ha: true })).not.toContain('select pg_temp.migace_objects_gone(');
        expect(newer).toContain('select pg_temp.migace_objects_gone(');
    });

    test('a run without a phase brings all of them up to date at once, as a script without phases does', async () => {
        await bookshop(...TABLES);
        const older = await withObjects(OLDER, { ha: true });
        await run(older);

        await run(await withObjects(NEWER, { ha: true }));

        expect(await seen()).toEqual({ v_changed: 2, f_changed: 2, v_gone: false, v_new: true, f_new: true, trg_start_new: true, trg_finish_new: true });
    });
});

// Found by deliberate breaks of the code.
// M7.12-AC-07: an action that carries both phases is one part with steps of each
describe('A part with steps of both phases', () => {
    const DROP = {
        ...BEFORE,
        '20260302-0900-a': ['parts:', '  - drop:', '      do: alter table t_a drop column old_a', '  - add:', '      do: alter table t_a add column new_a integer'],
    };
    const script = async () => scriptWith(DROP, { ha: true, compatible: [fingerprintOf(await before())!] });
    const mandatory = async () => (await rows(`select is_nullable from information_schema.columns where table_schema = '${schema()}' and table_name = 't_a' and column_name = 'old_a'`)).map(row => row.is_nullable);
    const stepsDone = async () => (await rows("select part, step, steps from mig_part_run where snippet_name = '20260302-0900-a' and state = 'done' order by id")).map(row => `${row.part} ${row.step}/${row.steps}`);
    const snippetState = async () => (await rows("select state from mig_snippet where name = '20260302-0900-a'")).map(row => row.state);
    const prepared = async () => {
        await finishedBefore();
        await exec('alter table t_a alter column old_a set not null');
    };

    test('runs its start steps in the phase start, with the start parts after it, and its finish steps in the phase finish', async () => {
        await prepared();

        const started = await run(await script(), { schema: schema(), phase: 'start' });

        expect(done(started)).toEqual(['20260302-0900-a, part add: done']);
        expect(await stepsDone()).toEqual(['drop 1/2', 'add 1/1']);
        expect(await columns('t_a')).toEqual(['id', 'old_a', 'r', 'new_a']);
        expect(await mandatory()).toEqual(['YES']);
        expect(await snippetState()).not.toEqual(['done']);

        const finished = await run(await script(), { schema: schema(), phase: 'finish' });

        expect(done(finished)).toEqual(['20260302-0900-a, part drop: done']);
        expect(await stepsDone()).toEqual(['drop 1/2', 'add 1/1', 'drop 2/2']);
        expect(await columns('t_a')).toEqual(['id', 'r', 'new_a']);
        expect(await snippetState()).toEqual(['done']);
    });

    test('runs whole in a run without a phase, and a second run of each phase does nothing', async () => {
        await prepared();

        const all = await run(await script());

        expect(done(all)).toEqual(['20260302-0900-a, part drop: done', '20260302-0900-a, part add: done']);
        expect(await stepsDone()).toEqual(['drop 1/2', 'drop 2/2', 'add 1/1']);
        expect(await columns('t_a')).toEqual(['id', 'r', 'new_a']);
        expect(done(await run(await script(), { schema: schema(), phase: 'start' }))).toEqual([]);
        expect(done(await run(await script(), { schema: schema(), phase: 'finish' }))).toEqual([]);
        expect(await stepsDone()).toHaveLength(3);
    });

    test('goes on at its finish step after a start that was run twice', async () => {
        await prepared();
        await run(await script(), { schema: schema(), phase: 'start' });
        await run(await script(), { schema: schema(), phase: 'start' });

        await run(await script(), { schema: schema(), phase: 'finish' });

        expect(await stepsDone()).toEqual(['drop 1/2', 'add 1/1', 'drop 2/2']);
    });
});

describe('Phases: cases that a break of the code showed', () => {
    test('a database whose last run without phases failed is at no state of an upgrade: start does not run on it', async () => {
        await bookshop(...TABLES);
        const plain = await scriptWith(BEFORE);
        await run(plain);
        // The script before ran again and failed: the fingerprint that the database holds is no state that an application may work on.
        await exec("update mig_meta set value = 'failed: 20260301-0900-r, part p' where key = 'run'");
        const script = await scriptWith(UPGRADE, { ha: true, compatible: [fingerprintOf(plain)!] });

        const { error } = await runFailing(script, { schema: schema(), phase: 'start' });

        expect(error).toContain('The database is at no state of an upgrade: no run of a migration script has ended on it without a failure. The phase start of this script');
        expect(await columns('t_a')).toEqual(['id', 'old_a', 'r']);
    });

    test('the first check of a finish that goes on after its mark sends the script: the fingerprint is that of the script, and the database is not finished', async () => {
        await finishedBefore();
        const script = await upgrade();
        await run(script, { schema: schema(), phase: 'start' });
        const mark = 'select pg_temp.migace_phases()';
        await interrupted(`${script.slice(0, script.indexOf(mark) + mark.length)}\n;\n`, { schema: schema(), phase: 'finish' });
        expect(await meta('fingerprint')).toEqual([fingerprintOf(script)]);

        const { statements } = await launch(script, { schema: schema(), phase: 'finish' });

        expect(statements).toBeGreaterThan(10);
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(script)}`]);
    });
});

// M7.18-AC-09: a release shipped a mistake, and this database is one where it failed
describe('The phase start of a script on a database where the upgrade to another release failed', () => {
    /** The release with the mistake: its second part divides, and a row of the database has a zero there. */
    const MISTAKE = { ...BEFORE, '20260302-0900-a': ['parts:', '  - add:', '      do: alter table t_a add column share integer', '  - fill:', '      do: update t_a set share = 100 / old_a'] };
    /** The repair: the part as it should have been. */
    const REPAIR = { ...BEFORE, '20260302-0900-a': ['parts:', '  - add:', '      do: alter table t_a add column share integer', '  - fill:', '      do: update t_a set share = 100 / old_a where old_a <> 0'] };
    const mistake = async () => scriptWith(MISTAKE, { ha: true, compatible: [fingerprintOf(await before())!] });
    const repair = async (more: Record<string, string[]> = {}) => scriptWith({ ...REPAIR, ...more }, { ha: true, compatible: [fingerprintOf(await before())!, fingerprintOf(await mistake())!] });

    /** A database on which the phase start of the release with the mistake failed at its second part. */
    async function broken(): Promise<void> {
        await finishedBefore();
        await exec('insert into t_a (id, old_a) values (1, 4), (2, 0)');
        expect((await runFailing(await mistake(), { schema: schema(), phase: 'start' })).error).toBe('20260302-0900-a, part fill: division by zero');
    }

    /** The phase start of the release with the mistake, whose session ends when the try of its second part has begun and its statement has not run. */
    async function lostInTheSecondPart(): Promise<void> {
        const lost = await mistake();
        await interrupted(upTo(lost, "select pg_temp.migace_step('UID2', '20260302-0900-a', 'fill'"), { schema: schema(), phase: 'start' });
        expect(await rows("select state from mig_part_run where part = 'fill'")).toEqual([{ state: 'started' }]);
    }

    test('is refused before its first part: the message names the part that failed and when, says that the instances that run go on, and what to do', async () => {
        await broken();
        const [{ failed }] = await rows("select to_char(ended_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as failed from mig_part_run where state = 'failed'");

        const { error, notices } = await runFailing(await repair(), { schema: schema(), phase: 'start' });

        expect(error).toBe(`The upgrade of this database to another release failed and was not repaired: 20260302-0900-a, part fill failed on ${failed} UTC, `
            + `in a run of the script ${fingerprintOf(await mistake())}. A rolling upgrade does not start from what that run left. `
            + 'The instances of the application that run now are not touched and go on. To upgrade this database, stop the application and run this script without a phase.');
        expect(done(notices)).toEqual([]);
        // Question 161 (d): a refusal ran no part, and its last line does not speak of a failed part.
        expect(notices.at(-1)).toBe('Stopped. No part was run.');
        // Nothing of the repair ran, and the database is where the failed run left it.
        expect(await rows('select id, share from t_a order by id')).toEqual([{ id: 1, share: null }, { id: 2, share: null }]);
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(await before())}`]);
    });

    test('is refused again at the next try, and so is the phase finish', async () => {
        await broken();
        await runFailing(await repair(), { schema: schema(), phase: 'start' });

        expect((await runFailing(await repair(), { schema: schema(), phase: 'start' })).error).toContain('20260302-0900-a, part fill failed on ');
        expect((await runFailing(await repair(), { schema: schema(), phase: 'finish' })).error).toContain('stop the application and run this script without a phase.');
    });

    test('names the release of the failed run with its fingerprint, where the script knows the name', async () => {
        await broken();
        const [first, second] = [fingerprintOf(await before())!, fingerprintOf(await mistake())!];
        const script = await scriptWith(REPAIR, { ha: true, compatible: [first, second], compatibleNames: { [first]: '1.4.0', [second]: '1.5.0' } });

        expect((await runFailing(script, { schema: schema(), phase: 'start' })).error).toContain(`in a run of the script 1.5.0 (${second}). `);
    });

    test('gives way to a full run, which goes on at the part that failed, with the text of the repair; the next rolling upgrade is a normal one', async () => {
        await broken();
        await runFailing(await repair(), { schema: schema(), phase: 'start' });

        const notices = await run(await repair(), { schema: schema() });

        expect(done(notices)).toEqual(['20260302-0900-a, part fill: done']);
        expect(await rows('select id, share from t_a order by id')).toEqual([{ id: 1, share: 25 }, { id: 2, share: null }]);
        expect(await meta('phase')).toEqual([`finished ${fingerprintOf(await repair())}`]);
        const next = await scriptWith({ ...REPAIR, '20260304-0900-c': ['parts:', '  - add:', '      do: alter table t_b add column c integer'] },
            { ha: true, compatible: [fingerprintOf(await repair())!] });
        expect(done(await run(next, { schema: schema(), phase: 'start' }))).toEqual(['20260304-0900-c, part add: done']);
    });

    test('runs when an administrator repaired the rows and ran the script of that release to its end', async () => {
        await broken();
        await exec('update t_a set old_a = 1 where old_a = 0');
        await run(await mistake(), { schema: schema(), phase: 'start' });
        await run(await mistake(), { schema: schema(), phase: 'finish' });

        const notices = await run(await repair(), { schema: schema(), phase: 'start' });

        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
    });

    test('runs when the script that failed is this script: a second try of the same phase goes on where the first stopped', async () => {
        await broken();
        await exec('update t_a set old_a = 1 where old_a = 0');

        expect(done(await run(await mistake(), { schema: schema(), phase: 'start' }))).toEqual(['20260302-0900-a, part fill: done']);
    });

    test('runs after a run of another script that was only refused: that run tried no part and left nothing', async () => {
        await finishedBefore();
        // A script that does not know the release of this database: its phase start is refused.
        const stranger = await scriptWith(MISTAKE, { ha: true, compatible: [`s1:${'0'.repeat(64)}`] });
        const meta = () => rows("select key, value from mig_meta where key <> 'migrated-at' order by key");
        const was = await meta();
        expect((await runFailing(stranger, { schema: schema(), phase: 'start' })).error).toContain('runs on a database that is finished at a release which the script names as compatible');
        // M7.32-AC-01, M7.32-AC-02: a refusal is a run with an outcome of its own, and it leaves the meta table as it was.
        expect(await rows("select outcome from mig_run where outcome in ('failed', 'refused')")).toEqual([{ outcome: 'refused' }]);
        expect(await meta()).toEqual(was);

        const notices = await run(await repair(), { schema: schema(), phase: 'start' });

        expect(done(notices)).toEqual(['20260302-0900-a, part add: done', '20260302-0900-a, part fill: done']);
    });

    // M7.19-AC-10
    test('goes on at the part where the run of the other script ended without a word: a lost session breaks no installation', async () => {
        await finishedBefore();
        await exec('insert into t_a (id, old_a) values (1, 4)');
        await lostInTheSecondPart();

        const notices = await run(await repair(), { schema: schema(), phase: 'start' });

        expect(notices[0]).toBe('The run before this one ended without a word: its session was lost, its process was stopped, or it failed where it could record nothing. This run goes on where it stopped.');
        expect(done(notices)).toEqual(['20260302-0900-a, part fill: done']);
        expect(await rows('select outcome from mig_run order by id desc limit 2')).toEqual([{ outcome: 'done' }, { outcome: 'interrupted' }]);
        expect(await rows("select event, message from mig_log where event = 'run before did not end'")).toHaveLength(1);
    });

    // M7.19-AC-11
    test('is refused for a part whose statement the database refused, whatever the error: of the data, of an object that is missing', async () => {
        await finishedBefore();
        const missing = await scriptWith({ ...BEFORE, '20260302-0900-a': ['parts:', '  - fill:', '      native:', '        postgresql: update no_such_table set a = 1'] },
            { ha: true, compatible: [fingerprintOf(await before())!] });
        expect((await runFailing(missing, { schema: schema(), phase: 'start' })).error).toContain('no_such_table');
        expect(await rows("select error_code from mig_part_run where state = 'failed'")).toEqual([{ error_code: '42P01' }]);

        const { error } = await runFailing(await repair(), { schema: schema(), phase: 'start' });

        expect(error).toMatch(/^The upgrade of this database to another release failed and was not repaired: 20260302-0900-a, part fill failed on /);
    });

    // M7.19-AC-10, M7.19-AC-11
    test('is not refused after a run of the other script that gave up at a lock: the ledger has the kind, and the code of the error', async () => {
        await finishedBefore();
        await exec('insert into t_a (id, old_a) values (1, 4)');
        // PGlite has one session, so the lock is played: the try of the part is recorded as the script records a try that got no lock.
        await lostInTheSecondPart();
        await exec("update mig_part_run set state = 'failed', error_code = '55P03', error_message = 'no lock within 5s in 2 tries', ended_at = clock_timestamp() where part = 'fill'");
        await exec("update mig_run set outcome = 'gave up at a lock', ended_at = clock_timestamp() where outcome = 'running'");

        const notices = await run(await repair(), { schema: schema(), phase: 'start' });

        expect(done(notices)).toEqual(['20260302-0900-a, part fill: done']);
    });
});

