import { describe, expect, test } from 'vitest';
import { describeScript, fingerprintOf, FURTHER_CODE, REFUSALS, type ScriptFailed, writeScript } from '@openbrod/migace-postgresql';
import { folderWith, projectWith } from '../plan/project-folder.js';
import { createScriptDatabase, planOf, scriptWith } from './support.js';
import type { CompileOptions } from '../../generators/postgresql/plan.js';

const { bare, bookshop, exec, run, runFailing, rows, model, schema } = createScriptDatabase();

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
    test('has no statement of an archived snippet, and names every one of them twice: where it asks the ledger for them, and among the snippets it ever had', async () => {
        const script = await archivedScript();

        expect(script).not.toContain('add column a');
        expect(script.match(/UID1/g)).toHaveLength(2);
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
        expect(notices).toEqual([`FAILED: ${error}`, 'Stopped. No part was run.']);
        expect(await columns()).toEqual([]);
        expect(await rows('select count(*)::integer as parts from mig_part_run')).toEqual([{ parts: 0 }]);
        // M7.32-AC-01: a refusal is no failure. The log has it under a word of its own.
        expect(await rows("select event, message from mig_log where event in ('failed', 'refused')")).toEqual([{ event: 'refused', message: error }]);
    });

    // M7.40-AC-11: found by the tester on 1 January 2027. A dry run said "1 part would run" on a database that the run refuses.
    test('a dry run on a database that is too old ends as the run would, with the same words, says of no part that it would run, and writes nothing', async () => {
        await bookshop();
        const script = await archivedScript();
        const ledger = () => rows('select (select count(*) from mig_run)::integer as runs, (select count(*) from mig_log)::integer as lines, (select count(*) from mig_snippet)::integer as snippets');
        const was = await ledger();

        const dry = await runFailing(script, { schema: schema(), dry_run: 'yes' });

        expect(dry.error).toContain('its ledger does not have the snippet 20250301-0900-old, which is archived.');
        expect(dry.notices.filter(notice => notice.includes('would run'))).toEqual([]);
        expect(await ledger()).toEqual(was);
        expect(dry.error).toBe((await runFailing(script)).error);
    });

    test('a dry run on a schema that has tables and no ledger ends as the run would, and one on an empty schema says what an install would do', async () => {
        await bare();
        await exec('create table customer (id bigint primary key)');
        const script = await archivedScript();

        const dry = await runFailing(script, { schema: schema(), dry_run: 'yes' });
        expect(dry.error).toBe((await runFailing(script)).error);

        await bare();
        const install = await run(script, { schema: schema(), dry_run: 'yes', install: 'yes' });
        expect(install.join('\n')).not.toContain('FAILED');
    });

    test('a dry run on a database that has the archived snippets says what would run, as before', async () => {
        await bookshop();
        await run(writeScript({ ...await planOf(projectWith(OLD)), archived: [{ uid: 'UID0', name: '20240101-0900-older' }] }).replace(/select pg_temp\.migace_archived\([^\n]*\n/, ''));
        await exec("insert into mig_snippet (uid, name, state, updated_at) values ('UID0', '20240101-0900-older', 'done', now())");

        expect(await run(await archivedScript(), { schema: schema(), dry_run: 'yes' })).toContain('20260302-0900-new, part b: would run');
    });

    // M7.40-AC-10: the tester's story of 1 January 2027. A part of the old snippet is left out by its condition; the script of that
    // release is sent twice, as psql does without asking; then the snippet is archived, and the next release found the database too old.
    test('runs on a database that got the script of the release before twice, where a part of the archived snippet was left out by its condition', async () => {
        await bookshop();
        const before = writeScript(await planOf(projectWith({ '20250301-0900-old': [...OLD['20250301-0900-old'],
            '  - odd-names:', "      when: exists (select 1 from customer where name = 'odd')", "      do: update customer set name = 'even' where name = 'odd'"] })));
        await run(before);
        await run(before);
        expect(await rows("select state from mig_snippet where uid = 'UID1'")).toEqual([{ state: 'skipped' }]);

        await run(writeScript({ ...await planOf(projectWith(NEW)), archived: [{ uid: 'UID1', name: '20250301-0900-old' }] }));

        expect(await columns()).toEqual(['a', 'b']);
    });

    // M7.32-AC-01: the refusal wrote "failed" under the key run, and the installed application could not start any more.
    test('a refusal because the database is too old leaves the meta table as it was, and the run has the outcome refused, not failed', async () => {
        await bookshop();
        // The database is at a release: the script of that release has run and has left its marks.
        await run(writeScript(await planOf(projectWith(OLD))));
        const meta = () => rows("select key, value from mig_meta where key not in ('migrated-at') order by key");
        const was = await meta();
        expect(was).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'run', value: 'done' })]));
        // Found by the test on a server: the refused run recorded the snippets of its script, the new one as pending.
        const snippets = () => rows('select uid, name, state, updated_at from mig_snippet order by uid');
        const recorded = await snippets();

        // A later release, which has archived a snippet that this database never ran.
        const plan = await planOf(projectWith({ ...OLD, ...NEW }));
        const { error } = await runFailing(writeScript({ ...plan, archived: [{ uid: 'UID0', name: '20240101-0900-older' }] }));

        expect(error).toContain('This database is older than the oldest version');
        expect(await meta()).toEqual(was);
        expect(await snippets()).toEqual(recorded);
        expect(await rows('select outcome from mig_run order by id desc limit 1')).toEqual([{ outcome: 'refused' }]);
        expect(await rows("select message from mig_log where event = 'run ended' order by id desc limit 1")).toEqual([{ message: 'refused' }]);
        expect(await rows("select count(*)::integer as failed from mig_run where outcome = 'failed'")).toEqual([{ failed: 0 }]);
        // The script of the release that the database is at still finds nothing to do, and a later script that fits runs.
        expect((await run(writeScript(await planOf(projectWith(OLD))))).at(-1)).toBe('Nothing to do.');
        expect((await run(writeScript(await planOf(projectWith({ ...OLD, ...NEW }))))).at(-1)).toBe('Done: 1 step ran.');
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

        expect(notices).toEqual(['20260302-0900-new, part b: done', 'Done: 1 step ran.']);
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

