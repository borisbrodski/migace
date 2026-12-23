import { describe, expect, test } from 'vitest';
import { writeScript } from '@openbrod/migace-postgresql';
import { projectWith } from '../plan/project-folder.js';
import { createScriptDatabase, planOf } from './support.js';

const { bare, bookshop, run, runFailing, rows, model } = createScriptDatabase();

const OLD = { '20250301-0900-old': ['parts:', '  - a:', '      do: alter table customer add column a integer'] };
const NEW = { '20260302-0900-new': ['uid: UID9', 'parts:', '  - b:', '      do: alter table customer add column b integer'] };
const columns = async () => (await model()).tables.find(table => table.name === 'customer')!.columns.map(column => column.name).filter(name => name === 'a' || name === 'b');

/** The script of the snippet `new`, with the snippet `old` and one more as archived. */
async function archivedScript(): Promise<string> {
    const plan = await planOf(projectWith(NEW));
    return writeScript({ ...plan, archived: [{ uid: 'UID1', name: '20250301-0900-old' }, { uid: 'UID0', name: '20240101-0900-older' }] });
}

describe('A script of a project with archived snippets', () => {
    // M7.3-AC-05
    test('has no statement of an archived snippet, and names every one of them once', async () => {
        const script = await archivedScript();

        expect(script).not.toContain('add column a');
        expect(script.match(/UID1/g)).toHaveLength(1);
        expect(script).toContain("select pg_temp.migace_archived(array['UID1', 'UID0']::text[], array['20250301-0900-old', '20240101-0900-older']::text[], 'one that still has this snippet')");
    });

    test('of a project without an archive is the script of before', async () => {
        const plan = await planOf(projectWith(NEW));

        expect(writeScript(plan)).not.toContain('migace_archived(array');
        expect(writeScript({ ...plan, archived: [] })).toBe(writeScript(plan));
    });

    // M7.3-AC-06
    test('stops before the first part on a database whose ledger lacks an archived snippet, changes nothing, and names the first one that is missing', async () => {
        await bookshop();

        const { error, notices } = await runFailing(await archivedScript());

        // M7.12-AC-11: the message says what to do.
        expect(error).toBe('This database is older than the oldest version that this version of the application can upgrade: its ledger does not have the snippet 20250301-0900-old, which is archived. '
            + 'Install an older version of the application first, one that still has this snippet, and upgrade the database with it. Then install this version again.');
        expect(notices).toEqual([`FAILED: ${error}`, 'Stopped. Nothing after the failed part was run.']);
        expect(await columns()).toEqual([]);
        expect(await rows('select count(*)::integer as parts from mig_part_run')).toEqual([{ parts: 0 }]);
        expect(await rows("select event, message from mig_log where event = 'failed'")).toEqual([{ event: 'failed', message: error }]);
    });

    // M7.12-AC-11
    test('names the release to install first, where the plan knows the oldest release that has every archived snippet', async () => {
        await bookshop();
        const plan = await planOf(projectWith(NEW));
        const archived = [{ uid: 'UID1', name: '20250301-0900-old' }];
        const advice = async (oldestReleases: string[]) => (await runFailing(writeScript({ ...plan, archived, oldestReleases }))).error.split('which is archived. ')[1];

        expect(await advice(['1.2.1'])).toBe('Install an older version of the application first, the release 1.2.1, and upgrade the database with it. Then install this version again.');
        expect(await advice(['1.1.1', "1.2.0's"])).toBe("Install an older version of the application first, the release 1.1.1 or 1.2.0's, and upgrade the database with it. Then install this version again.");
        expect(await advice([])).toContain('one that still has this snippet');
        // Without archived snippets the script has no such stop, and no name of a release.
        expect(writeScript({ ...plan, oldestReleases: ['1.2.1'] })).toBe(writeScript(plan));
    });

    // M7.3-AC-06
    test('names the snippet that is missing when the ledger has another archived one', async () => {
        await bookshop();
        await run(writeScript(await planOf(projectWith(OLD))));

        const { error } = await runFailing(await archivedScript());

        expect(error).toContain('does not have the snippet 20240101-0900-older, which is archived.');
        expect(await columns()).toEqual(['a']);
    });

    // M7.3-AC-04
    test('runs on a database that has run every archived snippet', async () => {
        await bookshop();
        const older = { '20240101-0900-older': ['uid: UID0', 'parts:', '  - p:', '      do: delete from customer where id < 0'] };
        await run(writeScript(await planOf(projectWith({ ...OLD, ...older }))));

        const notices = await run(await archivedScript());

        expect(notices).toEqual(['20260302-0900-new, part b: done', 'Done: 1 steps ran.']);
        expect(await columns()).toEqual(['a', 'b']);
        expect(await rows('select uid, state from mig_snippet order by uid')).toEqual([{ uid: 'UID0', state: 'done' }, { uid: 'UID1', state: 'done' }, { uid: 'UID9', state: 'done' }]);
    });

    test('refuses a database in which an archived snippet failed half way', async () => {
        await bookshop();
        const failing = { '20250301-0900-old': ['parts:', '  - a:', '      do: alter table customer add column a integer', '  - again:', '      do: alter table customer add column a integer'] };
        await runFailing(writeScript(await planOf(projectWith(failing))));
        expect(await rows("select state from mig_snippet where uid = 'UID1'")).toEqual([{ state: 'failed' }]);

        const { error } = await runFailing(await archivedScript());

        expect(error).toContain('does not have the snippet 20250301-0900-old, which is archived.');
    });

    // M7.3-AC-07
    test('records the archived snippets as included when it installs on an empty database, like the active ones', async () => {
        await bare();

        await run(await archivedScript());

        expect(await rows('select uid, name, state from mig_snippet order by uid')).toEqual([
            { uid: 'UID0', name: '20240101-0900-older', state: 'included' },
            { uid: 'UID1', name: '20250301-0900-old', state: 'included' },
            { uid: 'UID9', name: '20260302-0900-new', state: 'included' },
        ]);
    });

    // M7.3-AC-07: a database that was installed with them runs a later script
    test('runs on a database that was installed with the archived snippets', async () => {
        await bare();
        await run(await archivedScript());

        expect((await run(await archivedScript())).at(-1)).toBe('Nothing to do.');
    });
});
