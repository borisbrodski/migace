import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTemporaryServer, type TemporaryServer } from '@openbrod/migace-postgresql';
import { built, first, FIRST_RELEASE, packed, PROJECT, second } from './rolling.js';
import { applicationJar, type DatabaseAddress, entriesOf, runApplication, startApplication } from './support.js';

const BOOK = { title: 'The Trial', author: 'Franz Kafka', priceCents: 1290, stock: 3 };
/** The release of the first state, as a pattern reads it. */
const RELEASED = FIRST_RELEASE.replaceAll('.', '\\.');

/**
 * The runner as a program, from the JAR of the application. A Spring Boot JAR has its libraries inside, so the
 * launcher of Spring Boot starts the class of the runner: this is the command of the Jobs in a cluster.
 */
function runner(jar: string, database: DatabaseAddress, ...options: string[]): Promise<{ code: number | null, output: string }> {
    return new Promise((resolve, reject) => {
        const child = spawn('java', ['-Xmx256m', '-cp', jar, '-Dloader.main=org.openbrod.migace.Main', 'org.springframework.boot.loader.launch.PropertiesLauncher',
            '--url', `jdbc:postgresql://${database.host}:${database.port}/${database.database}`, '--user', database.user, '--packed', ...options]);
        let output = '';
        child.stdout.on('data', (data: Buffer) => { output += data.toString('utf8'); });
        child.stderr.on('data', (data: Buffer) => { output += data.toString('utf8'); });
        child.on('error', reject);
        child.on('close', code => resolve({ code, output }));
    });
}

async function post(address: string, book: object): Promise<Record<string, unknown>> {
    const answer = await fetch(`${address}/books`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(book) });
    expect(answer.status).toBe(201);
    return await answer.json() as Record<string, unknown>;
}

async function read(address: string, id: unknown): Promise<Record<string, unknown>> {
    const answer = await fetch(`${address}/books/${String(id)}`);
    expect(answer.status).toBe(200);
    return await answer.json() as Record<string, unknown>;
}

/** Sets variables of the environment for the programs that `during` starts, and takes them away again. */
async function withVariables<T>(variables: Record<string, string>, during: () => Promise<T>): Promise<T> {
    Object.assign(process.env, variables);
    try {
        return await during();
    } finally {
        Object.keys(variables).forEach(name => delete process.env[name]);
    }
}

/** The application as a pod runs it: it only checks its schema, a step of the deployment migrates. */
const CHECK = '--bookshop.database=check';

// M7.9-AC-07, M7.9-AC-14: the proof of rolling upgrades in a build with Gradle. It runs on every system.
describe('The Spring Boot sample as a project with rolling upgrades', () => {
    test('the build of the second release proves the rolling upgrade from the first, and its JAR names the setup and the first release as compatible', () => {
        const before = packed(first());
        const after = packed(second());

        expect(built.proof).toMatch(new RegExp(`ha ${RELEASED} +start: 1 snippet, 1 part; ${RELEASED} still works +ok`));
        expect(built.proof).toMatch(new RegExp(`ha ${RELEASED} +proven from ${RELEASED} in \\d+\\.\\d s +ok`));
        expect(built.proof).toContain('Proven with 1 baseline and 1 walk of a rolling upgrade.');
        // M7.17-AC-01: the first build is at its release and says so; the second is built between two releases.
        expect(before).toMatchObject({ name: 'bookshop', release: FIRST_RELEASE, compatible: [] });
        expect(after).toMatchObject({ name: 'bookshop', compatible: [{ release: FIRST_RELEASE, fingerprint: before.fingerprint }] });
        expect(after).not.toHaveProperty('release');
        // The release file of the first state holds the fingerprint of the script that the first build ships.
        expect(fs.readFileSync(path.join(second(), PROJECT, `releases/${FIRST_RELEASE}.yaml`), 'utf8')).toContain(`\nfingerprint: ${before.fingerprint}\nha-relevant: true\n`);
        expect(entriesOf(applicationJar(second()))).toContain('META-INF/migace/migration-script-pg.json');
    });
});