const TABLES = 'create table customer (id bigint primary key, name varchar(100));\n';
const VIEWS_BEFORE = 'create view v_top_customers as select id from customer;\n';
const VIEWS_AFTER = 'create view v_top_customers as select id, name from customer;\ncreate view v_new_in_this_release as select name from customer;\n';
const FIRST = { '20260301-0900-first': ['uid: UIDA', 'parts:', '  - p:', '      do: alter table customer add column seen integer'] };
const SECOND = { '20260302-0900-second': ['uid: UIDB', 'parts:', '  - q:', '      do: alter table customer add column seen_again integer'] };
const withSeen = TABLES.replace('name varchar(100)', 'name varchar(100), seen integer');
const LEDGER = ['mig_meta', 'mig_run', 'mig_snippet', 'mig_part_run', 'mig_log', 'mig_object', 'mig_batch'];
/** Everything that a run could change: the tables of the ledger row by row, and the views of the schema with their definitions. */
const everything = async () => ({
    ledger: Object.fromEntries(await Promise.all(LEDGER.map(async table => [table, await rows(`select * from ${table} order by 1, 2`)]))),
    views: await rows("select c.relname as view, pg_get_viewdef(c.oid) as definition from pg_class c where c.relnamespace = current_schema()::regnamespace and c.relkind = 'v' order by 1"),
});

/** Release 1.4.0 and release 1.5.0 of one project, which differ in the views of schema/ and in nothing else. */
async function twoReleases(options: CompileOptions = {}): Promise<{ older: string, newer: string }> {
    const plain = await scriptWith(FIRST, { ...options, schemaFolder: folderWith({ '10-tables.sql': withSeen, '20-views.sql': VIEWS_BEFORE }) });
    const older = describeScript(plain, { release: '1.4.0' });
    const newer = describeScript(await scriptWith(FIRST, { ...options, compatible: [fingerprintOf(plain)!], schemaFolder: folderWith({ '10-tables.sql': withSeen, '20-views.sql': VIEWS_AFTER }) }),
        { release: '1.5.0', releases: [{ release: '1.4.0', fingerprint: fingerprintOf(plain)! }] });
    return { older, newer };
}

