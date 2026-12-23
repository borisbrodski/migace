import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { compare, differencesText } from '@openbrod/migace-core';
import { fingerprintOf } from '@openbrod/migace-postgresql';
import { BOOKSHOP_MIGRATIONS, scriptOf } from '../script/support.js';
import { LEDGER, useServer } from './support.js';

const JAVA_BUILD = fileURLToPath(new URL('../../../clients/java/build', import.meta.url));
const JAR = path.join(JAVA_BUILD, 'libs', 'migace-runner.jar');
const DRIVER = path.join(JAVA_BUILD, 'driver');
const hasJdk = spawnSync('java', ['-version']).status === 0;

const { bookshop, connect, run, rows, model, server } = useServer();

/** Runs the Java program with the PostgreSQL driver on the class path. */
function java(database: string, scriptFile: string) {
    const drivers = fs.readdirSync(DRIVER).map(file => path.join(DRIVER, file));
    const { host, port, user } = server().connection(database);
    const result = spawnSync('java', ['-cp', [JAR, ...drivers].join(path.delimiter), 'org.openbrod.migace.Main',
        '--url', `jdbc:postgresql://${host}:${port}/${database}`, '--user', user, '--schema', 'public', '--param', 'lock_timeout=30s', scriptFile], { encoding: 'utf8' });
    return { code: result.status, lines: result.stdout.split(/\r?\n/).filter(line => line.length > 0), errors: result.stderr };
}

/** The arguments of the Java program for a database, with more on the class path and its options behind the address. */
function programOf(database: string, options: string[], classPath: string[] = [], user?: string): string[] {
    const drivers = fs.readdirSync(DRIVER).map(file => path.join(DRIVER, file));
    const connection = server().connection(database);
    return ['-cp', [JAR, ...drivers, ...classPath].join(path.delimiter), 'org.openbrod.migace.Main',
        '--url', `jdbc:postgresql://${connection.host}:${connection.port}/${database}`, '--user', user ?? connection.user, '--schema', 'public', ...options];
}

const linesOf = (text: string) => text.split(/\r?\n/).filter(line => line.length > 0);

/** Starts the Java program and gives its end, so that two of them run at the same time. */
function javaStarted(database: string, options: string[], classPath: string[]): Promise<{ code: number | null, lines: string[], errors: string }> {
    return new Promise((resolve, reject) => {
        const child = spawn('java', programOf(database, options, classPath));
        let output = '';
        let errors = '';
        child.stdout.on('data', (data: Buffer) => { output += data.toString('utf8'); });
        child.stderr.on('data', (data: Buffer) => { errors += data.toString('utf8'); });
        child.on('error', reject);
        child.on('close', code => resolve({ code, lines: linesOf(output), errors }));
    });
}

/** The script of the bookshop and its fingerprint file in a folder, as `mig compile` writes them and as a build packs them. */
async function packed(): Promise<{ folder: string, scriptFile: string, fingerprint: string }> {
    const script = await scriptOf(BOOKSHOP_MIGRATIONS);
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-java-'));
    const resources = path.join(folder, 'META-INF', 'migace');
    fs.mkdirSync(resources, { recursive: true });
    const fingerprint = fingerprintOf(script)!;
    fs.writeFileSync(path.join(resources, 'migration-script-pg.sql'), script);
    fs.writeFileSync(path.join(resources, 'migration-script-pg.json'),
        `${JSON.stringify({ fingerprint, script: 'migration-script-pg.sql', 'ledger-prefix': 'mig_', format: 2 }, undefined, 2)}\n`);
    return { folder, scriptFile: path.join(resources, 'migration-script-pg.sql'), fingerprint };
}

// M4.3-AC-16
describe.skipIf(!hasJdk)('The Java program on a real server', () => {
    test('runs the bookshop script with the same notices, model and ledger as the reference runner', async () => {
        const script = await scriptOf(BOOKSHOP_MIGRATIONS);
        const scriptFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'migace-java-')), 'migration-script-pg.sql');
        fs.writeFileSync(scriptFile, script);
        const withReference = await bookshop();
        const withJava = await bookshop();

        const notices = await run(withReference, script);
        const first = java(withJava, scriptFile);

        expect(first.errors).toBe('');
        expect(first.code).toBe(0);
        expect(first.lines).toEqual(notices);
        expect(differencesText(compare(await model(withReference), await model(withJava)))).toBe('');
        expect(await rows(withJava, LEDGER)).toEqual(await rows(withReference, LEDGER));

        const second = java(withJava, scriptFile);
        expect(second.code).toBe(0);
        expect(second.lines[second.lines.length - 1]).toBe('Nothing to do.');
    });

    test('ends with the code 1 and the message of the script when a part fails', async () => {
        const scriptFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'migace-java-')), 'failing.sql');
        fs.writeFileSync(scriptFile, (await scriptOf(BOOKSHOP_MIGRATIONS)).replace('-- @migace script format=1', '-- @migace script format=1\n-- @migace statement label="a label"\nselect 1 / 0'));

        const result = java(await bookshop(), scriptFile);

        expect(result.code).toBe(1);
        expect(result.errors.trim()).toBe('a label: ERROR: division by zero');
    });
});

