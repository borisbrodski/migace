import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { describeScript, fingerprintOf, type ScriptAbout } from '@openbrod/migace-postgresql';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';
import type { CompileOptions } from '../../generators/postgresql/plan.js';
import { folderWith } from '../plan/project-folder.js';
import { scriptWith } from '../script/support.js';
import { hasJdk, programArguments } from './java-program.js';
import { useServer } from './support.js';

/**
 * M7.31: an older script on a database that has been further. The plays of the tester of 30 December, each with the
 * Java runner, with psql and with the library as an application calls it at its start. Before, the older script
 * replaced the views of the newer release by its own, dropped those that only the newer release has, stored its own
 * fingerprint and said that it was done.
 */

const { run, rows, server } = useServer();
let databases = 0;

const TABLES = 'create table customer (id bigint primary key, name varchar(100), seen integer);\n';
const VIEWS_BEFORE = 'create view v_top_customers as select id from customer;\n';
const VIEWS_AFTER = 'create view v_top_customers as select id, name from customer;\ncreate view v_new_in_this_release as select name from customer;\n';
const FIRST = { '20260301-0900-first': ['uid: UIDA', 'parts:', '  - p:', '      do: alter table customer add column seen integer'] };
const SECOND = { '20260302-0900-second': ['uid: UIDB', 'parts:', '  - q:', '      do: alter table customer add column seen_again integer'] };
const HOTFIX = { '20260303-0900-hotfix': ['uid: UIDH', 'parts:', '  - h:', '      do: alter table customer add column fixed integer'] };
const withMore = (...columns: string[]) => TABLES.replace('seen integer', ['seen integer', ...columns.map(column => `${column} integer`)].join(', '));

/** A script with what it says about itself, in a folder as a build packs it: the script and its fingerprint file at META-INF/migace/. */
interface Packed {
    folder: string;
    file: string;
    script: string;
    fingerprint: string;
}

async function packed(snippets: Record<string, string[]>, tables: string, views: string, about: ScriptAbout, options: CompileOptions = {}): Promise<Packed> {
    const script = describeScript(await scriptWith(snippets, { ...options, schemaFolder: folderWith({ '10-tables.sql': tables, '20-views.sql': views }) }), about);
    const folder = temporaryFolder('migace-older-');
    const resources = path.join(folder, 'META-INF', 'migace');
    fs.mkdirSync(resources, { recursive: true });
    const fingerprint = fingerprintOf(script)!;
    fs.writeFileSync(path.join(resources, 'migration-script-pg.sql'), script);
    fs.writeFileSync(path.join(resources, 'migration-script-pg.json'), `${JSON.stringify({
        fingerprint, ...(about.release ? { release: about.release } : {}), script: 'migration-script-pg.sql', 'ledger-prefix': 'mig_', ...(options.ha ? { rolling: true } : {}), format: 3,
    }, undefined, 2)}\n`);
    return { folder, file: path.join(resources, 'migration-script-pg.sql'), script, fingerprint };
}

/** The plays: the script that brought the database to where it is, and the older script that comes after it. */
const PLAYS: Array<{ name: string, scripts: () => Promise<{ older: Packed, newer: Packed }>, says: (older: Packed, newer: Packed, day: string) => string }> = [
    {
        name: 'two releases',
        scripts: async () => {
            const older = await packed(FIRST, TABLES, VIEWS_BEFORE, { release: '1.4.0' });
            const newer = await packed({ ...FIRST, ...SECOND }, withMore('seen_again'), VIEWS_AFTER, { release: '1.5.0', releases: [{ release: '1.4.0', fingerprint: older.fingerprint }] });
            return { older, newer };
        },
        says: (older, newer, day) => `This database is at release 1.5.0 (${newer.fingerprint}), migrated on ${day}. This script is release 1.4.0 (${older.fingerprint}), which is older. `,
    },
    {
        name: 'two builds that differ in a view and in nothing else',
        scripts: async () => {
            const older = await packed(FIRST, TABLES, VIEWS_BEFORE, { release: '1.4.0' });
            const newer = await packed(FIRST, TABLES, VIEWS_AFTER, { release: '1.5.0', releases: [{ release: '1.4.0', fingerprint: older.fingerprint }] });
            return { older, newer };
        },
        says: (older, newer, day) => `This database is at release 1.5.0 (${newer.fingerprint}), migrated on ${day}. This script is release 1.4.0 (${older.fingerprint}), which is older. `,
    },
    {
        // The database is at a hotfix of the line before, which the newer line never took: no release of the script names it.
        name: 'a database of another line',
        scripts: async () => {
            const base = await packed(FIRST, TABLES, VIEWS_BEFORE, { release: '1.4.0' });
            const known = [{ release: '1.4.0', fingerprint: base.fingerprint }];
            const newer = await packed({ ...FIRST, ...HOTFIX }, withMore('fixed'), VIEWS_BEFORE, { release: '1.4.1', releases: known });
            const older = await packed({ ...FIRST, ...SECOND }, withMore('seen_again'), VIEWS_AFTER, { release: '1.5.0', releases: known });
            return { older, newer };
        },
        says: (older, newer, day) => `This database is at release 1.4.1 (${newer.fingerprint}), migrated on ${day}. This script is release 1.5.0 (${older.fingerprint}). `
            + 'This database has run the snippet 20260303-0900-hotfix, which this script does not have. '
            + 'That happens when a later build than this one migrated the database, or when a release of another branch was installed that was not merged into this one. ',
    },
    {
        // M7.39-AC-19, M7.38-AC-06: the play of the review. No snippet differs, and the build is no release that the database could name.
        name: 'a build after a release, on a database of a later release that it does not know',
        scripts: async () => {
            const base = await packed(FIRST, TABLES, 'create view v_top_customers as select name from customer;\n', { release: '1.4.0' });
            const known = [{ release: '1.4.0', fingerprint: base.fingerprint }];
            const newer = await packed(FIRST, TABLES, VIEWS_AFTER, { release: '1.5.0', releases: known });
            const older = await packed(FIRST, TABLES, VIEWS_BEFORE, { release: 'after 1.4.0', releases: known });
            return { older, newer };
        },
        says: (older, newer, day) => `This database is at release 1.5.0 (${newer.fingerprint}), migrated on ${day}. This script is a build after release 1.4.0 (${older.fingerprint}), `
            + 'which does not know release 1.5.0: the database names 1.4.0 among the releases before its own, so this build is older, or of a branch that does not have release 1.5.0. ',
    },
];