/** The failure of a run in the schema of the test, with the code that the database gave it. */
async function failureOf(script: string, parameters: Record<string, string> = {}): Promise<ScriptFailed> {
    try {
        await run(script, { schema: schema(), ...parameters });
    } catch (error) {
        return error as ScriptFailed;
    }
    throw new Error('The script did not fail.');
}

// M7.38-AC-07, M7.40-AC-12: found by the tester on 1 January 2027. The script of a bookshop, sent to the database of a toy shop
// that was at a release and had run no snippet yet, said "Nothing to do", and the toy shop did not start any more.
describe('A script on a database of another history', () => {
    const toys = { '10-tables.sql': 'create table toy (id bigint primary key);\n' };
    const books = { '10-tables.sql': 'create table book (id bigint primary key);\n' };
    const scriptOfAProduct = async (files: Record<string, string>, about: Parameters<typeof describeScript>[1], snippets: Record<string, string[]> = {}) =>
        describeScript(await scriptWith(snippets, { schemaFolder: folderWith(files) }), about);
    const SHELF = { '20270101-1049-shelf': ['uid: UIDS', 'parts:', '  - add:', '      do: create table shelf (id bigint primary key)'] };
    /** A database at the release 9.0.0 of the toy shop, which has run no snippet. */
    const toyShop = async (about: Parameters<typeof describeScript>[1] = { release: '9.0.0' }) => {
        const own = await scriptOfAProduct(toys, about);
        await bare();
        await run(own);
        return own;
    };

    test('is refused where the script knows no release of the database and the database names none of the script: nothing is changed or stored, and no part runs', async () => {
        const own = await toyShop();
        const before = await everything();
        const [{ today }] = await rows("select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD') as today");
        const stranger = await scriptOfAProduct(books, { release: '1.1.0', releases: [{ release: '1.0.0', fingerprint: 's1:0000000000000000000000000000000000000000000000000000000000000000' }] }, SHELF);

        const failure = await failureOf(stranger);

        expect(failure.message).toBe(`This database is at release 9.0.0 (${fingerprintOf(own)}), migrated on ${today}. This script is release 1.1.0 (${fingerprintOf(stranger)}). `
            + 'The histories of the two do not meet: the script knows no release 9.0.0, and the database does not name release 1.1.0 among the releases before its own. '
            + 'So this is the database of another product, or of a line of releases that this script does not come from. This run changed nothing. Send the script to the database that it belongs to.');
        expect(failure.code).not.toBe(FURTHER_CODE);
        expect(await everything()).toEqual(before);
        expect((await model()).tables.map(table => table.name)).toEqual(['toy']);
    });

    test('is refused also for a first release, which knows no release before its own, and for a dry run', async () => {
        await toyShop();
        const stranger = await scriptOfAProduct(books, { release: '1.0.0' });

        expect((await failureOf(stranger)).message).toContain('The histories of the two do not meet: the script knows no release 9.0.0');
        expect((await failureOf(stranger, { dry_run: 'yes' })).message).toContain('The histories of the two do not meet');
    });

    test.each([
        ['the script names the release of the database among those before its own, by its fingerprint', (own: string) => ({ release: '9.1.0', releases: [{ release: '9.0.0', fingerprint: fingerprintOf(own)! }] })],
        ['the script names it by the name of the release, with another fingerprint, as after a build with another version of MIG-Ace', () => ({ release: '9.1.0', releases: [{ release: '9.0.0', fingerprint: 's1:1111111111111111111111111111111111111111111111111111111111111111' }] })],
        ['the script is the same release built again', () => ({ release: '9.0.0', built: '2027-01-01T10:00:00Z' })],
        ['the script is a build after the release of the database', (own: string) => ({ release: 'after 9.0.0', releases: [{ release: '9.0.0', fingerprint: fingerprintOf(own)! }] })],
        ['the script is a build after the release of the database and names no release, as where the release file has no fingerprint', () => ({ release: 'after 9.0.0' })],
        ['the script says nothing about releases, as in a project without release files', () => ({})],
    ])('runs where the histories meet or nobody can tell: %s', async (_, about) => {
        const own = await toyShop();
        const next = await scriptOfAProduct(toys, about(own), SHELF);

        expect(await run(next)).toContain('20270101-1049-shelf, part add: done');
    });

    test('runs on a database that is at a build without a release, which names no history', async () => {
        await toyShop({});

        expect(await run(await scriptOfAProduct(toys, { release: '1.0.0' }, SHELF))).toContain('20270101-1049-shelf, part add: done');
    });

    test('a database that names another product is refused with both names, whatever the releases say; the name of the product is stored by a run that ends well', async () => {
        const own = await toyShop({ release: '9.0.0', name: 'toyshop' });
        expect(await rows("select value from mig_meta where key = 'name'")).toEqual([{ value: 'toyshop' }]);
        const before = await everything();
        const stranger = await scriptOfAProduct(books, { release: '9.1.0', name: 'bookshop', releases: [{ release: '9.0.0', fingerprint: fingerprintOf(own)! }] }, SHELF);

        const failure = await failureOf(stranger);

        expect(failure.message).toContain(`This database belongs to toyshop: it is at release 9.0.0 (${fingerprintOf(own)})`);
        expect(failure.message).toContain(`This script is release 9.1.0 (${fingerprintOf(stranger)}) of bookshop. This run changed nothing. Send the script to the database of bookshop.`);
        expect(await everything()).toEqual(before);
    });

    test('a script without a name leaves the name of the database, and a database without a name takes the one of the script', async () => {
        const own = await toyShop({ release: '9.0.0', name: 'toyshop' });
        await run(await scriptOfAProduct(toys, { release: '9.1.0', releases: [{ release: '9.0.0', fingerprint: fingerprintOf(own)! }] }, SHELF));
        expect(await rows("select value from mig_meta where key = 'name'")).toEqual([{ value: 'toyshop' }]);

        const unnamed = await toyShop();
        await run(await scriptOfAProduct(toys, { release: '9.1.0', name: 'toyshop', releases: [{ release: '9.0.0', fingerprint: fingerprintOf(unnamed)! }] }, SHELF));
        expect(await rows("select value from mig_meta where key = 'name'")).toEqual([{ value: 'toyshop' }]);
    });

    test('the name is no part of the fingerprint: a project that gets a name or another one has the script that it had', async () => {
        const plain = await scriptOfAProduct(toys, { release: '9.0.0' });

        expect(fingerprintOf(await scriptOfAProduct(toys, { release: '9.0.0', name: 'toyshop' }))).toBe(fingerprintOf(plain));
        expect(describeScript(plain, { release: '9.0.0', name: 'toyshop' })).toContain('\n-- @migace name toyshop\n');
    });
});

