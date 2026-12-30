import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTemporaryServer, type TemporaryServer } from '@openbrod/migace-postgresql';
import { MAVEN_VERSION, ROOT, sampleCopy, STAGING, VERSION } from './support.js';

/** The JAR of an artifact in the staging folder. A snapshot has the time of its build in the name; the newest is taken. */
function staged(artifact: string): string {
    const folder = path.join(STAGING, 'maven/org/openbrod/migace', artifact, MAVEN_VERSION);
    const jars = fs.readdirSync(folder).filter(name => name.endsWith('.jar') && !/-(sources|javadoc)\.jar$/.test(name)).sort();
    return path.join(folder, jars[jars.length - 1]);
}

/** The PostgreSQL driver, which the build of the Java runner has from Maven Central. */
function driver(): string {
    const folder = path.join(ROOT, 'clients/java/build/driver');
    if (!fs.existsSync(folder)) {
        execFileSync(process.execPath, [path.join(ROOT, 'tools/java.mjs'), 'copyDriver'], { cwd: ROOT, stdio: 'ignore' });
    }
    return path.join(folder, fs.readdirSync(folder).find(name => name.startsWith('postgresql-'))!);
}

// M9.4-AC-09: the sample is used as its README says, with shell scripts. It runs where the samples start their database.
describe.runIf(process.platform === 'linux')('The plain Java sample on a real PostgreSQL', () => {
    let server: TemporaryServer;

    beforeAll(async () => {
        server = await startTemporaryServer();
    });

    afterAll(async () => {
        await server?.stop();
    });

    test('without a build tool: mig compile writes the script, the runner sends it, and the application starts only on a database that was migrated', async () => {
        const folder = sampleCopy('plain-java');
        // The command and the JARs as a stranger gets them: by name, here from the staging folder.
        execFileSync('npm', ['install', '--no-audit', '--no-fund', path.join(STAGING, 'npm', `migace-${VERSION}.tgz`)], { cwd: folder, stdio: 'ignore' });
        fs.mkdirSync(path.join(folder, 'lib'));
        fs.copyFileSync(staged('migace-runner'), path.join(folder, 'lib/migace-runner.jar'));
        fs.copyFileSync(staged('migace-check'), path.join(folder, 'lib/migace-check.jar'));
        fs.copyFileSync(driver(), path.join(folder, 'lib/postgresql.jar'));
        await server.createDatabase('plain_migrated');
        await server.createDatabase('plain_untouched');
        const { host, port, user } = server.connection('plain_migrated');
        const url = (database: string) => `jdbc:postgresql://${host}:${port}/${database}`;
        const script = (name: string, database: string, ...more: string[]) => spawnSync(path.join(folder, name), [url(database), user, ...more], { cwd: folder, encoding: 'utf8' });

        // M7.14-AC-12: without --install a run on an empty database stops and changes nothing.
        const stopped = script('migrate.sh', 'plain_migrated');
        expect(stopped.status).toBe(1);
        expect(stopped.stderr).toContain('is empty: it has no ledger of MIG-Ace and no table.');

        const migrated = script('migrate.sh', 'plain_migrated', '--install');

        expect(migrated.stderr).toBe('');
        expect(migrated.status).toBe(0);
        expect(migrated.stdout).toContain('wrote ../build/migace/migration-script-pg.sql');
        expect(migrated.stdout).toContain('Installed. Every snippet is recorded as included.');

        const started = script('run.sh', 'plain_migrated');
        expect(started.status, started.stderr).toBe(0);
        expect(started.stdout.trim()).toBe('The book stall has 0 books.');

        // A second migration sends nothing of the script.
        expect(script('migrate.sh', 'plain_migrated').stdout).toMatch(/The database is up to date: s1:[0-9a-f]{64}\./);

        const refused = script('run.sh', 'plain_untouched');
        expect(refused.status).toBe(1);
        // M7.16-AC-04: the check writes its message to the log of the platform, which a program without a framework prints
        // to its standard error behind a line with the time. The sample prints nothing of its own.
        expect(refused.stderr.trim().split(/\r?\n/).slice(1)).toEqual(['SEVERE: The schema of the connection is empty: it has no ledger of MIG-Ace and no table. Nothing is installed there unless the caller allows it: '
            + 'MigAce.forSchema(...).installIfEmpty().migrateIfRequired() in the application, or the runner with --install.']);
        // The line before it has the time and the class that logged.
        expect(refused.stderr.trim().split(/\r?\n/)[0]).toMatch(/ org\.openbrod\.migace\.MigAceCheck \w+$/);
        expect(refused.stdout).toBe('');
    });
});