const NO_WAY_BACK = 'Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.';
/** The day on which the database was migrated last, as its meta table says it: a message names it. */
const migratedOn = async (database: string) => (await rows(database, "select left(value, 10) as day from mig_meta where key = 'migrated-at'"))[0].day as string;

/** A new database that the given script installed. */
async function installedWith(script: Packed): Promise<string> {
    const name = `older_${++databases}`;
    await server().createDatabase(name);
    await run(name, script.script);
    return name;
}

const LEDGER = ['mig_meta', 'mig_run', 'mig_snippet', 'mig_part_run', 'mig_log', 'mig_object', 'mig_batch'];
/** Everything that a run could change: the tables of the ledger row by row, the columns of the table, and the views with their definitions. */
const everything = async (database: string) => ({
    ledger: Object.fromEntries(await Promise.all(LEDGER.map(async table => [table, await rows(database, `select * from ${table} order by 1, 2`)]))),
    columns: await rows(database, "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'customer' order by ordinal_position"),
    views: await rows(database, "select c.relname as view, pg_get_viewdef(c.oid) as definition from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' order by 1"),
});

interface Ended {
    code: number | null;
    /** Everything that the program printed, to either output. */
    said: string;
}

/** The Java runner as a host calls it, with the script as a file. */
function runner(database: string, script: Packed, ...options: string[]): Ended {
    const result = spawnSync('java', programArguments(server().connection(database), database, [...options, script.file]), { encoding: 'utf8' });
    return { code: result.status, said: result.stdout + result.stderr };
}

/** The library as an application calls it at its start: the script of the class path, sent when the database does not hold its fingerprint, and then the check. */
function library(database: string, script: Packed, ...options: string[]): Ended {
    const [, classPath, ...rest] = programArguments(server().connection(database), database, [...options, '--packed']);
    const result = spawnSync('java', ['-cp', [classPath, script.folder].join(path.delimiter), ...rest], { encoding: 'utf8' });
    return { code: result.status, said: result.stdout + result.stderr };
}

/** psql, as the page for hosts says: it stops at the first error, which is the one of the script. */
function psql(database: string, script: Packed, parameters: Record<string, string> = {}): Ended {
    const { host, port, user } = server().connection(database);
    const program = path.join(server().installation.bin, process.platform === 'win32' ? 'psql.exe' : 'psql');
    const all = { schema: 'public', ...parameters };
    const settings = [`-c migace.parameters=${Object.keys(all).join(',')}`, ...Object.entries(all).map(([name, value]) => `-c migace.${name}=${value}`)];
    const result = spawnSync(program, ['-X', '-q', '-o', os.devNull, '-h', host, '-p', String(port), '-U', user, '-d', database, '-f', script.file],
        { encoding: 'utf8', env: { ...process.env, PGOPTIONS: settings.join(' ') } });
    return { code: result.status, said: result.stdout + result.stderr };
}

const WAYS: Array<[string, (database: string, script: Packed) => Ended]> = [
    ['the runner', (database, script) => runner(database, script)],
    ['psql', (database, script) => psql(database, script)],
    ['the library', (database, script) => library(database, script)],
];