describe('A script on a database that has been further than it', () => {
    // M7.31-AC-01, M7.31-AC-02
    test('changes nothing and stores nothing where the database names the fingerprint of the script among the releases before its own: no view is replaced or dropped', async () => {
        const { older, newer } = await twoReleases();
        await bare();
        await run(newer);
        const before = await everything();

        const { error, notices } = await runFailing(older, { schema: schema() });

        expect(await everything()).toEqual(before);
        expect(notices).toEqual([]);
        expect(error).toContain('which is older');
    });

    // M7.31-AC-01
    test('names both releases with their fingerprints, says which is older and what to do, and ends with an error code of its own', async () => {
        const { older, newer } = await twoReleases();
        await bare();
        await run(newer);
        const [{ today }] = await rows("select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD') as today");

        const failure = await failureOf(older);

        expect(failure.message).toBe(`This database is at release 1.5.0 (${fingerprintOf(newer)}), migrated on ${today}. This script is release 1.4.0 (${fingerprintOf(older)}), which is older. `
            + 'Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.');
        expect(failure.code).toBe(FURTHER_CODE);
    });

    // M7.31-AC-01: "names the release or the fingerprint of this script"
    test('is refused too where the database names its release with another fingerprint: another build of the same version', async () => {
        const { older, newer } = await twoReleases();
        await bare();
        await run(describeScript(newer, { release: '1.5.0', releases: [{ release: '1.4.0', fingerprint: `s1:${'b'.repeat(64)}` }] }));

        const failure = await failureOf(older);

        expect(failure.code).toBe(FURTHER_CODE);
        expect(failure.message).toContain(`This script is release 1.4.0 (${fingerprintOf(older)}), which is older.`);
    });

    test('a script that no release has, and a database that a build between two releases left, are called a build after a release', async () => {
        const { older, newer } = await twoReleases();
        await bare();
        await run(describeScript(newer, { release: 'after 1.4.0', releases: [{ release: '1.4.0', fingerprint: fingerprintOf(older)! }] }));

        const failure = await failureOf(describeScript(older, {}));

        expect(failure.message).toContain(`This database is at a build after release 1.4.0 (${fingerprintOf(newer)}), migrated on `);
        expect(failure.message).toContain(`This script is release 1.4.0 (${fingerprintOf(older)}), which is older.`);
    });

    test('the script whose fingerprint the database holds runs, also where the database names that fingerprint among the releases before: a release without a change of the schema', async () => {
        const { older } = await twoReleases();
        await bare();
        await run(describeScript(older, { release: '1.4.1', releases: [{ release: '1.4.0', fingerprint: fingerprintOf(older)! }] }));

        expect(await run(older, { schema: schema() })).toContain('Nothing to do.');
    });

    test('a script that names the fingerprint of the database among the releases before its own is the newer one and runs: a release that took a change of a view back has the script of the release before the change', async () => {
        const { older, newer } = await twoReleases();
        await bare();
        await run(older);
        await run(newer, { schema: schema() });
        const again = describeScript(older, { release: '1.6.0', releases: [{ release: '1.4.0', fingerprint: fingerprintOf(older)! }, { release: '1.5.0', fingerprint: fingerprintOf(newer)! }] });

        expect(await run(again, { schema: schema() })).toContain('view v_new_in_this_release: dropped');
        expect(await rows("select value from mig_meta where key = 'release'")).toEqual([{ value: '1.6.0' }]);
    });

    // M7.39-AC-19, M7.38-AC-06: found by the review with the bookshop as it is on a database of a later release.
    describe('a build after a release, on a database of a release that it does not know', () => {
        const OTHER = `s1:${'b'.repeat(64)}`;
        /** The database at release 1.5.0, which names 1.4.0 before it; and a build after 1.4.0 that differs from it in a view, as a build of a developer does. */
        async function laterRelease(): Promise<{ build: string, newer: string }> {
            const { older, newer } = await twoReleases();
            await bare();
            const released = describeScript(newer, { release: '1.5.0', releases: [{ release: '1.4.0', fingerprint: OTHER }] });
            await run(released);
            return { build: describeScript(older, { release: 'after 1.4.0', releases: [{ release: '1.4.0', fingerprint: OTHER }] }), newer: released };
        }

        test('is refused where the database names the newest release of the build among the releases before its own: nothing changes, and both releases are named', async () => {
            const { build, newer } = await laterRelease();
            const before = await everything();
            const [{ today }] = await rows("select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD') as today");

            const failure = await failureOf(build);

            expect(failure.message).toBe(`This database is at release 1.5.0 (${fingerprintOf(newer)}), migrated on ${today}. This script is a build after release 1.4.0 (${fingerprintOf(build)}), `
                + 'which does not know release 1.5.0: the database names 1.4.0 among the releases before its own, so this build is older, or of a branch that does not have release 1.5.0. '
                + 'Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.');
            expect(failure.code).toBe(FURTHER_CODE);
            expect(await everything()).toEqual(before);
        });

        test('is refused as a dry run too', async () => {
            const { build } = await laterRelease();

            expect((await failureOf(build, { dry_run: 'yes' })).code).toBe(FURTHER_CODE);
        });

        // Release files of two lines can give a build such a list: the newest release by the order of the files is not the last one by time.
        test.each([
            ['by its fingerprint', (newer: string) => [{ release: '1.4.0', fingerprint: OTHER }, { release: '1.4.5', fingerprint: fingerprintOf(newer)! }]],
            ['by its name, with the fingerprint of another build of that version', () => [{ release: '1.4.0', fingerprint: OTHER }, { release: '1.5.0', fingerprint: `s1:${'c'.repeat(64)}` }]],
        ])('runs where it knows the release of the database %s', async (_, releases) => {
            const { build, newer } = await laterRelease();
            const knowing = describeScript(build, { release: 'after 1.4.0', releases: releases(newer) });

            await run(knowing, { schema: schema() });

            expect(await rows("select value from mig_meta where key = 'fingerprint'")).toEqual([{ value: fingerprintOf(knowing) }]);
        });

        test('runs on a database that a build left which is no release: two builds are told apart by their history, not by the release files', async () => {
            const { older, newer } = await twoReleases();
            await bare();
            const releases = [{ release: '1.4.0', fingerprint: OTHER }];
            await run(describeScript(newer, { release: 'after 1.4.0', releases }));

            await run(describeScript(older, { release: 'after 1.4.0', releases }), { schema: schema() });

            expect(await rows("select value from mig_meta where key = 'fingerprint'")).toEqual([{ value: fingerprintOf(older) }]);
        });

        // M7.38-AC-07: until then such a build ran, because nothing said which of the two is older. Neither knows the other, so it is refused.
        test('is refused as another history where the database names another release than the newest of the build, and the build does not know the release of the database', async () => {
            const { build } = await laterRelease();

            const failure = await failureOf(describeScript(build, { release: 'after 1.4.1', releases: [{ release: '1.4.1', fingerprint: OTHER }] }));

            expect(failure.message).toContain('The histories of the two do not meet: the script knows no release 1.5.0, and the database does not name a build after release 1.4.1 among the releases before its own.');
            expect(failure.code).not.toBe(FURTHER_CODE);
            expect(await rows("select value from mig_meta where key = 'release'")).toEqual([{ value: '1.5.0' }]);
        });
    });

    // M7.31-AC-01
    test('carries the uid of every snippet it ever had, the archived ones too', async () => {
        const plan = await planOf(projectWith({ ...FIRST, ...SECOND }));

        expect(writeScript({ ...plan, archived: [{ uid: 'UID0', name: '20240101-0900-older' }] })).toContain("v_uids text[] := array['UIDA', 'UIDB', 'UID0']::text[];");
        expect(writeScript({ ...plan, snippets: [] })).toContain('v_uids text[] := array[]::text[];');
    });

    // M7.31-AC-01
    test('changes nothing where the ledger has a part done whose snippet the script does not know, names the snippet, and says how that happens', async () => {
        await bookshop();
        const newer = await scriptWith({ ...FIRST, ...SECOND });
        await run(newer);
        const before = await everything();
        const [{ today }] = await rows("select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD') as today");
        const older = await scriptWith(FIRST);

        const failure = await failureOf(older);

        expect(failure.message).toBe(`This database is at a build without a release (${fingerprintOf(newer)}), migrated on ${today}. This script is a build without a release (${fingerprintOf(older)}). `
            + 'This database has run the snippet 20260302-0900-second, which this script does not have. '
            + 'That happens when a later build than this one migrated the database, or when a release of another branch was installed that was not merged into this one. '
            + 'Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.');
        expect(failure.code).toBe(FURTHER_CODE);
        expect(await everything()).toEqual(before);
    });

    test('is refused on a database that was installed with a snippet that it does not know', async () => {
        await bare();
        await run(await scriptWith({ ...FIRST, ...SECOND }));

        const failure = await failureOf(await scriptWith(FIRST));

        expect(failure.code).toBe(FURTHER_CODE);
        expect(failure.message).toContain('This database has run the snippet 20260302-0900-second, which this script does not have.');
    });

    test('knows its archived snippets: a database that has run them is no further', async () => {
        await bookshop();
        await run(await scriptWith({ ...FIRST, ...SECOND }));
        const plan = await planOf(projectWith(SECOND));

        expect(await run(writeScript({ ...plan, archived: [{ uid: 'UIDA', name: '20260301-0900-first' }] }), { schema: schema() })).toEqual(['20260302-0900-second, part q: already done', 'Nothing to do.']);
    });

    // M7.31-AC-02
    test.each(['start', 'finish'])('the phase %s of a script with phases is refused the same way, before the rules of the phases are asked', async phase => {
        const { older, newer } = await twoReleases({ ha: true });
        await bare();
        await run(newer);
        const before = await everything();

        const failure = await failureOf(older, { phase });

        expect(failure.code).toBe(FURTHER_CODE);
        expect(failure.message).toContain(`This script is release 1.4.0 (${fingerprintOf(older)}), which is older.`);
        expect(await everything()).toEqual(before);
    });

    // M7.31-AC-02, M7.31-AC-04
    test.each(['all', 'start', 'finish'])('a run with the phase %s is refused on a database on which a later release has started an upgrade from the release of the script, and it says that its application still works there', async phase => {
        const { older, newer } = await twoReleases({ ha: true });
        await bare();
        await run(older);
        await run(newer, { schema: schema(), phase: 'start' });
        const before = await everything();
        expect(before.views.map(each => each.view)).toEqual(['v_new_in_this_release', 'v_top_customers']);
        const [{ today }] = await rows("select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD') as today");

        const failure = await failureOf(older, { phase });

        expect(failure.code).toBe(FURTHER_CODE);
        expect(failure.message).toBe(`This database is at release 1.4.0 (${fingerprintOf(older)}), migrated on ${today}. An upgrade to a later release has started on it: ${fingerprintOf(newer)}. `
            + `This script is release 1.4.0 (${fingerprintOf(older)}), the one that the upgrade started from, which is older. This run changed nothing: MIG-Ace has no way back to an older release. `
            + 'Until the phase finish of that upgrade has run, the version of the application that this script belongs to still works on this database: it checks the database and does not migrate it.');
        expect(await everything()).toEqual(before);
    });

    test('is refused on a database that a later release is finishing: from the mark of the phase finish on, the release before is the older one for good', async () => {
        const { older } = await twoReleases({ ha: true });
        const failing = { ...FIRST, '20260302-0900-second': ['uid: UIDB', 'parts:', '  - q:', '      phase: finish', '      do: delete from no_such_table'] };
        const newer = await scriptWith(failing, { ha: true, compatible: [fingerprintOf(older)!], schemaFolder: folderWith({ '10-tables.sql': withSeen, '20-views.sql': VIEWS_BEFORE }) });
        await bare();
        await run(older);
        await run(newer, { schema: schema(), phase: 'start' });
        await runFailing(newer, { schema: schema(), phase: 'finish' });
        expect(await rows("select value from mig_meta where key = 'phase'")).toEqual([{ value: `finishing ${fingerprintOf(newer)}` }]);

        const failure = await failureOf(older);

        expect(failure.code).toBe(FURTHER_CODE);
        expect(failure.message).toBe(`The upgrade of this database to a later release is being finished: ${fingerprintOf(newer)}. `
            + `This script is release 1.4.0 (${fingerprintOf(older)}), the one that the upgrade started from, which is older. `
            + 'Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.');
    });

    test('the script that has started an upgrade itself goes on with it', async () => {
        const { older, newer } = await twoReleases({ ha: true });
        await bare();
        await run(older);
        await run(newer, { schema: schema(), phase: 'start' });

        expect(await run(newer, { schema: schema(), phase: 'finish' })).toContain('view v_top_customers: replaced');
    });

    // M7.31-AC-02
    test('a dry run says so first, ends with the same words and the same code, and has no line about a part or an object', async () => {
        const { older, newer } = await twoReleases();
        await bare();
        await run(newer);
        const refusal = await failureOf(older);

        const { error, notices } = await runFailing(older, { schema: schema(), dry_run: 'yes' });

        expect(notices).toEqual(['A dry run: it says what a run of this script would do here, and changes nothing.']);
        expect(error).toBe(refusal.message);
        expect((await failureOf(older, { dry_run: 'yes' })).code).toBe(FURTHER_CODE);
    });

    test('a ledger of the format before, which names no release, is asked for its snippets all the same, and is not brought to the new format', async () => {
        await bookshop();
        await run(await scriptWith({ ...FIRST, ...SECOND }));
        await exec("alter table mig_run drop column release, drop column revision, drop column built, drop column migace, drop column db_user; update mig_meta set value = '4' where key = 'format'");

        const failure = await failureOf(await scriptWith(FIRST));

        expect(failure.code).toBe(FURTHER_CODE);
        expect(await rows("select value from mig_meta where key = 'format'")).toEqual([{ value: '4' }]);
    });

    // What M7.31 does not reach: see question 172.
    test('two builds that no release has, and that differ in a view alone, say nothing about which is older: the script runs as it always did', async () => {
        const { older, newer } = await twoReleases();
        await bare();
        await run(describeScript(newer, {}));

        expect(await run(describeScript(older, {}), { schema: schema() })).toContain('view v_new_in_this_release: dropped');
    });

    test('a ledger of a newer format is not asked for what it has run: the run says that it does not know the format', async () => {
        await bookshop();
        await run(await scriptWith({ ...FIRST, ...SECOND }));
        await exec("update mig_meta set value = '99' where key = 'format'");

        const failure = await failureOf(await scriptWith(FIRST));

        expect(failure.message).toContain('The ledger of this database has the format 99.');
        expect(failure.code).not.toBe(FURTHER_CODE);
    });

    test('runs where a part of a snippet that it does not know was tried and never done: nothing of that snippet is in the database', async () => {
        await bookshop();
        await runFailing(await scriptWith({ ...FIRST, '20260302-0900-second': ['uid: UIDB', 'parts:', '  - q:', '      do: delete from no_such_table'] }));

        expect(await run(await scriptWith(FIRST), { schema: schema() })).toEqual(['20260301-0900-first, part p: already done', 'Nothing to do.']);
    });
});

