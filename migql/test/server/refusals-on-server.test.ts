import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { describeScript, fingerprintOf, REFUSALS, runScript, type ScriptAbout, writeScript } from '@openbrod/migace-postgresql';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';
import type { CompileOptions } from '../../generators/postgresql/plan.js';
import { folderWith, projectWith } from '../plan/project-folder.js';
import { planOf, scriptWith } from '../script/support.js';
import { hasJdk, programArguments } from './java-program.js';
import { executeOn, useServer } from './support.js';

/**
 * M7.32-AC-02: every refusal of a script, played on a server. A refusal changes nothing: the schema and the ledger are
 * what they were, but for the table of runs and the log; the start check of the installed version passes; and the
 * next allowed step goes through. Each play is made on a database at a release, with and without phases, by the
 * reference runner and by psql, unless the play says why not.
 */

const { connect, rows, server } = useServer();
let databases = 0;

const TABLES = 'create table customer (id bigint primary key, name varchar(100), seen integer);\n';
const VIEWS = 'create view v_customers as select id, name from customer;\n';
const FIRST = { '20260301-0900-first': ['uid: UIDA', 'parts:', '  - p:', '      do: alter table customer add column seen integer'] };
const SECOND = { '20260302-0900-second': ['uid: UIDB', 'parts:', '  - q:', '      do: alter table customer add column seen_again integer'] };
const TABLES_OF_THE_NEXT = TABLES.replace('seen integer', 'seen integer, seen_again integer');

type Kind = 'with phases' | 'without phases';
type Way = 'the runner' | 'psql';
const KINDS: Kind[] = ['without phases', 'with phases'];
const WAYS: Way[] = ['the runner', 'psql'];

interface Packed { file: string, script: string, fingerprint: string }

async function packed(snippets: Record<string, string[]>, tables: string, about: ScriptAbout, options: CompileOptions = {}, views = VIEWS): Promise<Packed> {
    const script = describeScript(await scriptWith(snippets, { ...options, schemaFolder: folderWith({ '10-tables.sql': tables, '20-views.sql': views }) }), about);
    const folder = temporaryFolder('migace-refusal-');
    const fingerprint = fingerprintOf(script)!;
    fs.writeFileSync(path.join(folder, 'migration-script-pg.sql'), script);
    fs.writeFileSync(path.join(folder, 'migration-script-pg.json'), `${JSON.stringify({
        fingerprint, ...(about.release ? { release: about.release } : {}), script: 'migration-script-pg.sql', 'ledger-prefix': 'mig_', ...(options.ha ? { rolling: true } : {}), format: 3,
    }, undefined, 2)}\n`);
    return { file: path.join(folder, 'migration-script-pg.sql'), script, fingerprint };
}

interface Ended { failed: boolean, said: string }

/** The reference runner on a connection of its own, with these parameters and nothing else. `first` is sent in the same session before the script. */
async function runner(database: string, script: string, parameters: Record<string, string>, first: string[] = []): Promise<Ended> {
    const client = await connect(database);
    const notices: string[] = [];
    try {
        for (const sql of first) {
            await client.query(sql);
        }
        await runScript(script, executeOn(client), { parameters, onNotice: notice => notices.push(notice) });
        return { failed: false, said: notices.join('\n') };
    } catch (error) {
        return { failed: true, said: `${notices.join('\n')}\n${(error as Error).message}` };
    } finally {
        await client.end();
    }
}

/** psql, as the page for hosts says. `settings` are given as they are, so that a play can leave the list of the parameters out; `first` is sent in the same session before the file. */
function psql(database: string, file: string, settings: string[], first: string[] = []): Ended {
    const { host, port, user } = server().connection(database);
    const program = path.join(server().installation.bin, process.platform === 'win32' ? 'psql.exe' : 'psql');
    const result = spawnSync(program, ['-X', '-q', '-o', os.devNull, '-h', host, '-p', String(port), '-U', user, '-d', database, ...first.flatMap(sql => ['-c', sql]), '-f', file],
        { encoding: 'utf8', env: { ...process.env, PGOPTIONS: settings.map(setting => `-c ${setting}`).join(' ') } });
    return { failed: /ERROR:/.test(result.stderr), said: result.stdout + result.stderr };
}

