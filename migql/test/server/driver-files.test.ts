import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTemporaryServer, type TemporaryServer } from '@openbrod/migace-postgresql';
import { hasJdk } from './java-program.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';

/**
 * M9.6-AC-06: what the runner does with the password file and the service file of PostgreSQL. Nothing of MIG-Ace
 * reads them: the JDBC driver does, since its version 42.3.2. This test is the record of what works, on a real
 * server that asks one user for a password.
 */
const JAVA_BUILD = fileURLToPath(new URL('../../../clients/java/build', import.meta.url));
const USER = 'with_a_password';
const PASSWORD = 'the-password-of-the-test';
const SCRIPT = '-- @migace script format=1\n-- @migace statement\nselect 1\n';

let server: TemporaryServer;
let folder: string;

/** Runs the runner with a command, in an environment that has nothing of PostgreSQL and no password but what the test gives. */
function runner(args: string[], environment: Record<string, string>): Promise<{ code: number | null, output: string }> {
    const drivers = fs.readdirSync(path.join(JAVA_BUILD, 'driver')).map(file => path.join(JAVA_BUILD, 'driver', file));
    const kept = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(PG|MIGACE_)/.test(name))) as Record<string, string>;
    return new Promise((resolve, reject) => {
        const child = spawn('java', ['-cp', [path.join(JAVA_BUILD, 'libs', 'migace-runner.jar'), ...drivers].join(path.delimiter), 'org.openbrod.migace.Main', ...args],
            { cwd: folder, env: { ...kept, ...environment }, stdio: ['ignore', 'pipe', 'pipe'] });
        let output = '';
        child.stdout.on('data', (data: Buffer) => { output += data.toString('utf8'); });
        child.stderr.on('data', (data: Buffer) => { output += data.toString('utf8'); });
        child.on('error', reject);
        child.on('close', code => resolve({ code, output }));
    });
}

describe.skipIf(!hasJdk)('The runner and the files of PostgreSQL for passwords and services', () => {
    beforeAll(async () => {
        server = await startTemporaryServer();
        await server.createDatabase('bookshop');
        const client = new pg.Client(server.connection('bookshop'));
        await client.connect();
        await client.query(`create role ${USER} login password '${PASSWORD}'`);
        // This one user must give its password; the superuser of the tests still needs none.
        const hba = path.join(server.dataFolder, 'pg_hba.conf');
        fs.writeFileSync(hba, `host all ${USER} 127.0.0.1/32 scram-sha-256\nhost all ${USER} ::1/128 scram-sha-256\n${fs.readFileSync(hba, 'utf8')}`);
        await client.query('select pg_reload_conf()');
        await client.end();
        folder = temporaryFolder('migace-driver-files-');
        fs.writeFileSync(path.join(folder, 'migration-script-pg.sql'), SCRIPT);
    });

    afterAll(async () => {
        await server?.stop();
        if (folder) {
            fs.rmSync(folder, { recursive: true, force: true });
        }
    });

    const url = () => `jdbc:postgresql://${server.host}:${server.port}/bookshop`;
    const passwordFile = (password: string) => {
        const file = path.join(folder, 'pgpass');
        fs.writeFileSync(file, `${server.host}:${server.port}:bookshop:${USER}:${password}\n`, { mode: 0o600 });
        return file;
    };

    test('the server asks this user for a password: without one the run does not connect', async () => {
        const { code, output } = await runner(['migrate', '--url', url(), '--user', USER, '--yes'], {});

        expect(output).toContain('No connection to the database');
        expect(code).toBe(1);
    });

    test('with the password in MIGACE_PASSWORD the run connects', async () => {
        const { code, output } = await runner(['migrate', '--url', url(), '--user', USER, '--yes'], { MIGACE_PASSWORD: PASSWORD });

        expect(output).not.toContain(PASSWORD);
        expect(code, output).toBe(0);
    });

    test('the password file of PostgreSQL, named by PGPASSFILE, is read by the driver: the run connects without a password of its own', async () => {
        const { code, output } = await runner(['migrate', '--url', url(), '--user', USER, '--yes'], { PGPASSFILE: passwordFile(PASSWORD) });

        expect(code, output).toBe(0);
    });

    test('a wrong password in that file is the password that is sent', async () => {
        const { code, output } = await runner(['migrate', '--url', url(), '--user', USER, '--yes'], { PGPASSFILE: passwordFile('another-password') });

        expect(output).toContain('No connection to the database');
        expect(code).toBe(1);
    });

    test('a password that the runner was given wins over the password file', async () => {
        const { code, output } = await runner(['migrate', '--url', url(), '--user', USER, '--yes'], { PGPASSFILE: passwordFile('another-password'), MIGACE_PASSWORD: PASSWORD });

        expect(code, output).toBe(0);
    });

    test('the service file of PostgreSQL, named by PGSERVICEFILE, is read by the driver: an address with a service alone connects', async () => {
        const services = path.join(folder, 'pg_service.conf');
        fs.writeFileSync(services, `[bookshop-test]\nhost=${server.host}\nport=${server.port}\ndbname=bookshop\nuser=${USER}\n`);

        const { code, output } = await runner(['migrate', '--url', 'jdbc:postgresql://?service=bookshop-test', '--yes'], { PGSERVICEFILE: services, PGPASSFILE: passwordFile(PASSWORD) });

        expect(code, output).toBe(0);
        // The line before the run names the address as it was given: the runner does not know what the service resolves to.
        expect(output).toContain('will change the database jdbc:postgresql://?service=bookshop-test, the schema of the session, as the user that the driver takes.');
    });

    test('status works over a service too, and says that the schema has no ledger', async () => {
        const services = path.join(folder, 'pg_service.conf');
        fs.writeFileSync(services, `[bookshop-test]\nhost=${server.host}\nport=${server.port}\ndbname=bookshop\nuser=${USER}\n`);
        fs.writeFileSync(path.join(folder, 'migration-script-pg.json'),
            `{\n  "fingerprint": "s1:${'ab12'.repeat(16)}",\n  "script": "migration-script-pg.sql",\n  "ledger-prefix": "mig_",\n  "format": 3\n}\n`);

        const { code, output } = await runner(['status', '--url', 'jdbc:postgresql://?service=bookshop-test'], { PGSERVICEFILE: services, PGPASSFILE: passwordFile(PASSWORD) });

        expect(output).toContain('It is empty: it has no table and no ledger of MIG-Ace.');
        expect(code, output).toBe(0);
    });
});