// M7.32-AC-02: every way in which a script ends without trying a part or an object is on one list.
describe('The refusals of a script', () => {
    /** Every statement of a script that ends a run, with the name of the refusal on the line before it. */
    const stopsOf = (script: string) => {
        const lines = script.split('\n');
        return lines.flatMap((line, index) => (/raise exception|set_config\('migace\.failed', (?!'')|perform pg_temp\.migace_refuse\(/.test(line)
            ? [{ statement: line.trim(), refusal: /^\s*-- refusal: (.+)$/.exec(lines[index - 1])?.[1] }] : []));
    };
    const richest = async () => {
        const withPhases = await planOf(projectWith(NEW), { ha: true });
        const without = await planOf(projectWith(NEW));
        const archived = [{ uid: 'UID1', name: '20250301-0900-old' }];
        return [writeScript({ ...withPhases, archived }), writeScript({ ...without, archived })];
    };

    test('are each named in the script, at the statement that refuses, and every name is one of the list', async () => {
        const named = (await richest()).flatMap(stopsOf).flatMap(stop => stop.refusal ?? []);

        expect([...new Set(named)].sort()).toEqual(Object.keys(REFUSALS).sort());
    });

    test('a statement that ends a run without a name of the list is a failure of a part or of an object, and of these there is a fixed number: a new refusal without a line in the list is found here', async () => {
        const [withPhases] = await richest();
        const unnamed = stopsOf(withPhases).filter(stop => stop.refusal === undefined).map(stop => stop.statement.replace(/\s+/g, ' ').slice(0, 74));

        const CANNOT_GO = "raise exception using message = v_message || ': ' || replace(v_detail, E'\\";
        expect(unnamed).toEqual([
            // The function of a refusal itself.
            "perform set_config('migace.failed', p_message, false), set_config('migace.",
            // A part that fails, and a part that gives up at a lock.
            "perform set_config('migace.failed', format('%s, part %s: %s', p_snippet, p",
            "raise exception using message = 'verify-before is not true: ' || p_before_",
            "raise exception using errcode = 'MA004',",
            "raise exception using message = 'verify-after is not true: ' || p_after_te",
            "perform set_config('migace.failed', format('%s, part %s: %s', p_snippet, p",
            "raise exception using message = p_stop, errcode = 'MA001';",
            "raise exception using errcode = 'MA003', message = format('changed %s; exp",
            "raise exception using message = 'verify-after is not true: ' || p_after_te",
            // What stands in the way of a change of a column, of a table or of a view cannot be taken away.
            "raise exception 'The materialized view % uses %. It holds data and is not ",
            CANNOT_GO, CANNOT_GO, CANNOT_GO, CANNOT_GO,
            // The end of the script, which gives the runner the message of the refusal or of the failure.
            "raise exception using message = current_setting('migace.failed'), errcode ",
            "raise exception '%', current_setting('migace.failed');",
            // M7.32-AC-14: the last word of a run whose last statements are in another session than the one with its settings.
            "raise exception using errcode = 'MA007', message = v_message;",
        ]);
    });
});

