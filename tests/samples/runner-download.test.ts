import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTemporaryServer, type TemporaryServer } from '@openbrod/migace-postgresql';
import { entriesOf, MAVEN_VERSION, ROOT, STAGING, VERSION } from './support.js';
import { temporaryFolder } from '../../tools/testing/temporary-folder.js';

/**
 * M9.6-AC-14: the download of a host, as it is staged. It is unpacked into an empty folder, and its start script
 * upgrades a real PostgreSQL with the scripts of two releases of the sample: an install, then the two phases of a
 * rolling upgrade. Nothing but the unpacked folder, a Java and the scripts is used: no build tool, no cluster.
 */
const WINDOWS = process.platform === 'win32';
const FOLDER = `migace-runner-${MAVEN_VERSION}`;
const SAMPLE = path.join(ROOT, 'samples', 'spring-boot-bookshop');
const SETTINGS = 'name: bookshop\nha:\n  enabled: true\n';

const folders: string[] = [];
const temporary = (name: string) => folders[folders.push(temporaryFolder(`migace-download-${name}-`)) - 1];

/** Runs a program and gives what it wrote. A program of Windows is started by a shell there. */
function ran(program: string, args: string[], cwd: string, env: Record<string, string> = {}): { code: number | null, out: string, err: string } {
    const result = spawnSync(program, args, { cwd, encoding: 'utf8', shell: WINDOWS, env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024 });
    if (result.error) {
        throw result.error;
    }
    return { code: result.status, out: result.stdout.replace(/\r\n/g, '\n'), err: result.stderr.replace(/\r\n/g, '\n') };
}

function done(program: string, args: string[], cwd: string): string {
    const { code, out, err } = ran(program, args, cwd);
    if (code !== 0) {
        throw new Error(`${program} ${args.join(' ')} ended with ${code} in ${cwd}:\n${err}${out}`);
    }
    return out;
}

/** The pages of the host that show these commands, and their blocks that a run stands behind: each has the comment before it. */
const PAGES = path.join(ROOT, 'website/src/pages/docs/host');
const blocksOfThePages = (): Array<{ page: string, text: string }> => (fs.existsSync(PAGES) ? fs.readdirSync(PAGES).filter(name => name.endsWith('.md')).sort() : [])
    .flatMap(page => [...fs.readFileSync(path.join(PAGES, page), 'utf8').matchAll(/<!-- from the run of the download -->\n```text\n([^]*?)\n```/g)].map(([, text]) => ({ page, text })));

/**
 * A line of the page or of the transcript without what differs between the page and a run: the address of the database,
 * the user, the folder of the download, and the digits of a fingerprint.
 */
const withoutTheRun = (line: string) => line
    .replace(/jdbc:postgresql:\/\/[^\s,]+/g, 'jdbc:…').replace(/\bs1:[0-9a-f]+…?/g, 's1:…')
    .replace(/as the user [^\s.]+\./, 'as the user ….').replace(/[^\s]*migace-runner-[^/\\\s]+[/\\]migace-runner\.yaml/g, '…/migace-runner.yaml')
    // The name of the connection and the folder of a script that is named are those of the page or of the test.
    .replace(/--connection \S+/, '--connection …').replace(/the connection "[^"]+"/, 'the connection "…"').replace(/ \S*[/\\]migration-script-pg\.sql$/, ' …/migration-script-pg.sql')
    .replace(/of the database \S+ is empty/, 'of the database … is empty').trimEnd();

