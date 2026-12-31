import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { compare, differencesText } from '@openbrod/migace-core';
import { dryRunBefore, fingerprintOf, runScript, writeScript } from '@openbrod/migace-postgresql';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';
import { projectWith } from '../plan/project-folder.js';
import { planOf, scriptWith } from '../script/support.js';
import { hasJdk, programArguments } from './java-program.js';
import { executeOn, LEDGER, RUN_PARAMETERS, serverDatabase, useServer } from './support.js';
import { happensWithin } from '../../../tools/testing/time.js';

const { bookshop, connect, run, rows, model, server } = useServer();

const BEFORE = { '20261101-0900-book-language': ['parts:', '  - add-language:', '      do: alter table book add column language varchar(2)'] };
const UPGRADE = { ...BEFORE, '20261201-0900-book-shelf': ['parts:', '  - add-shelf:', '      do: alter table book add column shelf varchar(10)',
    '  - fill-shelf:', "      do: update book set shelf = 'A'",
    '  - drop-language:', '      do: alter table book drop column language', '      phase: finish'] };
const FIRST_LINE = 'A dry run: it says what a run of this script would do here, and changes nothing.';
const WOULD = [
    FIRST_LINE,
    '20261101-0900-book-language, part add-language: already done (phase start)',
    '20261201-0900-book-shelf, part add-shelf: would run (phase start)',
    '20261201-0900-book-shelf, part fill-shelf: would run (phase start)',
    '20261201-0900-book-shelf, part drop-language: would run (phase finish)',
    'Dry run: the phase start has 2 parts to run, the phase finish 1. Nothing was changed.',
];

/** A bookshop at the release before, and the script of the upgrade with its fingerprint file in a folder, as a build writes them. */
async function ready(): Promise<{ database: string, script: string, scriptFile: string }> {
    const before = await scriptWith(BEFORE, { ha: true });
    const script = await scriptWith(UPGRADE, { ha: true, compatible: [fingerprintOf(before)!] });
    const database = await bookshop();
    await run(database, before);
    const folder = temporaryFolder('migace-dry-');
    const scriptFile = path.join(folder, 'migration-script-pg.sql');
    fs.writeFileSync(scriptFile, script);
    fs.writeFileSync(path.join(folder, 'migration-script-pg.json'),
        `${JSON.stringify({ fingerprint: fingerprintOf(script), script: 'migration-script-pg.sql', 'ledger-prefix': 'mig_', compatible: [{ fingerprint: fingerprintOf(before) }], format: 3 }, undefined, 2)}\n`);
    return { database, script, scriptFile };
}

/** Everything of the ledger, and the schema as the reader sees it. */
const everything = async (database: string) => ({
    tries: await rows(database, LEDGER), runs: await rows(database, 'select * from mig_run order by id'), meta: await rows(database, 'select * from mig_meta order by key'),
    log: await rows(database, 'select * from mig_log order by id'), model: await model(database),
});

function psql(database: string, file: string, parameters: Record<string, string>, user?: string) {
    const connection = server().connection(database);
    const names = Object.keys(parameters);
    const result = spawnSync(path.join(server().installation.bin, process.platform === 'win32' ? 'psql.exe' : 'psql'),
        ['-X', '-q', '-o', os.devNull, '-h', connection.host, '-p', String(connection.port), '-U', user ?? connection.user, '-d', database, '-f', file],
        { encoding: 'utf8', env: { ...process.env, PGOPTIONS: [`-c migace.parameters=${names.join(',')}`, ...names.map(name => `-c migace.${name}=${parameters[name]}`)].join(' ') } });
    const lines = result.stderr.split(/\r?\n/);
    return {
        code: result.status,
        notices: lines.flatMap(line => /^psql:.*:\d+: NOTICE:\s+(.*)$/.exec(line)?.slice(1) ?? []),
        errors: lines.flatMap(line => /^psql:.*:\d+: ERROR:\s+(.*)$/.exec(line)?.slice(1) ?? []),
    };
}

/** The Java runner as a command of a host. */
function runner(command: string, database: string, options: string[], scriptFile: string) {
    const args = programArguments(server().connection(database), database, [...options, scriptFile]);
    const main = args.indexOf('org.openbrod.migace.Main');
    const result = spawnSync('java', [...args.slice(0, main + 1), command, ...args.slice(main + 1)], { encoding: 'utf8', cwd: path.dirname(scriptFile) });
    return { code: result.status, lines: result.stdout.split(/\r?\n/).filter(line => line.length > 0), errors: result.stderr };
}