/** A run by one of the two ways, with the parameters of the run. */
function by(way: Way, database: string, script: Packed, parameters: Record<string, string>, first: string[] = []): Promise<Ended> {
    const all = { schema: 'public', ...parameters };
    return way === 'the runner' ? runner(database, script.script, all, first)
        : Promise.resolve(psql(database, script.file, [`migace.parameters=${Object.keys(all).join(',')}`, ...Object.entries(all).map(([name, value]) => `migace.${name}=${value}`)], first));
}

const LEDGER = ['mig_meta', 'mig_snippet', 'mig_part_run', 'mig_object', 'mig_batch'];
/** Everything that a run could change, but for the table of runs and the log: the other tables of the ledger row by row, the columns, and the views. */
const everything = async (database: string) => ({
    ledger: Object.fromEntries(await Promise.all(LEDGER.map(async table => [table, await rows(database, `select * from ${table} order by 1, 2`).catch(() => 'no such table')]))),
    columns: await rows(database, "select table_name, column_name from information_schema.columns where table_schema = 'public' and table_name not like 'mig\\_%' order by 1, ordinal_position"),
    views: await rows(database, "select c.relname as view, pg_get_viewdef(c.oid) as definition from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' order by 1"),
});

interface Release { database: string, installed: Packed, next: Packed, kind: Kind }

/** A database at the release 1.4.0, and the script of the next release, 1.5.0, which the installed one can be upgraded to. */
async function atARelease(kind: Kind): Promise<Release> {
    const ha = kind === 'with phases';
    const installed = await packed(FIRST, TABLES, { release: '1.4.0' }, ha ? { ha: true } : {});
    const known = [{ release: '1.4.0', fingerprint: installed.fingerprint }];
    const next = await packed({ ...FIRST, ...SECOND }, TABLES_OF_THE_NEXT, { release: '1.5.0', releases: known }, ha ? { ha: true, compatible: [installed.fingerprint] } : {});
    const database = `refusal_${++databases}`;
    await server().createDatabase(database);
    expect(await runner(database, installed.script, { schema: 'public', install: 'yes' })).toMatchObject({ failed: false });
    return { database, installed, next, kind };
}

/** The start check of the installed version, as its application makes it: the Java runner with --check. Without a JDK nothing is asked. */
function startCheckPasses({ database, installed }: Release): void {
    if (!hasJdk) {
        return;
    }
    const check = spawnSync('java', programArguments(server().connection(database), database, ['--check', installed.file]), { encoding: 'utf8' });
    expect(check.status, check.stdout + check.stderr).toBe(0);
}

/** The next allowed step: the phase start of the next release, or its full run in a project without phases. */
async function theNextStepGoesThrough({ database, next, kind }: Release): Promise<void> {
    const step = await runner(database, next.script, { schema: 'public', ...(kind === 'with phases' ? { phase: 'start' } : {}) });
    expect(step.said).toContain('20260302-0900-second, part q: done');
    expect(step.failed).toBe(false);
}

/** The parameters that make a run a dry run. */
const DRY = { dry_run: 'yes' };
const written = (database: string) => rows(database, 'select (select count(*) from mig_run)::integer as runs, (select count(*) from mig_log)::integer as lines');

/**
 * Plays a refusal on a database at a release and holds what the criterion says. `refused` makes the run with the
 * parameters that it is given besides its own. M7.40-AC-11: the dry run of the same run comes first, says the same
 * refusal, fails as the run does, and writes nothing at all, not even a run or a line of the log.
 */