describe('The download of the runner on a real PostgreSQL', () => {
    let server: TemporaryServer;
    /** The unpacked folder, and the scripts of the two releases of the sample, each with its two files next to it. */
    let home: string;
    let scripts: { first: string, second: string };

    /** What was typed and printed, in order: `build/download-report/transcript.txt`. The page of the host is written from it. */
    const transcript: string[] = [];
    const runner = (...args: string[]) => {
        const said = ran(path.join(home, 'bin', WINDOWS ? 'migace-runner.bat' : 'migace-runner'), args, home);
        transcript.push(`$ bin/migace-runner ${args.join(' ')}\n${said.out}${said.err}(exit code ${said.code})\n`);
        return said;
    };
    const give = (release: string) => {
        for (const file of fs.readdirSync(release)) {
            fs.copyFileSync(path.join(release, file), path.join(home, file));
        }
    };

    beforeAll(async () => {
        server = await startTemporaryServer();
        await server.createDatabase('bookshop_of_a_host');

        // The download: the tar where a tar keeps the right to run the script, unpacked from a copy next to it.
        const unpacked = temporary('unpacked');
        fs.copyFileSync(path.join(STAGING, 'runner', `${FOLDER}.tar.gz`), path.join(unpacked, 'download.tar.gz'));
        done('tar', ['-xzf', 'download.tar.gz'], unpacked);
        // The folder as the system names it: on macOS the temporary folder is reached through a link, and the runner prints where it really is.
        home = fs.realpathSync(path.join(unpacked, FOLDER));

        // The scripts, as the developers of the sample would hand them over: built with the staged command, in two states.
        const project = temporary('project');
        fs.cpSync(path.join(SAMPLE, 'src/main/migace'), path.join(project, 'migace'), { recursive: true });
        const migace = path.join(project, 'migace');
        fs.writeFileSync(path.join(project, 'package.json'), '{ "name": "scripts-of-the-sample", "private": true }\n');
        done(WINDOWS ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund', path.join(STAGING, 'npm', `migace-${VERSION}.tgz`)], project);
        const mig = (...args: string[]) => done(process.execPath, [path.join(project, 'node_modules/migace/bin/mig.mjs'), ...args], migace);
        const out = temporary('scripts');
        // The first state: the schema without the snippet of today, released as 1.0.0 in a project with rolling upgrades.
        const later = fs.readdirSync(path.join(migace, 'migrations')).map(file => [file, fs.readFileSync(path.join(migace, 'migrations', file))] as const);
        const schemaOfToday = temporary('schema');
        fs.cpSync(path.join(migace, 'schema'), schemaOfToday, { recursive: true });
        fs.cpSync(path.join(SAMPLE, 'first-state/src/main/migace/schema'), path.join(migace, 'schema'), { recursive: true });
        later.forEach(([file]) => fs.rmSync(path.join(migace, 'migrations', file)));
        fs.writeFileSync(path.join(migace, 'migace.yaml'), SETTINGS);
        fs.rmSync(path.join(migace, 'releases/1.0.0.yaml'));
        mig('release', '1.0.0', '--ha-relevant');
        fs.writeFileSync(path.join(migace, 'migace.yaml'), `${SETTINGS}  baseline: 1.0.0\n`);
        mig('compile', '--output', path.join(out, 'first', 'migration-script-pg.sql'));
        // The second state: the sample as it is, with its snippet.
        fs.cpSync(schemaOfToday, path.join(migace, 'schema'), { recursive: true });
        later.forEach(([file, text]) => fs.writeFileSync(path.join(migace, 'migrations', file), text));
        mig('release', '1.1.0', '--ha-relevant');
        mig('compile', '--output', path.join(out, 'second', 'migration-script-pg.sql'));
        scripts = { first: path.join(out, 'first'), second: path.join(out, 'second') };
    });

    afterAll(async () => {
        fs.mkdirSync(path.join(ROOT, 'build/download-report'), { recursive: true });
        fs.writeFileSync(path.join(ROOT, 'build/download-report/transcript.txt'), transcript.join('\n'));
        await server?.stop();
        folders.forEach(folder => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 }));
    });

    test('the zip holds the same files as the tar', () => {
        const inZip = entriesOf(path.join(STAGING, 'runner', `${FOLDER}.zip`)).filter(name => !name.endsWith('/')).sort();
        const unpackedFiles = (fs.readdirSync(home, { recursive: true, encoding: 'utf8' }) as string[])
            .filter(name => fs.statSync(path.join(home, name)).isFile()).map(name => `${FOLDER}/${name.split(path.sep).join('/')}`).sort();

        expect(inZip).toEqual(unpackedFiles);
        expect(unpackedFiles).toEqual(expect.arrayContaining([`${FOLDER}/README.txt`, `${FOLDER}/bin/migace-runner`, `${FOLDER}/bin/migace-runner.bat`, `${FOLDER}/lib/migace-runner.jar`]));
    });

    test('init writes the file of connections, and config reads it without a password', () => {
        const wrote = runner('init');
        expect(wrote.err).toBe('');
        expect(wrote.out).toContain(`Wrote ${path.join(home, 'migace-runner.yaml')}.`);
        expect(runner('init').code).toBe(1);

        // The host edits the file: the database of the test, whose user needs no password.
        const { host, port, user } = server.connection('bookshop_of_a_host');
        fs.writeFileSync(path.join(home, 'migace-runner.yaml'), `connections:\n  production:\n    url: jdbc:postgresql://${host}:${port}/bookshop_of_a_host\n    user: ${user}\n`);
        const config = runner('config', '--connection', 'production');

        expect(config.err).toBe('');
        expect(config.out).toContain(`url         jdbc:postgresql://${host}:${port}/bookshop_of_a_host  (migace-runner.yaml:3)`);
        expect(config.code).toBe(0);
    });

    test('status of an empty database names the release of the script and what a full run would do, and changes nothing', () => {
        give(scripts.first);

        const status = runner('status', '--connection', 'production');

        expect(status.err).toBe('');
        expect(status.out).toContain('It is empty: it has no table and no ledger of MIG-Ace.');
        expect(status.out).toMatch(/The script migration-script-pg\.sql is 1\.0\.0 \(s1:[0-9a-f]{64}\)\./);
        expect(status.out).toContain('An install builds the schema of this script. No part runs then: each is recorded as included.');
        expect(status.out).not.toContain('Nothing is left to run.');
        expect(status.code).toBe(0);
        // A run without --install stops on the empty database, which proves that status left it empty.
        const stopped = runner('migrate', '--connection', 'production', '--yes');
        expect(stopped.code).toBe(1);
        expect(stopped.err).toContain('is empty');
    });

    test('migrate with --install installs the first release, and without a keyboard it needs --yes', () => {
        const unasked = runner('migrate', '--connection', 'production', '--install');
        expect(unasked.code).toBe(2);
        expect(unasked.err).toContain('This run has no keyboard to ask at. Give --yes');

        const installed = runner('migrate', '--connection', 'production', '--install', '--yes');

        expect(installed.out).toContain('The full run of migration-script-pg.sql will change the database of the connection "production": ');
        expect(installed.code, installed.err + installed.out).toBe(0);
        const status = runner('status', '--connection', 'production');
        expect(status.out).toMatch(/It is finished at 1\.0\.0 \(s1:[0-9a-f]{64}\)\./);
        expect(status.out).toContain('Nothing is left to run.');
        expect(runner('check', '--connection', 'production').code).toBe(0);
    });

    test('with the script of the next release, status names the parts of each phase, and start and finish run them', () => {
        give(scripts.second);

        const before = runner('status', '--connection', 'production');
        expect(before.out).toMatch(/It is finished at 1\.0\.0 \(s1:[0-9a-f]{64}\)\./);
        expect(before.out).toMatch(/The phase start has \d+ parts? to run:\n {2}20261222-1051-book-language, part /);
        // The application of the release before still passes its check; the one of this release does not yet.
        expect(runner('check', '--connection', 'production').code).toBe(1);

        // M7.21-AC-29: the script itself says what the phase would run, and changes nothing.
        const dry = runner('start', '--connection', 'production', '--dry-run');
        expect(dry.err).toBe('');
        expect(dry.out).toContain('migration-script-pg.sql would change the database of the connection "production": ');
        expect(dry.out).toMatch(/\n20261222-1051-book-language, part \S+: would run \(phase start\)\n/);
        expect(dry.out).toMatch(/\nDry run of the phase start: \d+ parts? would run\. Nothing was changed\.\n$/);
        expect(dry.code).toBe(0);
        expect(runner('status', '--connection', 'production').out).toBe(before.out);

        const started = runner('start', '--connection', 'production', '--yes');
        expect(started.code, started.err + started.out).toBe(0);
        // The snippet of the sample has no part of the phase finish. The phase still has to run: it marks the database as finished.
        const between = runner('status', '--connection', 'production');
        expect(between.out).toMatch(/An upgrade to 1\.1\.0 \(s1:[0-9a-f]{64}\) is started and not finished\./);
        expect(between.out).toContain('No part is left to run. The phase finish has not run yet: it marks the database as finished at this release.');
        // Between the phases both versions of the application pass their check: the new one, and the one before with the files of its own release.
        expect(runner('check', '--connection', 'production').code).toBe(0);
        expect(runner('check', '--connection', 'production', path.join(scripts.first, 'migration-script-pg.sql')).code).toBe(0);

        const finished = runner('finish', '--connection', 'production', '--yes');
        expect(finished.code, finished.err + finished.out).toBe(0);
        // M9.6-AC-12: outside a cluster the run says once that nobody checked for older instances.
        expect(finished.out.split('Nobody checks whether older instances of the application still run').length - 1).toBe(1);
        const after = runner('status', '--connection', 'production', '--output', 'json');
        const state = JSON.parse(after.out) as { database: { phase: string }, script: { fingerprint: string }, parts: Array<{ state: string }> };
        expect(state.database.phase).toBe(`finished ${state.script.fingerprint}`);
        expect(state.parts.filter(part => part.state === 'to run' || part.state === 'failed')).toEqual([]);
        expect(runner('check', '--connection', 'production').code).toBe(0);
        // After the phase finish the version before is shut out: its check, with the files of its own release, fails.
        const shutOut = runner('check', '--connection', 'production', path.join(scripts.first, 'migration-script-pg.sql'));
        expect(shutOut.code, shutOut.out + shutOut.err).toBe(1);
    });

    // M10.1-AC-02, M10.1-AC-05: what the pages of the host about an upgrade with the application stopped show.
    test('an upgrade with the application stopped is one run, a second run finds nothing to do, and a database of somebody else is left alone', async () => {
        await server.createDatabase('bookshop_stopped');
        await server.createDatabase('of_somebody_else');
        const { host, port, user } = server.connection('bookshop_stopped');
        fs.appendFileSync(path.join(home, 'migace-runner.yaml'), `  stopped:\n    url: jdbc:postgresql://${host}:${port}/bookshop_stopped\n    user: ${user}\n`
            + `  other:\n    url: jdbc:postgresql://${host}:${port}/of_somebody_else\n    user: ${user}\n`);
        give(scripts.first);
        expect(runner('migrate', '--connection', 'stopped', '--install', '--yes').code).toBe(0);
        give(scripts.second);

        const upgraded = runner('migrate', '--connection', 'stopped', '--yes');

        expect(upgraded.code, upgraded.err + upgraded.out).toBe(0);
        expect(upgraded.out).toContain('20261222-1051-book-language, part book-add-column-language: done');
        // One run does both phases: the database is finished at the release, and its application passes its check.
        expect(runner('status', '--connection', 'stopped').out).toMatch(/It is finished at 1\.1\.0 \(s1:[0-9a-f]{64}\)\.\n.*\nNothing is left to run\./);
        const again = runner('migrate', '--connection', 'stopped', '--yes');
        expect(again.code).toBe(0);
        expect(again.out).toMatch(/The database is up to date: s1:[0-9a-f]{64}\./);

        // A database that has tables and no ledger of MIG-Ace: nothing of the script is run there, with or without --install.
        const client = new pg.Client(server.connection('of_somebody_else'));
        await client.connect();
        await client.query('create table inventory (id integer primary key)');
        await client.end();
        const status = runner('status', '--connection', 'other');
        expect(status.out).toContain('It has no ledger of MIG-Ace: no script of MIG-Ace has run in this schema.');
        expect(status.out).toContain('It does not run here: a schema with objects and no ledger is not one of MIG-Ace, and a run changes nothing in it.');
        expect(status.out).not.toContain('to run');
        for (const options of [['--yes'], ['--install', '--yes']]) {
            const refused = runner('migrate', '--connection', 'other', ...options);
            expect(refused.code, refused.err + refused.out).toBe(1);
        }
        const still = new pg.Client(server.connection('of_somebody_else'));
        await still.connect();
        expect((await still.query("select tablename from pg_tables where schemaname = 'public' order by 1")).rows).toEqual([{ tablename: 'inventory' }]);
        await still.end();
    });

    // M9.6-AC-15: the commands of the page are run here, and what the page shows is what they printed.
    test.runIf(blocksOfThePages().length > 0)('the pages of the host show commands of this run with lines that they printed, in their order', () => {
        const blocks = blocksOfThePages();
        expect(blocks.length).toBeGreaterThanOrEqual(7);
        for (const { page, text } of blocks) {
            const [command, ...lines] = text.split('\n').map(withoutTheRun);
            // A command may be typed several times in a run, such as status: one of the times must have printed these lines.
            const printed = transcript.filter(entry => withoutTheRun(entry.split('\n')[0]) === command).map(entry => entry.split('\n').slice(1).map(withoutTheRun));
            expect(printed.length, `${page}: the run typed no "${command}"`).toBeGreaterThan(0);
            const found = printed.some(said => {
                let from = 0;
                return lines.every(line => {
                    const at = said.indexOf(line, from);
                    from = at + 1;
                    return at >= 0;
                });
            });
            expect(found, `${page}: no run of "${command}" printed these lines in this order:\n${lines.join('\n')}\n\nIt printed:\n${printed.map(said => said.join('\n')).join('\n--\n')}`).toBe(true);
        }
    });
});
