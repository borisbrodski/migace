import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { findPostgresql, startTemporaryServer, type TemporaryServer } from '@openbrod/migace-postgresql';
import { temporaryFolder } from '../../tools/testing/temporary-folder.js';
import { applicationJar, type DatabaseAddress, entriesOf, gradle, MAVEN_VERSION, nextState, ROOT, runApplication, sampleCopy, STAGING, startApplication, VERSION } from './support.js';

const SAMPLE = 'spring-boot-bookshop';
const BOOK = { title: 'The Trial', author: 'Franz Kafka', priceCents: 1290, stock: 3 };
/** The first start on a new database: the application is told that it may install. */
const INSTALL = '--bookshop.database=install';

/**
 * The builds of the two states of the sample: the sample as it is, which is the bookshop, and its next state, in
 * which a book has a language. Each is made once, in a copy outside the repository.
 */
const built: { first?: string, second?: string } = {};

function first(): string {
    built.first ??= (() => {
        const folder = sampleCopy(SAMPLE);
        const { code, output } = gradle(folder, 'build');
        if (code !== 0) {
            throw new Error(`The build of the sample failed:\n${output}`);
        }
        fs.writeFileSync(path.join(folder, 'build-output.txt'), output);
        return folder;
    })();
    return built.first;
}

function second(): string {
    built.second ??= (() => {
        const folder = sampleCopy(SAMPLE, nextState(SAMPLE));
        const { code, output } = gradle(folder, 'build');
        if (code !== 0) {
            throw new Error(`The build of the next state of the sample failed:\n${output}`);
        }
        return folder;
    })();
    return built.second;
}