describe.skipIf(!hasJdk)('The start check on a real server', () => {
    // M9.2-AC-03
    test('reads with a role that may only use the schema and read the meta table, and leaves the ledger as it is', async () => {
        const { scriptFile, fingerprint } = await packed();
        const database = await bookshop();
        await run(database, fs.readFileSync(scriptFile, 'utf8'));
        await rows(database, `do $$ begin if not exists (select 1 from pg_roles where rolname = 'shop_reader') then create role shop_reader login; end if; end $$`);
        await rows(database, 'grant usage on schema public to shop_reader');
        await rows(database, 'grant select on mig_meta to shop_reader');
        const ledger = `select (select count(*) from mig_run) as runs, (select count(*) from mig_log) as log, (select string_agg(key || '=' || value, ', ' order by key) from mig_meta) as meta`;
        const before = await rows(database, ledger);

        const result = spawnSync('java', programOf(database, ['--check', scriptFile], [], 'shop_reader'), { encoding: 'utf8' });

        expect(result.stderr).toBe('');
        expect(result.status).toBe(0);
        expect(linesOf(result.stdout)).toEqual([`The schema "public" is up to date: ${fingerprint}.`]);
        expect(await rows(database, ledger)).toEqual(before);
        // The role has no more than the check needs: a table of the application and the other tables of the ledger are closed to it.
        const reader = await connect(database, 'shop_reader');
        await expect(reader.query('select count(*) from book')).rejects.toThrow(/permission denied/);
        await expect(reader.query('select count(*) from mig_run')).rejects.toThrow(/permission denied/);
        await reader.end();
    });

    // M7.9-AC-C1
    test('leaves a transaction of the caller usable without a savepoint: a missing ledger and a missing right fail no statement', async () => {
        const { folder, scriptFile, fingerprint } = await packed();
        const fingerprintFile = path.join(folder, 'META-INF', 'migace', 'migration-script-pg.json');
        const drivers = fs.readdirSync(DRIVER).map(file => path.join(DRIVER, file));
        /** The check on a connection inside an open transaction that throws on every savepoint call; the program writes before and after it, and commits. */
        const inATransaction = (database: string, schema: string, user?: string) => {
            const connection = server().connection(database);
            const result = spawnSync('java', ['-cp', [JAR, ...drivers].join(path.delimiter), fileURLToPath(new URL('./CheckInATransaction.java', import.meta.url)),
                `jdbc:postgresql://${connection.host}:${connection.port}/${database}`, user ?? connection.user, schema, fingerprintFile], { encoding: 'utf8' });
            // The check logs a schema that is up to date to standard error; an exception of the program would stand there too.
            expect(result.status, result.stderr).toBe(0);
            return linesOf(result.stdout);
        };
        const written = 'committed: before the check, after the check';
        const empty = `empty_${Date.now()}`;
        await server().createDatabase(empty);
        const database = await bookshop();
        await run(database, fs.readFileSync(scriptFile, 'utf8'));
        await rows(database, `do $$ begin if not exists (select 1 from pg_roles where rolname = 'shop_guest') then create role shop_guest login; end if; end $$`);
        await rows(database, 'create schema closed; create table closed.mig_meta (key text, value text)');

        // A table that is not there, and a schema that is not there.
        expect(inATransaction(empty, 'public')).toEqual([
            // M7.14-AC-11: an empty schema is told apart from one that has tables and no ledger.
            'check: SchemaOutOfDateException: The schema "public" is empty: it has no ledger of MIG-Ace and no table. Nothing is installed there unless the caller allows it: MigAce.forSchema(...).installIfEmpty().migrateIfRequired() in the application, or the runner with --install.', written]);
        expect(inATransaction(empty, 'no_such_schema')).toEqual([
            'check: SchemaOutOfDateException: The schema "no_such_schema" has no ledger of MIG-Ace: its table mig_meta is not there. Run the migration script of this build first.', written]);
        // A user who may not read the table, and one who may not use the schema.
        expect(inATransaction(database, 'public', 'shop_guest')).toEqual([
            'check: SchemaCheckException: The fingerprint of the schema "public" cannot be read: the user of the connection has no select on the table mig_meta. '
                + 'The check needs usage on the schema and select on its table mig_meta.', written]);
        expect(inATransaction(database, 'closed', 'shop_guest')).toEqual([
            'check: SchemaCheckException: The fingerprint of the schema "closed" cannot be read: the user of the connection has no usage on the schema. '
                + 'The check needs usage on the schema and select on its table mig_meta.', written]);
        // And a schema that is up to date, and one that is behind.
        expect(inATransaction(database, 'public')).toEqual(['check: up to date', written]);
        expect(fingerprint).toMatch(/^s1:/);
        expect(inATransaction(await bookshop(), 'public')[1]).toBe(written);
    });

    // M9.2-AC-01, M9.2-AC-02
    test('says what is wrong for a schema without a ledger, for another fingerprint, and after a run that failed', async () => {
        const { scriptFile, fingerprint } = await packed();
        const check = (database: string) => spawnSync('java', programOf(database, ['--check', scriptFile]), { encoding: 'utf8' });
        const empty = `empty_${Date.now()}`;
        await server().createDatabase(empty);

        const withoutLedger = check(empty);
        expect(withoutLedger.status).toBe(1);
        expect(withoutLedger.stderr.trim()).toBe('The schema "public" is empty: it has no ledger of MIG-Ace and no table. Nothing is installed there unless the caller allows it: MigAce.forSchema(...).installIfEmpty().migrateIfRequired() in the application, or the runner with --install.');
        // With a table and no ledger the schema is not empty: no script of MIG-Ace has run there.
        await rows(empty, 'create table stranger (id bigint)');
        expect(check(empty).stderr.trim()).toBe('The schema "public" has no ledger of MIG-Ace: its table mig_meta is not there. Run the migration script of this build first.');

        // The bookshop of release 1.0.0 has a ledger and no run: it holds no fingerprint.
        const before = check(await bookshop());
        expect(before.status).toBe(1);
        expect(before.stderr.trim()).toBe('The schema "public" holds no fingerprint: no run of a migration script has ended there without a failure. ' +
            'Run the migration script of this build first.');

        const failing = path.join(path.dirname(scriptFile), 'failing.sql');
        // A failure as a part reports it, placed before the statement that ends the run.
        const end = '-- @migace statement\nselect pg_temp.migace_finish()';
        const made = fs.readFileSync(scriptFile, 'utf8').replace(end,
            `-- @migace statement\nselect pg_temp.migace_fail('u', 'a-snippet', 'a-part', 'v1:0', 1, 1, null, clock_timestamp(), 'XX000', 'made to fail', null, null)\n${end}`);
        expect(made).toContain('made to fail');
        fs.writeFileSync(failing, made);
        const broken = await bookshop();
        const failed = spawnSync('java', programOf(broken, [failing]), { encoding: 'utf8' });
        // The driver of the database puts its own words around the message of the script.
        expect(failed.stderr).toContain('a-snippet, part a-part: made to fail');
        expect(failed.status).toBe(1);
        const afterFailure = check(broken);
        expect(afterFailure.status).toBe(1);
        expect(afterFailure.stderr.trim()).toBe('The last run of the migration script on the schema "public" failed: a-snippet, part a-part. ' +
            'Repair what that run reported, then run the migration script of this build.');
        expect(fingerprint).toMatch(/^s1:/);
    });
});