// As the other samples: the application is started on a real PostgreSQL on Linux; Windows and macOS build and prove.
describe.runIf(process.platform === 'linux')('The rolling upgrade of the Spring Boot sample on a real PostgreSQL', () => {
    let server: TemporaryServer;

    beforeAll(async () => {
        server = await startTemporaryServer();
    });

    afterAll(async () => {
        await server?.stop();
    });

    async function database(name: string): Promise<DatabaseAddress> {
        await server.createDatabase(name);
        const { host, port, user } = server.connection(name);
        return { host, port, user, database: name };
    }

    // M7.10-AC-13, M7.10-AC-14, M7.10-AC-15, without a cluster: what the two releases do on one database.
    test('a rolling upgrade on a real PostgreSQL: the first release keeps serving through the phase start, both releases serve side by side, and after the phase finish only the second one starts', async () => {
        const [oldJar, newJar] = [applicationJar(first()), applicationJar(second())];
        const [oldFingerprint, newFingerprint] = [packed(first()).fingerprint, packed(second()).fingerprint];
        const address = await database('rolling');
        expect((await runner(oldJar, address, '--install')).code).toBe(0);
        const old = await startApplication(oldJar, address, CHECK);
        try {
            const first = await post(old.address, BOOK);

            // Three runners ask for the phase start at the same time, as three pods would. Each part runs once.
            const starts = await Promise.all([1, 2, 3].map(() => runner(newJar, address, '--phase', 'start')));
            // What each runner said goes with a failure: run 53011526614 failed here once, on Linux, and nothing told why.
            expect(starts.map(each => each.code), starts.map((each, at) => `runner ${at + 1}, code ${each.code}:\n${each.output}`).join('\n')).toEqual([0, 0, 0]);
            expect(starts.filter(each => each.output.includes('part book-add-column-language: done'))).toHaveLength(1);

            // The instance of the first release reads and writes on the started schema.
            expect(await read(old.address, first.id)).toEqual({ id: first.id, ...BOOK });
            const second = await post(old.address, { ...BOOK, title: 'The Castle' });

            // A pod of the first release that restarts now still passes its check, and a pod of the second release starts.
            const restarted = await startApplication(oldJar, address, CHECK);
            const fresh = await startApplication(newJar, address, CHECK);
            try {
                expect(await read(fresh.address, second.id)).toEqual({ id: second.id, ...BOOK, title: 'The Castle', language: null });
                const third = await post(fresh.address, { ...BOOK, title: 'Amerika', language: 'de' });
                expect(await read(restarted.address, third.id)).toEqual({ id: third.id, ...BOOK, title: 'Amerika' });

                // M7.31-AC-03, M7.31-AC-04: an instance of the first release that migrates at its start comes up once more. Its script
                // finds a database that has been further and changes nothing, and the instance starts: it is meant to run here.
                // The phase finish below runs only on a database that is still started at the second release.
                const migrating = await startApplication(oldJar, address);
                try {
                    expect(migrating.log()).toContain('The migration script of this build did not run, and the schema suits this build as it is.');
                    expect(migrating.log()).toContain(`An upgrade to a later release has started on it: ${newFingerprint}.`);
                    expect(await read(migrating.address, third.id)).toEqual({ id: third.id, ...BOOK, title: 'Amerika' });
                } finally {
                    await migrating.stop();
                }

                // The phase finish, outside a cluster: nobody is asked, and the run says so.
                const finish = await runner(newJar, address, '--phase', 'finish');
                expect(finish.code).toBe(0);
                expect(finish.output.split(/\r?\n/)[0]).toBe('Nobody checks whether older instances of the application still run: this run is not in a cluster.');
                expect(await read(fresh.address, third.id)).toEqual({ id: third.id, ...BOOK, title: 'Amerika', language: 'de' });
            } finally {
                await restarted.stop();
                await fresh.stop();
            }
        } finally {
            await old.stop();
        }

        // After the phase finish a pod of the first release does not start, and its log names the two builds with their fingerprints.
        const refused = await runApplication(oldJar, address, CHECK);
        expect(refused.code).not.toBe(0);
        // M7.24-AC-12: the database knows the first release as an older one, so the message says which of the two is behind.
        expect(refused.log).toMatch(new RegExp(`This database is at a build after release ${RELEASED} \\(${newFingerprint}\\), migrated on \\d{4}-\\d\\d-\\d\\d\\. `
            + `This build is release ${RELEASED} \\(${oldFingerprint}\\), which is older\\. Start the build that this database was migrated with or a later one\\.`));
        // M7.31-AC-03: the same for an instance of the first release that migrates at its start, which is a rollback of the
        // application. Its script changes nothing, and the application does not start.
        const back = await runApplication(oldJar, address);
        expect(back.code).not.toBe(0);
        expect(back.log).toMatch(new RegExp(`This database is at a build after release ${RELEASED} \\(${newFingerprint}\\), migrated on \\d{4}-\\d\\d-\\d\\d\\. `
            + `This script is release ${RELEASED} \\(${oldFingerprint}\\), which is older\\. Start the version of the application that this database is at, or a later one: `
            + 'MIG-Ace has no way back to an older release\\. This run changed nothing\\.'));
        expect(back.log).not.toContain('Started BookshopApplication');
        // The database is still the one of the second release, with everything that only that release has.
        const after = await startApplication(newJar, address, CHECK);
        await after.stop();
    });

    // M7.10-AC-01, M7.10-AC-18, without a cluster: the variables that a pod template hands to the container.
    test('in a pod, the application starts only with the two variables of its marks', async () => {
        const jar = applicationJar(second());
        const address = await database('marks');
        expect((await runner(jar, address, '--install')).code).toBe(0);
        const pod = { KUBERNETES_SERVICE_HOST: '10.96.0.1' };

        const without = await withVariables(pod, () => runApplication(jar, address, CHECK));
        const wrong = await withVariables({ ...pod, MIGACE_SETUP: 'bookshop', MIGACE_FINGERPRINT: packed(first()).fingerprint }, () => runApplication(jar, address, CHECK));
        const marked = await withVariables({ ...pod, MIGACE_SETUP: 'bookshop', MIGACE_FINGERPRINT: packed(second()).fingerprint }, () => startApplication(jar, address, CHECK));
        await marked.stop();

        expect(without.code).not.toBe(0);
        expect(without.log).toContain('The variable MIGACE_SETUP is not set: the pod does not say which setup it belongs to.');
        expect(wrong.code).not.toBe(0);
        expect(wrong.log).toContain('the pod template carries the fingerprint of another build');
    });
});
