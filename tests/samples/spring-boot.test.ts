import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTemporaryServer, type TemporaryServer } from '@openbrod/migace-postgresql';
import { applicationJar, type DatabaseAddress, entriesOf, firstState, gradle, MAVEN_VERSION, ROOT, runApplication, sampleCopy, STAGING, startApplication, VERSION } from './support.js';

const SAMPLE = 'spring-boot-bookshop';
const BOOK = { title: 'The Trial', author: 'Franz Kafka', priceCents: 1290 };
/** The first start on a new database: the application is told that it may install. */
const INSTALL = '--bookshop.database=install';

/** The builds of the two states of the sample. Each is made once, in a copy outside the repository. */
const built: { first?: string, second?: string } = {};

function second(): string {
    built.second ??= (() => {
        const folder = sampleCopy(SAMPLE);
        const { code, output } = gradle(folder, 'build');
        if (code !== 0) {
            throw new Error(`The build of the sample failed:\n${output}`);
        }
        fs.writeFileSync(path.join(folder, 'build-output.txt'), output);
        return folder;
    })();
    return built.second;
}

function first(): string {
    built.first ??= (() => {
        const folder = sampleCopy(SAMPLE, firstState(SAMPLE));
        const { code, output } = gradle(folder, 'build');
        if (code !== 0) {
            throw new Error(`The build of the first state of the sample failed:\n${output}`);
        }
        return folder;
    })();
    return built.first;
}

async function post(address: string, book: object): Promise<Record<string, unknown>> {
    const answer = await fetch(`${address}/books`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(book) });
    expect(answer.status).toBe(201);
    return await answer.json() as Record<string, unknown>;
}

async function read(address: string, id: unknown): Promise<Record<string, unknown>> {
    const answer = await fetch(`${address}/books/${String(id)}`);
    expect(answer.status).toBe(200);
    return await answer.json() as Record<string, unknown>;
}

// M9.4-AC-01
test('the staging folder is filled: "npm run stage" comes before these tests, and "npm run test:samples" does both', () => {
    expect(fs.existsSync(path.join(STAGING, 'npm', `migace-${VERSION}.tgz`)), `${STAGING} has no npm package of ${VERSION}. Run "npm run stage".`).toBe(true);
    expect(fs.existsSync(path.join(STAGING, 'maven/org/openbrod/migace/migace-runner', MAVEN_VERSION))).toBe(true);
});

describe('The Spring Boot sample, built with the staging folder as its only source of MIG-Ace', () => {
    // M9.4-AC-04
    test('its build proves the migrations and puts the script into the JAR of the application', () => {
        const folder = second();
        const output = fs.readFileSync(path.join(folder, 'build-output.txt'), 'utf8');

        expect(output).toContain('Proven with 1 baseline.');
        expect(output).toMatch(/1\.0\.0 +migrated: 1 snippet, 1 part +ok/);
        const entries = entriesOf(applicationJar(folder));
        expect(entries).toContain('META-INF/migace/migration-script-pg.sql');
        expect(entries).toContain('META-INF/migace/migration-script-pg.json');
        // The runner comes by its coordinates, from the staging folder.
        expect(entries.filter(entry => entry.includes('migace-runner'))).toEqual([`BOOT-INF/lib/migace-runner-${MAVEN_VERSION}.jar`]);
        // The copy of the sample is no part of the repository, and its settings name no folder of it but the staging.
        // On Windows the folder may be on another drive; then there is no relative path at all.
        const fromTheRepository = path.relative(ROOT, folder);
        expect(fromTheRepository.startsWith('..') || path.isAbsolute(fromTheRepository), fromTheRepository).toBe(true);
    });

    // M9.4-AC-03
    test('the schema file of the sample is what Hibernate writes for the entities: a changed entity fails the build until the file is written again', () => {
        const folder = sampleCopy(SAMPLE, copy => {
            const book = path.join(copy, 'src/main/java/shop/Book.java');
            fs.writeFileSync(book, fs.readFileSync(book, 'utf8').replace('@Column(name = "title", nullable = false, length = 200)', '@Column(name = "title", nullable = false, length = 250)'));
        });
        const schema = path.join(folder, 'src/main/migace/schema/101-generated.sql');
        expect(fs.readFileSync(schema, 'utf8')).toContain('title varchar(200) not null');

        const changed = gradle(folder, 'test');
        expect(changed.code).not.toBe(0);
        expect(changed.output).toContain('An entity changed. Run ./gradlew generateSchema, then ./gradlew migMake for the snippet.');

        expect(gradle(folder, 'generateSchema').code).toBe(0);
        expect(fs.readFileSync(schema, 'utf8')).toContain('title varchar(250) not null');
        const again = gradle(folder, 'test');
        expect(again.code, again.output).toBe(0);
    });
});