async function changesNothing(release: Release, refused: (more: Record<string, string>) => Promise<Ended>, says: string | RegExp, dryRun: 'as the run' | 'not played' = 'as the run'): Promise<void> {
    const before = await everything(release.database);
    if (dryRun === 'as the run') {
        const nothingWritten = await written(release.database);
        const dry = await refused(DRY);
        expect(dry.said).toMatch(says);
        expect(dry.said).not.toMatch(/would run|would be tried/);
        expect(dry.failed).toBe(true);
        expect(await everything(release.database)).toEqual(before);
        expect(await written(release.database)).toEqual(nothingWritten);
    }
    const ended = await refused({});
    expect(ended.said).toMatch(says);
    expect(ended.failed).toBe(true);
    expect(await everything(release.database)).toEqual(before);
    expect(await rows(release.database, "select count(*)::integer as failed from mig_run where outcome = 'failed'")).toEqual([{ failed: 0 }]);
    startCheckPasses(release);
    await theNextStepGoesThrough(release);
}

/** The refusals that this file plays on a database at a release, each by both ways and for both kinds of project unless it says otherwise. */
const PLAYS: Partial<Record<keyof typeof REFUSALS, { kinds?: Kind[], ways?: Way[], play(release: Release, way: Way): Promise<void> }>> = {
    'a parameter that is not known': {
        play: (release, way) => changesNothing(release, more => by(way, release.database, release.next, { lock_timout: '1s', ...more }), 'The parameter "lock_timout" is unknown.'),
    },
    'a value that a parameter does not take': {
        play: (release, way) => changesNothing(release, () => by(way, release.database, release.next, { dry_run: 'perhaps' }), 'The parameter dry_run is "perhaps". It takes yes or no.', 'not played'),
    },
    // A runner names every parameter that it sets: only a person with psql can forget the list.
    'a setting that migace.parameters does not name': {
        ways: ['psql'],
        play: release => changesNothing(release, async more => psql(release.database, release.next.file, [`migace.parameters=${['schema', ...Object.keys(more)].join(',')}`, 'migace.schema=public', 'migace.lock_timeout=1s', ...Object.entries(more).map(([name, value]) => `migace.${name}=${value}`)]), 'The setting migace.lock_timeout has a value, and migace.parameters does not name it.'),
    },
    'a parameter without a value': {
        ways: ['psql'],
        play: release => changesNothing(release, async more => psql(release.database, release.next.file, [`migace.parameters=${['schema', 'lock_timeout', ...Object.keys(more)].join(',')}`, 'migace.schema=public', ...Object.entries(more).map(([name, value]) => `migace.${name}=${value}`)]), 'The parameter lock_timeout is named in migace.parameters, and the setting migace.lock_timeout has no value.'),
    },
    // The session holds the lock of a run already, as a session does that a pooler gave to two runs.
    'a session that a pooler shares': {
        play: (release, way) => changesNothing(release, more => by(way, release.database, release.next, more,
            ["select pg_advisory_lock((1296648001::bigint << 32) | 'public'::regnamespace::oid::bigint)"]), 'Another run of a migration script works in this same session of the database'),
    },
    'an older script': {
        play: async (release, way) => {
            const older = await packed({}, TABLES.replace(', seen integer', ''), { release: '1.3.0' }, release.kind === 'with phases' ? { ha: true } : {});
            // The installed release names 1.3.0 among the releases before it only when it was built so: here the ledger decides, which has a snippet that 1.3.0 never had.
            await changesNothing(release, more => by(way, release.database, older, more), 'This database has run the snippet 20260301-0900-first, which this script does not have.');
        },
    },
    // M7.38-AC-07: the script of another product, which has no snippet that the ledger could miss and would find nothing to do.
    'a database of another history': {
        play: async ({ kind }, way) => {
            // A young product: at its first release, and no snippet has run yet. Its ledger has nothing by which a stranger could be known.
            const ha = kind === 'with phases';
            const installed = await packed({}, TABLES, { release: '1.4.0' }, ha ? { ha: true } : {});
            const next = await packed(SECOND, TABLES_OF_THE_NEXT, { release: '1.5.0', releases: [{ release: '1.4.0', fingerprint: installed.fingerprint }] }, ha ? { ha: true, compatible: [installed.fingerprint] } : {});
            const database = `refusal_${++databases}`;
            await server().createDatabase(database);
            expect(await runner(database, installed.script, { schema: 'public', install: 'yes' })).toMatchObject({ failed: false });
            const young: Release = { database, installed, next, kind };
            const stranger = await packed({}, 'create table toy (id bigint primary key);\n', { release: '9.0.0' }, ha ? { ha: true } : {}, '');
            await changesNothing(young, more => by(way, database, stranger, { ...(ha ? { phase: 'start' } : {}), ...more }),
                'The histories of the two do not meet: the script knows no release 1.4.0, and the database does not name release 9.0.0 among the releases before its own.');
        },
    },
    'an extension that the database does not have': {
        play: async (release, way) => {
            const needs = await packed({ ...FIRST, ...SECOND }, `create extension if not exists no_such_extension_of_the_tests;\n${TABLES_OF_THE_NEXT}`, { release: '1.5.1', releases: [{ release: '1.4.0', fingerprint: release.installed.fingerprint }] },
                release.kind === 'with phases' ? { ha: true, compatible: [release.installed.fingerprint] } : {});
            await changesNothing(release, more => by(way, release.database, needs, { ...(release.kind === 'with phases' ? { phase: 'start' } : {}), ...more }), 'The schema needs the extension no_such_extension_of_the_tests, which this database does not have.');
        },
    },
    'a database that is too old': {
        play: async (release, way) => {
            // A later release that has archived a snippet which this database never ran.
            const ha = release.kind === 'with phases';
            const plan = await planOf(projectWith({ ...FIRST, ...SECOND }), { ...(ha ? { ha: true, compatible: [release.installed.fingerprint] } : {}), schemaFolder: folderWith({ '10-tables.sql': TABLES_OF_THE_NEXT, '20-views.sql': VIEWS }) });
            const script = writeScript({ ...plan, archived: [{ uid: 'UID0', name: '20250101-0900-archived-long-ago' }] });
            const folder = temporaryFolder('migace-refusal-');
            fs.writeFileSync(path.join(folder, 'migration-script-pg.sql'), script);
            const tooNew: Packed = { file: path.join(folder, 'migration-script-pg.sql'), script, fingerprint: fingerprintOf(script)! };
            // M7.40-AC-11: the Java runner says it before the upgrade too, with the release to install first, and ends with the code of a run that stopped.
            if (hasJdk && way === 'the runner') {
                const dry = spawnSync('java', programArguments(server().connection(release.database), release.database, [...(ha ? ['--phase', 'start'] : []), '--param', 'dry_run=yes', tooNew.file]), { encoding: 'utf8' });
                expect(dry.stdout + dry.stderr).toContain('its ledger does not have the snippet 20250101-0900-archived-long-ago, which is archived. Install an older version of the application first');
                expect(dry.stdout).not.toContain('would run');
                expect(dry.status).toBe(1);
            }
            await changesNothing(release, more => by(way, release.database, tooNew, { ...(ha ? { phase: 'start' } : {}), ...more }), 'This database is older than the oldest version that this version of the application can upgrade');
            expect(await rows(release.database, "select outcome from mig_run where outcome = 'refused'")).toEqual([{ outcome: 'refused' }]);
        },
    },
    'a phase that is not allowed': {
        kinds: ['with phases'],
        play: async (release, way) => {
            await changesNothing(release, more => by(way, release.database, release.next, { phase: 'finish', ...more }), 'runs after its phase start, and start has not run here');
            expect(await rows(release.database, "select outcome from mig_run where outcome = 'refused'")).toEqual([{ outcome: 'refused' }]);
        },
    },
};