// M7.31-AC-05
describe.skipIf(!hasJdk).each(PLAYS)('An older script on a database that has been further: $name', ({ scripts, says }) => {
    test.each(WAYS)('with %s it changes nothing, stores nothing, and says which of the two is older and what to do', async (_, way) => {
        const { older, newer } = await scripts();
        const database = await installedWith(newer);
        const before = await everything(database);

        const ended = way(database, older);

        expect(ended.code, ended.said).not.toBe(0);
        expect(ended.said).toContain(says(older, newer, await migratedOn(database)) + NO_WAY_BACK);
        expect(ended.said).not.toMatch(/: replaced|: dropped|Done: |Nothing to do\./);
        expect(await everything(database)).toEqual(before);
    });
});

// M7.31-AC-02, M7.31-AC-04
describe.skipIf(!hasJdk)('A rolling upgrade before its phase finish, and the release before it', () => {
    /** Release 1.4.0 and release 1.5.0 with rolling upgrades: 1.5.0 has one snippet more and a view more, and its phase start has run. */
    async function started(): Promise<{ older: Packed, newer: Packed, database: string }> {
        const older = await packed(FIRST, TABLES, VIEWS_BEFORE, { release: '1.4.0' }, { ha: true });
        const newer = await packed({ ...FIRST, ...SECOND }, withMore('seen_again'), VIEWS_AFTER,
            { release: '1.5.0', releases: [{ release: '1.4.0', fingerprint: older.fingerprint }] }, { ha: true, compatible: [older.fingerprint] });
        const database = await installedWith(older);
        await run(database, newer.script, { phase: 'start' });
        return { older, newer, database };
    }

    test('an instance of the release before that comes back and migrates at its start changes nothing, checks in place of migrating, and ends well: it is meant to run there', async () => {
        const { older, newer, database } = await started();
        const before = await everything(database);
        const day = await migratedOn(database);

        const whole = library(database, older);
        const phase = library(database, older, '--phase', 'start');

        for (const ended of [whole, phase]) {
            expect(ended.code, ended.said).toBe(0);
            expect(ended.said).toContain(`The migration script of this build did not run, and the schema suits this build as it is. This database is at release 1.4.0 (${older.fingerprint}), migrated on ${day}. `
                + `An upgrade to a later release has started on it: ${newer.fingerprint}. This script is release 1.4.0 (${older.fingerprint}), the one that the upgrade started from, which is older.`);
            expect(ended.said).toContain(`The schema "public" is up to date: ${older.fingerprint}.`);
        }
        expect(await everything(database)).toEqual(before);
    });

    test('a host who runs the script of the release before is refused with every phase, by the runner and by psql', async () => {
        const { older, database } = await started();
        const before = await everything(database);

        const ended = [runner(database, older), runner(database, older, '--phase', 'start'), runner(database, older, '--phase', 'finish'),
            psql(database, older), psql(database, older, { phase: 'start' }), psql(database, older, { phase: 'finish' })];

        for (const each of ended) {
            expect(each.code, each.said).not.toBe(0);
            expect(each.said).toContain('An upgrade to a later release has started on it');
        }
        expect(await everything(database)).toEqual(before);
    });

    test('after the phase finish the instance of the release before does not start: its script is refused, and so is its check', async () => {
        const { older, newer, database } = await started();
        await run(database, newer.script, { phase: 'finish' });
        const before = await everything(database);

        const ended = library(database, older, '--phase', 'start');

        expect(ended.code, ended.said).toBe(1);
        expect(ended.said).toContain(`This database is at release 1.5.0 (${newer.fingerprint}), migrated on ${await migratedOn(database)}. This script is release 1.4.0 (${older.fingerprint}), which is older. ${NO_WAY_BACK}`);
        expect(await everything(database)).toEqual(before);
    });
});

// M7.31-AC-02
describe.skipIf(!hasJdk)('What the commands of a host say on a database that has been further', () => {
    test('status says it in its first lines and lists no part, and a dry run ends with the same words', async () => {
        const { older, newer } = await PLAYS[0].scripts();
        const database = await installedWith(newer);
        const { host, port, user } = server().connection(database);
        const refusal = PLAYS[0].says(older, newer, await migratedOn(database)) + NO_WAY_BACK;
        const [, classPath] = programArguments(server().connection(database), database, []);
        const command = (name: string, ...options: string[]) => {
            const result = spawnSync('java', ['-cp', classPath, 'org.openbrod.migace.Main', name, '--url', `jdbc:postgresql://${host}:${port}/${database}`, '--user', user, '--schema', 'public', ...options, older.file],
                { encoding: 'utf8' });
            return { code: result.status, out: result.stdout.split(/\r?\n/).filter(line => line.length > 0), err: result.stderr.trim() };
        };

        const status = command('status');
        const dry = command('migrate', '--dry-run');

        expect(status.out).toEqual([`The database jdbc:postgresql://${host}:${port}/${database}, the schema public.`, refusal]);
        expect(status.code).toBe(0);
        expect(dry.out).toEqual([`The full run of migration-script-pg.sql would change the database jdbc:postgresql://${host}:${port}/${database}, the schema public, as the user ${user}.`]);
        expect(dry.err).toBe(refusal);
        expect(dry.code).toBe(1);
    });
});

test.skipIf(hasJdk)('No JDK found: the tests of an older script on a real server are left out', () => undefined);