async function post(address: string, book: object, table = 'books'): Promise<Record<string, unknown>> {
    const answer = await fetch(`${address}/${table}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(book) });
    expect(answer.status).toBe(201);
    return await answer.json() as Record<string, unknown>;
}

async function read(address: string, id: unknown, table = 'books'): Promise<Record<string, unknown>> {
    const answer = await fetch(`${address}/${table}/${String(id)}`);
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
        const folder = first();
        const output = fs.readFileSync(path.join(folder, 'build-output.txt'), 'utf8');

        expect(output).toContain('Proven with 1 baseline.');
        // M7.25-AC-07: the schema file that Hibernate wrote is what the snippets of the bookshop make of its baseline.
        expect(output).toMatch(/1\.0\.0 +migrated: 10 snippets, 22 parts +ok/);
        expect(output).toMatch(/1\.0\.0 +compared: A = B +ok/);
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
        const refused = await runApplication(applicationJar(first()), await database());

        expect(refused.code).not.toBe(0);
        expect(refused.log).toContain('is empty: it has no ledger of MIG-Ace and no table.');
        expect(refused.log).toContain('allow the install: the parameter install=yes, which a runner takes as --install and the Java API as installIfEmpty().');
    });

    test('the application installs an empty database at its start when it is told to, Hibernate finds the schema that it expects, and a request reads a book', async () => {
        const application = await startApplication(applicationJar(first()), await database(), INSTALL);
        try {
            expect(application.log()).toContain('Installed. Every snippet is recorded as included.');
            expect(application.log()).toMatch(/The schema of the connection is up to date: s1:[0-9a-f]{64}\./);

            const added = await post(application.address, BOOK);

            expect(await read(application.address, added.id)).toEqual({ id: added.id, ...BOOK });
        } finally {
            await application.stop();
        }
    });

    // M7.25-AC-07
    test('every table of the bookshop has an address that writes a row and one that reads it, and the trigger of the bookshop keeps the total of an order', async () => {
        const application = await startApplication(applicationJar(first()), await database(), INSTALL);
        try {
            const { address } = application;
            const written = async (table: string, row: Record<string, unknown>): Promise<Record<string, unknown>> => {
                const added = await post(address, row, table);
                expect(added, table).toMatchObject(row);
                expect(await read(address, added.id, table), table).toEqual(added);
                return added;
            };

            const customer = await written('customers', { name: 'Ada', email: 'ada@example.org', loyaltyLevel: 'GOLD' });
            const book = await written('books', BOOK);
            const status = await written('order-statuses', { id: 6, code: 'RETURNED', label: 'Returned' });
            const order = await written('orders', { customerId: customer.id, statusId: status.id, shipBy: '2027-01-15' });
            const item = await written('order-items', { orderId: order.id, bookId: book.id, quantity: 2 });
            await written('reviews', { bookId: book.id, customerId: customer.id, stars: 5, text: 'Read it twice.' });

            expect(item.priceCents).toBe(BOOK.priceCents);
            // The statuses that a new database has from its first day are there, and the trigger of schema/ has written the total.
            expect(await read(address, 1, 'order-statuses')).toEqual({ id: 1, code: 'OPEN', label: 'Open' });
            expect((await read(address, order.id, 'orders')).totalCents).toBe(2 * BOOK.priceCents);
            // A row that names a row which is not there is refused as a wrong request, and a key that no row has is not found.
            const wrong = await fetch(`${address}/reviews`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bookId: 999999, customerId: customer.id, stars: 3 }) });
            expect(wrong.status).toBe(400);
            expect((await fetch(`${address}/customers/999999`)).status).toBe(404);
        } finally {
            await application.stop();
        }
    });

    // M7.25-AC-07: the sample and examples/bookshop are one schema, so the sample serves a database of the bookshop.
    test.each([
        ['installed', false],
        ['upgraded from its baseline 1.0.0, which has rows', true],
    ])('the application starts on a database that the script of examples/bookshop %s, runs no part there, and reads and writes', async (_what, upgraded) => {
        const address = await database();
        const folder = temporaryFolder('migace-sample-bookshop-');
        fs.cpSync(path.join(ROOT, 'examples/bookshop'), path.join(folder, 'bookshop'), { recursive: true });
        const script = path.join(folder, 'migration-script-pg.sql');
        const compiled = spawnSync(process.execPath, [path.join(ROOT, 'cli/bin/mig.mjs'), 'compile', '--output', script], { cwd: path.join(folder, 'bookshop'), encoding: 'utf8' });
        expect(compiled.status, compiled.stderr).toBe(0);
        const psql = (file: string, ...more: string[]): string => {
            const ran = spawnSync(path.join(findPostgresql().bin, 'psql'), ['-X', '-q', '-h', address.host, '-p', String(address.port), '-U', address.user, '-d', address.database, '-v', 'ON_ERROR_STOP=1', '-f', file, ...more],
                { encoding: 'utf8', env: { ...process.env, PGOPTIONS: '-c migace.parameters=schema,install -c migace.schema=public -c migace.install=yes' } });
            expect(ran.status, ran.stderr).toBe(0);
            return ran.stderr;
        };
        if (upgraded) {
            // The dump names a setting that only a newer PostgreSQL knows: psql goes on behind it.
            // The dump sets a limit that only PostgreSQL 17 and later know, and that no load needs.
            const dump = path.join(folder, '1.0.0.sql');
            fs.writeFileSync(dump, fs.readFileSync(path.join(ROOT, 'examples/bookshop/baselines/1.0.0/1.0.0.sql'), 'utf8').replace(/^SET transaction_timeout\b.*$/m, ''));
            // The rows of the baseline were written by hand, with keys that its sequence never gave out. A shop with
            // an application has its sequence behind its rows.
            psql(dump, '-c', "select setval('public.bookshop_seq', 1000)");
        }
        expect(psql(script)).toContain(upgraded ? '20260907-1000-customer-email, part rename-mail: done' : 'Installed. Every snippet is recorded as included.');

        const application = await startApplication(applicationJar(first()), address);
        try {
            expect(application.log()).not.toMatch(/, part [\w-]+: done/);
            expect(await read(application.address, 4, 'order-statuses')).toEqual({ id: 4, code: 'CANCELLED', label: 'Cancelled' });
            const added = await post(application.address, BOOK);
            expect(await read(application.address, added.id)).toEqual({ id: added.id, ...BOOK });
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
        expect(refused.log).toMatch(/SchemaOutOfDateException: The schema of the connection is not at the state of this application: the database holds the fingerprint s1:[0-9a-f]{64}, and this build has s1:[0-9a-f]{64}\. Which of the two is the newer one, they do not say\. If this build is newer, run its migration script first\. If the database is newer, start the build that it was migrated with, or a later one\./);
        // M7.16-AC-04: the check says it as one line of the level of an error, before the stack trace of the start that failed.
        expect(refused.log).toMatch(/^.*\bERROR\b.*MigAceCheck\s*: The schema of the connection is not at the state of this application: the database holds the fingerprint s1:[0-9a-f]{64}, and this build has s1:[0-9a-f]{64}\. Which of the two is the newer one, they do not say\. If this build is newer, run its migration script first\. If the database is newer, start the build that it was migrated with, or a later one\.\r?$/m);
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