describe.each(KINDS)('A refusal of a script on a database at a release, in a project %s', kind => {
    const plays = Object.entries(PLAYS).filter(([, play]) => (play.kinds ?? KINDS).includes(kind));

    test.each(plays.flatMap(([name, play]) => (play.ways ?? WAYS).map(way => [name, way, play] as const)))('%s, by %s: the schema and the ledger are what they were, the start check of the installed version passes, and the next step goes through',
        async (_, way, play) => {
            await play.play(await atARelease(kind), way);
        });
});

/** A new database without anything of MIG-Ace. */
async function emptyDatabase(): Promise<string> {
    const database = `refusal_${++databases}`;
    await server().createDatabase(database);
    return database;
}

const tablesOf = (database: string) => rows(database, "select table_name from information_schema.tables where table_schema = 'public' order by 1");
const NEXT_KEY = "(1296648001::bigint << 32) | 'public'::regnamespace::oid::bigint";

/** The refusals on a database that is not at a release, or that end a dry run: each with the checks that fit it. Named as the list names them. */
const OTHER_PLAYS: Partial<Record<keyof typeof REFUSALS, { kinds?: Kind[], play(kind: Kind, way: Way): Promise<void> }>> = {
    'an empty schema without install': {
        async play(kind, way) {
            const script = await packed(FIRST, TABLES, { release: '1.4.0' }, kind === 'with phases' ? { ha: true } : {});
            const database = await emptyDatabase();

            const ended = await by(way, database, script, {});

            expect(ended.said).toContain('is empty: it has no ledger of MIG-Ace and no table. This run does not install a new schema there, and changes nothing.');
            expect(ended.failed).toBe(true);
            // Nothing at all: not a table of the ledger either.
            expect(await tablesOf(database)).toEqual([]);
            // The next allowed step is the install, with the word of the caller.
            expect(await by(way, database, script, { install: 'yes' })).toMatchObject({ failed: false });
            expect((await tablesOf(database)).map(row => row.table_name)).toContain('customer');
        },
    },
    'a dry run of an install': {
        async play(kind, way) {
            const script = await packed(FIRST, TABLES, { release: '1.4.0' }, kind === 'with phases' ? { ha: true } : {});
            const database = await emptyDatabase();

            const ended = await by(way, database, script, { install: 'yes', dry_run: 'yes' });

            expect(ended.said).toMatch(/Dry run: the schema public is empty, and this run may install\./);
            expect(await tablesOf(database)).toEqual([]);
            expect(await by(way, database, script, { install: 'yes' })).toMatchObject({ failed: false });
        },
    },
    'a schema with objects and no ledger': {
        async play(kind, way) {
            const script = await packed(FIRST, TABLES, { release: '1.4.0' }, kind === 'with phases' ? { ha: true } : {});
            const database = await emptyDatabase();
            const admin = await connect(database);
            await admin.query('create table of_somebody_else (id integer)');
            await admin.end();

            const ended = await by(way, database, script, { install: 'yes' });

            expect(ended.said).toContain('This schema has objects and no ledger of MIG-Ace: table of_somebody_else.');
            expect(ended.failed).toBe(true);
            expect(await tablesOf(database)).toEqual([{ table_name: 'of_somebody_else' }]);
        },
    },
    'a ledger of a newer format': {
        async play(kind, way) {
            const release = await atARelease(kind);
            const admin = await connect(release.database);
            const [{ value: format }] = (await admin.query("select value from mig_meta where key = 'format'")).rows as Array<{ value: string }>;
            // A newer version of MIG-Ace has written the ledger.
            await admin.query("update mig_meta set value = '99' where key = 'format'");
            const before = await everything(release.database);

            const ended = await by(way, release.database, release.next, kind === 'with phases' ? { phase: 'start' } : {});

            expect(ended.said).toContain('The ledger of this database has the format 99.');
            expect(ended.failed).toBe(true);
            expect(await everything(release.database)).toEqual(before);
            // With the ledger as it was, the installed version starts and the next step goes through.
            await admin.query('update mig_meta set value = $1 where key = $2', [format, 'format']);
            await admin.end();
            startCheckPasses(release);
            await theNextStepGoesThrough(release);
        },
    },
    'a script without phases in the middle of a rolling upgrade': {
        kinds: ['with phases'],
        async play(kind, way) {
            const release = await atARelease(kind);
            await theNextStepGoesThrough(release);
            // The same release as a script without phases, as a project builds it that has switched rolling upgrades off.
            const plain = await packed({ ...FIRST, ...SECOND }, TABLES_OF_THE_NEXT, { release: '1.5.0', releases: [{ release: '1.4.0', fingerprint: release.installed.fingerprint }] });
            const before = await everything(release.database);

            const ended = await by(way, release.database, plain, {});

            expect(ended.said).toContain('This database is in the middle of a rolling upgrade');
            expect(ended.failed).toBe(true);
            expect(await everything(release.database)).toEqual(before);
            expect(await rows(release.database, "select count(*)::integer as failed from mig_run where outcome = 'failed'")).toEqual([{ failed: 0 }]);
            // The next allowed step is the phase finish of the release that is started.
            expect(await runner(release.database, release.next.script, { schema: 'public', phase: 'finish' })).toMatchObject({ failed: false });
            expect(await rows(release.database, "select value from mig_meta where key = 'phase'")).toEqual([{ value: `finished ${release.next.fingerprint}` }]);
        },
    },
    'a dry run on a ledger of an older format': {
        async play(kind, way) {
            const release = await atARelease(kind);
            const admin = await connect(release.database);
            const [{ value: format }] = (await admin.query("select value from mig_meta where key = 'format'")).rows as Array<{ value: string }>;
            // An older version of MIG-Ace wrote the ledger: a run brings it to the format of the script first, and a dry run writes nothing.
            await admin.query("update mig_meta set value = '4' where key = 'format'");
            const before = await everything(release.database);

            const ended = await by(way, release.database, release.next, { dry_run: 'yes', ...(kind === 'with phases' ? { phase: 'start' } : {}) });

            expect(ended.said).toContain('Dry run: the ledger of this database has the format 4, and a run of this script brings it to the format');
            expect(await everything(release.database)).toEqual(before);
            await admin.query('update mig_meta set value = $1 where key = $2', [format, 'format']);
            await admin.end();
            startCheckPasses(release);
            await theNextStepGoesThrough(release);
        },
    },
    'a dry run while a run goes on': {
        async play(kind, way) {
            const release = await atARelease(kind);
            const running = await connect(release.database);
            // Another session holds the lock of a run, as a run does from its start to its end.
            await running.query(`select pg_advisory_lock(${NEXT_KEY})`);
            const before = await everything(release.database);
            try {
                const ended = await by(way, release.database, release.next, { dry_run: 'yes', ...(kind === 'with phases' ? { phase: 'start' } : {}) });

                expect(ended.said).toContain('A run of the migration script is going on in the schema public. A dry run waits for nothing');
                expect(ended.failed).toBe(true);
                expect(await everything(release.database)).toEqual(before);
            } finally {
                await running.end();
            }
            startCheckPasses(release);
            await theNextStepGoesThrough(release);
        },
    },
};