// M7.21-AC-26, M7.21-AC-28
describe('A dry run on a real server', () => {
    test('says with the reference runner and with psql what the phases of the script would run, and leaves the ledger and the schema as they were', async () => {
        const { database, script, scriptFile } = await ready();
        const was = await everything(database);

        const ofRunner = await run(database, script, { dry_run: 'yes' });
        const ofPsql = psql(database, scriptFile, { ...RUN_PARAMETERS, dry_run: 'yes' });

        expect(ofRunner).toEqual(WOULD);
        expect(ofPsql.errors).toEqual([]);
        expect(ofPsql.code).toBe(0);
        expect(ofPsql.notices).toEqual(WOULD);
        const now = await everything(database);
        expect(differencesText(compare(was.model, now.model))).toBe('');
        expect({ ...now, model: undefined }).toEqual({ ...was, model: undefined });
        expect(await rows(database, "select count(*)::integer as held from pg_locks where locktype = 'advisory'")).toEqual([{ held: 0 }]);

        // What the dry run said is what the run does.
        const real = await run(database, script, { phase: 'start' });
        expect(real.filter(line => line.endsWith(': done'))).toEqual(['20261201-0900-book-shelf, part add-shelf: done', '20261201-0900-book-shelf, part fill-shelf: done']);
    });

    // M7.21-AC-26
    test('while a run goes on, a dry run waits for nothing: it says so and ends, and the run is not disturbed', async () => {
        const database = await bookshop();
        const slow = await scriptWith({ '20261101-0900-slow': ['parts:', '  - wait:', '      native:', '        postgresql: select pg_sleep(3)', '  - after:', '      do: alter table book add column after_the_wait integer'] });
        const running = run(database, slow);
        // The run holds its lock from its first statements on.
        for (let tries = 0; tries < 100 && (await rows(database, "select 1 from pg_locks where locktype = 'advisory' and mode = 'ExclusiveLock'")).length === 0; tries++) {
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        const client = await connect(database);
        const started = Date.now();

        const dry = await runScript(slow, executeOn(client), { parameters: { ...RUN_PARAMETERS, dry_run: 'yes' } }).then(() => undefined, (error: Error) => error.message);

        expect(dry).toBe('A run of the migration script is going on in the schema public. A dry run waits for nothing: start it again when that run has ended.');
        happensWithin('a dry run that meets a run does not wait for it', Date.now() - started, 2500);
        expect(await running).toContain('20261101-0900-slow, part after: done');
    });

    // M7.21-AC-30
    test('a user that may only read makes a dry run and no run; without the right for temporary objects the dry run says what is missing', async () => {
        const { database, script, scriptFile } = await ready();
        const reader = `reader_${Date.now()}`;
        await rows(database, `create role ${reader} login`);
        await rows(database, `grant usage on schema public to ${reader}`);
        await rows(database, `grant select on all tables in schema public to ${reader}`);
        const was = await everything(database);

        const dry = psql(database, scriptFile, { ...RUN_PARAMETERS, dry_run: 'yes' }, reader);

        expect(dry.errors).toEqual([]);
        expect(dry.notices).toEqual(WOULD);
        expect({ ...await everything(database), model: undefined }).toEqual({ ...was, model: undefined });
        // The same user cannot run the script: the database refuses its first write.
        const real = psql(database, scriptFile, RUN_PARAMETERS, reader);
        expect(real.code).toBe(3);
        expect(real.errors.join('\n')).toMatch(/permission denied/);

        await rows(database, `revoke temporary on database "${database}" from public`);
        const without = psql(database, scriptFile, { ...RUN_PARAMETERS, dry_run: 'yes' }, reader);
        expect(without.code).toBe(3);
        expect(without.notices).toEqual([FIRST_LINE]);
        expect(without.errors).toEqual([`A dry run cannot be made with the user ${reader}: it has no right for temporary objects in the database ${database}, `
            + 'and a dry run makes temporary functions for its session, as every run does. '
            + `The owner of the database gives the right with: grant temporary on database ${database} to ${reader}`]);
        expect(script).toContain('grant temporary on database');
        // M7.32-AC-02: the refusal changed nothing, and the step that its message names goes through.
        expect({ ...await everything(database), model: undefined }).toEqual({ ...was, model: undefined });
        await rows(database, `grant temporary on database "${database}" to ${reader}`);
        const again = psql(database, scriptFile, { ...RUN_PARAMETERS, dry_run: 'yes' }, reader);
        expect(again.errors).toEqual([]);
        expect(again.notices).toEqual(WOULD);
    });

    // M7.21-AC-29
    test.skipIf(!hasJdk)('the Java runner says with status what each phase would run, and with --dry-run what one phase would run, and changes nothing', async () => {
        const { database, scriptFile } = await ready();
        const was = await everything(database);

        const status = runner('status', database, [], scriptFile);
        const dry = runner('start', database, ['--dry-run'], scriptFile);

        expect(status.errors).toBe('');
        expect(status.lines.slice(-5)).toEqual([
            'The phase start has 2 parts to run:', '  20261201-0900-book-shelf, part add-shelf', '  20261201-0900-book-shelf, part fill-shelf',
            'The phase finish has 1 part to run:', '  20261201-0900-book-shelf, part drop-language',
        ]);
        expect(status.code).toBe(0);
        expect(dry.errors).toBe('');
        expect(dry.lines[0]).toMatch(/^The phase start of migration-script-pg\.sql would change the database /);
        expect(dry.lines.slice(1)).toEqual([FIRST_LINE, WOULD[1], WOULD[2], WOULD[3], 'Dry run of the phase start: 2 parts would run. Nothing was changed.']);
        expect(dry.code).toBe(0);
        expect({ ...await everything(database), model: undefined }).toEqual({ ...was, model: undefined });
    });
});

// M7.32-AC-11, M7.32-AC-12: after the first `mig archive` of a project every dry run ended with an error. Here the dry
// run is played before each run and held against it, as the proof of `mig test` does.
describe('The dry run of a project with archived snippets, held against the run that follows', () => {
    const ARCHIVED = [{ uid: 'UID-OLD', name: '20250301-0900-old' }];

    /** A bookshop at the release before, whose ledger has the archived snippet, and the script of the upgrade. */
    async function archivedProject(ha: boolean): Promise<{ database: string, script: string }> {
        const before = await scriptWith(BEFORE, ha ? { ha: true } : {});
        const database = await bookshop();
        await run(database, before);
        const admin = await connect(database);
        await admin.query("insert into mig_snippet (uid, name, state, updated_at) values ('UID-OLD', '20250301-0900-old', 'done', now())");
        await admin.end();
        const plan = await planOf(projectWith(UPGRADE), ha ? { ha: true, compatible: [fingerprintOf(before)!] } : {});
        return { database, script: writeScript({ ...plan, archived: ARCHIVED }) };
    }

    test('without phases: the dry run ends without an error, changes nothing, and names the parts that then run', async () => {
        const { database, script } = await archivedProject(false);
        const client = await connect(database);

        const dry = await dryRunBefore(serverDatabase(client), script, 'public', 'mig_');
        await run(database, script);

        expect(dry.wouldRun).toEqual(['20261201-0900-book-shelf, part add-shelf', '20261201-0900-book-shelf, part fill-shelf', '20261201-0900-book-shelf, part drop-language']);
        expect(await dry.problems()).toEqual([]);
        await client.end();
    });

    test('with phases: the same for the phase start and for the phase finish', async () => {
        const { database, script } = await archivedProject(true);
        const client = await connect(database);

        const start = await dryRunBefore(serverDatabase(client), script, 'public', 'mig_', { phase: 'start' });
        await run(database, script, { phase: 'start' });
        // Each dry run is held against the run that follows it, before the next run adds its own records.
        const ofStart = await start.problems();
        const finish = await dryRunBefore(serverDatabase(client), script, 'public', 'mig_', { phase: 'finish' });
        await run(database, script, { phase: 'finish' });

        expect(start.wouldRun).toEqual(['20261201-0900-book-shelf, part add-shelf', '20261201-0900-book-shelf, part fill-shelf']);
        expect(ofStart).toEqual([]);
        expect(finish.wouldRun).toEqual(['20261201-0900-book-shelf, part drop-language']);
        expect(await finish.problems()).toEqual([]);
        await client.end();
    });
});