// The samples run on a real PostgreSQL, the one that is installed, as "npm run test:server" does. On Windows and
// macOS the workflow builds the sample and proves its migrations; the application is started on Linux.
describe.runIf(process.platform === 'linux')('The Spring Boot sample on a real PostgreSQL', () => {
    let server: TemporaryServer;
    let count = 0;

    beforeAll(async () => {
        server = await startTemporaryServer();
    });

    afterAll(async () => {
        await server?.stop();
    });

    async function database(): Promise<DatabaseAddress> {
        const name = `bookshop_${++count}`;
        await server.createDatabase(name);
        const { host, port, user } = server.connection(name);
        return { host, port, user, database: name };
    }

    // M9.4-AC-05, M9.4-AC-08
    // M7.14-AC-11, M7.14-AC-12
    test('the application does not install an empty database unless it is told to: it ends, and says how an install is allowed', async () => {
        const refused = await runApplication(applicationJar(second()), await database());

        expect(refused.code).not.toBe(0);
        expect(refused.log).toContain('is empty: it has no ledger of MIG-Ace and no table.');
        expect(refused.log).toContain('allow the install: the parameter install=yes, which a runner takes as --install and the Java API as installIfEmpty().');
    });

    test('the application installs an empty database at its start when it is told to, Hibernate finds the schema that it expects, and a request reads a book', async () => {
        const application = await startApplication(applicationJar(second()), await database(), INSTALL);
        try {
            expect(application.log()).toContain('Installed. Every snippet is recorded as included.');
            expect(application.log()).toMatch(/The schema of the connection is up to date: s1:[0-9a-f]{64}\./);

            const added = await post(application.address, { ...BOOK, language: 'de' });

            expect(await read(application.address, added.id)).toEqual({ id: added.id, ...BOOK, language: 'de' });
        } finally {
            await application.stop();
        }
    });

    // M9.4-AC-06, M9.4-AC-08
    test('the upgrade: the second state migrates the database of the first at its start, and the rows of the first are still there', async () => {
        const address = await database();
        const before = await startApplication(applicationJar(first()), address, INSTALL);
        let id: unknown;
        try {
            id = (await post(before.address, BOOK)).id;
            expect(await read(before.address, id)).toEqual({ id, ...BOOK });
        } finally {
            await before.stop();
        }

        const after = await startApplication(applicationJar(second()), address);
        try {
            expect(after.log()).toMatch(/book-language, part book-add-column-language: done/);
            expect(await read(after.address, id)).toEqual({ id, ...BOOK, language: null });
            const added = await post(after.address, { ...BOOK, title: 'The Castle', language: 'de' });
            expect((await read(after.address, added.id)).language).toBe('de');
        } finally {
            await after.stop();
        }

        // A second start of the same state sends nothing of the script.
        const again = await startApplication(applicationJar(second()), address);
        try {
            expect(again.log()).toMatch(/The database is up to date: s1:[0-9a-f]{64}\./);
            expect(again.log()).not.toMatch(/part book-add-column-language: done/);
        } finally {
            await again.stop();
        }
    });

    // M7.16-AC-05: a pod of the release before was listed as "Error" after a rollout. A cluster stops a pod with the signal
    // TERM, and lists a container that ends with another code than 0 as an error. Windows has no such signal.
    test.skipIf(process.platform === 'win32')('on the signal with which a cluster stops a pod, the application closes down and ends with the code 0', async () => {
        const address = await database();
        const application = await startApplication(applicationJar(first()), address, INSTALL);

        const code = await application.stop();

        process.stdout.write(`MEASURED the sample on the signal TERM: it ended with the code ${code}\n`);
        expect(code).toBe(0);
        // It closed down in order: the pool of connections to the database was closed, not cut.
        expect(application.log()).toMatch(/HikariPool-1 - Shutdown completed/);
    });

    // M9.4-AC-07
    test('the refusal: an application that only checks does not start on the database of the state before', async () => {
        const address = await database();
        const before = await startApplication(applicationJar(first()), address, INSTALL);
        await before.stop();

        const refused = await runApplication(applicationJar(second()), address, '--bookshop.database=check');

        expect(refused.code).not.toBe(0);
        expect(refused.log).toMatch(/SchemaOutOfDateException: The schema of the connection is not at the state of this application: the database holds the fingerprint s1:[0-9a-f]{64}, and this build has s1:[0-9a-f]{64}\. Run the migration script of this build first\./);
        // M7.16-AC-04: the check says it as one line of the level of an error, before the stack trace of the start that failed.
        expect(refused.log).toMatch(/^.*\bERROR\b.*MigAceCheck\s*: The schema of the connection is not at the state of this application: the database holds the fingerprint s1:[0-9a-f]{64}, and this build has s1:[0-9a-f]{64}\. Run the migration script of this build first\.\r?$/m);
        expect(refused.log).not.toContain('Started BookshopApplication');

        // The same application starts once the database is migrated, also when it only checks.
        const migrating = await startApplication(applicationJar(second()), address);
        await migrating.stop();
        const checking = await startApplication(applicationJar(second()), address, '--bookshop.database=check');
        try {
            expect(checking.log()).toMatch(/The schema of the connection is up to date/);
        } finally {
            await checking.stop();
        }
    });
});