describe.each(KINDS)('A refusal on a database that is not at a release, or of a dry run, in a project %s', kind => {
    const plays = Object.entries(OTHER_PLAYS).filter(([, play]) => (play.kinds ?? KINDS).includes(kind));

    test.each(plays.flatMap(([name, play]) => WAYS.map(way => [name, way, play] as const)))('%s, by %s: nothing is changed, and the next allowed step goes through', async (_, way, play) => {
        await play.play(kind, way);
    });
});

describe('The list of the refusals', () => {
    /** The refusals that are not played above, each with where it is played or why it waits. */
    const ELSEWHERE: Partial<Record<keyof typeof REFUSALS, string>> = {
        'another session': 'needs a pooler between the run and the server: played by the tests of M7.22 in hard-cases.test.ts, not yet with the four checks of this file',
        'a replica': 'played on a replica in check-on-a-replica.test.ts and older-script-on-server.test.ts, not yet with the four checks of this file',
        'a dry run without the right for temporary objects': 'needs a user of its own: played in dry-run-on-server.test.ts, where nothing is changed and the dry run goes through once the right is given',
        'an upgrade that failed and was not repaired': 'the run before failed for real, so the start check of the installed version fails before and after: to play with its own checks',
    };

    test('has every refusal either played in this file or named with the reason why it waits', () => {
        expect([...Object.keys(PLAYS), ...Object.keys(OTHER_PLAYS), ...Object.keys(ELSEWHERE)].sort()).toEqual(Object.keys(REFUSALS).sort());
    });
});