describe.skipIf(!hasJdk)('Migrating at the start of an application, on a real server', () => {
    // M9.2-AC-07
    test('the packed script migrates a database that is behind, verifies it, and sends nothing to it the next time', async () => {
        const { folder, fingerprint } = await packed();
        const database = await bookshop();

        const first = await javaStarted(database, ['--param', 'lock_timeout=30s', '--packed'], [folder]);
        const second = await javaStarted(database, ['--param', 'lock_timeout=30s', '--packed'], [folder]);

        expect(first.errors).toBe('');
        expect(first.code).toBe(0);
        expect(first.lines.some(line => /, part .*: done$/.test(line))).toBe(true);
        expect(first.lines[first.lines.length - 1]).toBe(`The schema "public" is up to date: ${fingerprint}.`);
        expect(second.code).toBe(0);
        expect(second.lines).toEqual([`The database is up to date: ${fingerprint}.`, `The schema "public" is up to date: ${fingerprint}.`]);
        expect(await rows(database, 'select outcome from mig_run order by id')).toEqual([{ outcome: 'done' }]);
    });

    // M9.2-AC-09
    test('two applications that start at the same time: one runs the script, the other waits and finds the database up to date', async () => {
        const { folder, fingerprint } = await packed();
        const database = await bookshop();

        const both = await Promise.all([1, 2].map(() => javaStarted(database, ['--param', 'lock_timeout=60s', '--packed'], [folder])));

        for (const each of both) {
            expect(each.errors).toBe('');
            expect(each.code).toBe(0);
            expect(each.lines[each.lines.length - 1]).toBe(`The schema "public" is up to date: ${fingerprint}.`);
        }
        // The parts ran once: in one of the two, and no part twice.
        const ran = both.filter(each => each.lines.some(line => /, part .*: done$/.test(line)));
        expect(ran.length).toBe(1);
        const other = both.find(each => each !== ran[0])!;
        expect(other.lines.some(line => line === 'Nothing to do.' || line === `The database is up to date: ${fingerprint}.`)).toBe(true);
        expect(await rows(database, "select snippet_name, part, step from mig_part_run where state = 'done' group by snippet_name, part, step having count(*) > 1")).toEqual([]);
        const outcomes = (await rows(database, 'select outcome from mig_run order by id')).map(row => row.outcome);
        expect(outcomes[0]).toBe('done');
        expect(outcomes.slice(1).every(outcome => outcome === 'nothing to do')).toBe(true);
        expect(await rows(database, "select value from mig_meta where key = 'run'")).toEqual([{ value: 'done' }]);
    });
});

test.skipIf(hasJdk)('No JDK found: the test of the Java program on a real server is left out', () => undefined);
