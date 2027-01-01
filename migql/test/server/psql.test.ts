import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { compare, differencesText } from '@openbrod/migace-core';
import { fingerprintOf, runScript } from '@openbrod/migace-postgresql';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';
import { BOOKSHOP_MIGRATIONS, BOOKSHOP_SCHEMA, scriptOf, scriptWith } from '../script/support.js';
import { hasJdk, programArguments } from './java-program.js';
import { writeReport } from './report-file.js';
import { executeOn, LEDGER, RUN_PARAMETERS, useServer } from './support.js';

const { bookshop, connect, run, rows, model, server } = useServer();
let databases = 0;

/** What a run leaves in the ledger beside the tries of its parts, without times: its runs, its snippets, its objects, and what the meta table holds. */
const RUNS = 'select outcome, fingerprint from mig_run order by id';
const SNIPPETS = 'select uid, name, state from mig_snippet order by name';
const OBJECTS = 'select kind, identity, checksum from mig_object order by kind, identity';
// Without the second at which the run ended, which two runs do not share. Who ran it is the same user in both.
const META = "select key, value from mig_meta where key not in ('install', 'migrated-at') order by key";
const LOG = "select event, snippet_name, part, step, message from mig_log order by id";
const ledgerOf = async (database: string) => ({
    tries: await rows(database, LEDGER), runs: await rows(database, RUNS), snippets: await rows(database, SNIPPETS), objects: await rows(database, OBJECTS),
    meta: await rows(database, META), log: await rows(database, LOG),
});

const scriptFileOf = (script: string, name = 'migration-script-pg.sql') => {
    const file = path.join(temporaryFolder('migace-psql-'), name);
    fs.writeFileSync(file, script);
    return file;
};

/** A new database without a table, as a host makes one for an application that is to start on it. */
async function emptyDatabase(): Promise<string> {
    const name = `psql_${++databases}`;
    await server().createDatabase(name);
    return name;
}

/**
 * What psql wrote to its error output, as the messages of the database: a line that psql starts is a new message, and
 * the lines of detail, hint and context that psql adds to it are left out. A runner passes on the message alone.
 */
function messagesOf(errorOutput: string): Array<{ kind: string, text: string }> {
    const messages: Array<{ kind: string, text: string }> = [];
    let added = false;
    for (const line of errorOutput.split(/\r?\n/)) {
        const start = /^psql:.*:\d+: (NOTICE|ERROR|WARNING|error):\s+(.*)$/.exec(line);
        if (start) {
            messages.push({ kind: start[1], text: start[2] });
            added = false;
        } else if (/^(DETAIL|HINT|CONTEXT|QUERY|STATEMENT):/.test(line)) {
            added = true;
        } else if (!added && messages.length > 0 && line.length > 0) {
            messages[messages.length - 1].text += `\n${line}`;
        }
    }
    return messages;
}

/**
 * Runs a file with the psql of the PostgreSQL of the tests, as the page for hosts says: without the settings of the
 * user (`-X`), quiet, and without the tables of its answers. The parameters of the run are settings of the session,
 * given with PGOPTIONS, and their names are the value of `migace.parameters`. Without a word of the test they are those
 * of the reference runner of these tests: the schema, and the permission to install.
 */
function psql(database: string, file: string, parameters: Record<string, string> = RUN_PARAMETERS, options: string[] = [], env: Record<string, string> = {}) {
    const { host, port, user } = server().connection(database);
    const program = path.join(server().installation.bin, process.platform === 'win32' ? 'psql.exe' : 'psql');
    const names = Object.keys(parameters);
    const settings = names.length === 0 ? [] : [`-c migace.parameters=${names.join(',')}`, ...names.map(name => `-c migace.${name}=${parameters[name]}`)];
    const result = spawnSync(program, ['-X', '-q', '-o', os.devNull, '-h', host, '-p', String(port), '-U', user, '-d', database, ...options, '-f', file],
        { encoding: 'utf8', env: { ...process.env, ...env, PGOPTIONS: settings.join(' ') } });
    const messages = messagesOf(result.stderr);
    return {
        code: result.status, output: result.stdout, errorOutput: result.stderr,
        notices: messages.filter(message => message.kind === 'NOTICE').map(message => message.text),
        errors: messages.filter(message => message.kind !== 'NOTICE').map(message => message.text),
    };
}

/** Runs a script with the Java runner as a program. */
function java(database: string, options: string[]) {
    const result = spawnSync('java', programArguments(server().connection(database), database, ['--param', 'lock_timeout=5s', ...options]), { encoding: 'utf8' });
    return { code: result.status, lines: result.stdout.split(/\r?\n/).filter(line => line.length > 0), errors: result.stderr };
}

const SESSIONS_WITH_A_LOCK = "select count(*)::integer as held from pg_locks where locktype = 'advisory'";

// M7.21-AC-01
describe('psql runs the migration script', () => {
    test('brings the bookshop of release 1.0.0 to the same state as the reference runner, with the same notices and the same ledger, and a second run does nothing', async () => {
        const script = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });
        const scriptFile = scriptFileOf(script);
        const withRunner = await bookshop();
        const withPsql = await bookshop();
        const notices = await run(withRunner, script);

        const first = psql(withPsql, scriptFile);

        expect(first.errors).toEqual([]);
        expect(first.code).toBe(0);
        // The answers of the statements went to nowhere, as the page for hosts says: nothing but the notices is printed.
        expect(first.output).toBe('');
        expect(first.notices).toEqual(notices);
        expect(differencesText(compare(await model(withRunner), await model(withPsql)))).toBe('');
        expect(await ledgerOf(withPsql)).toEqual(await ledgerOf(withRunner));
        expect(await rows(withPsql, SESSIONS_WITH_A_LOCK)).toEqual([{ held: 0 }]);

        const second = psql(withPsql, scriptFile);

        expect(second.code).toBe(0);
        expect(second.notices[second.notices.length - 1]).toBe('Nothing to do.');
        expect((await ledgerOf(withPsql)).tries).toEqual((await ledgerOf(withRunner)).tries);
        expect((await rows(withPsql, RUNS)).map(row => row.outcome)).toEqual(['done', 'nothing to do']);
    });

    // M7.21-AC-01: the command of the criterion, word for word.
    test('with the options -v ON_ERROR_STOP=1 -f and nothing else, it does the same and prints the answers of its statements', async () => {
        const script = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });
        const database = await bookshop();
        const reference = await bookshop();
        await run(reference, script);
        const { host, port, user } = server().connection(database);

        const result = spawnSync(path.join(server().installation.bin, process.platform === 'win32' ? 'psql.exe' : 'psql'),
            ['-X', '-h', host, '-p', String(port), '-U', user, '-d', database, '-v', 'ON_ERROR_STOP=1', '-f', scriptFileOf(script)], { encoding: 'utf8' });

        expect(result.status).toBe(0);
        expect(messagesOf(result.stderr).filter(message => message.kind !== 'NOTICE')).toEqual([]);
        expect(differencesText(compare(await model(reference), await model(database)))).toBe('');
        expect((await ledgerOf(database)).tries).toEqual((await ledgerOf(reference)).tries);
    });

    test.skipIf(!hasJdk)('brings the bookshop to the same state, with the same ledger, as the Java runner', async () => {
        const script = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });
        const scriptFile = scriptFileOf(script);
        const withJava = await bookshop();
        const withPsql = await bookshop();

        const ofJava = java(withJava, [scriptFile]);
        const ofPsql = psql(withPsql, scriptFile);

        expect(ofJava.errors).toBe('');
        expect([ofJava.code, ofPsql.code]).toEqual([0, 0]);
        expect(ofPsql.notices).toEqual(ofJava.lines);
        expect(differencesText(compare(await model(withJava), await model(withPsql)))).toBe('');
        expect(await ledgerOf(withPsql)).toEqual(await ledgerOf(withJava));
    });

    // M7.21-AC-04
    test('installs into an empty database with the permission, given as a setting of the session, and stops without it', async () => {
        const script = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });
        const scriptFile = scriptFileOf(script);
        const withRunner = await emptyDatabase();
        const withPsql = await emptyDatabase();
        const notices = await run(withRunner, script);

        const refused = psql(withPsql, scriptFile, { schema: 'public' });

        expect(refused.code).toBe(3);
        expect(refused.errors).toHaveLength(1);
        expect(refused.errors[0]).toContain(`The schema public of the database ${withPsql} is empty: it has no ledger of MIG-Ace and no table.`);
        expect(await rows(withPsql, "select count(*)::integer as relations from pg_class c where c.relnamespace = 'public'::regnamespace")).toEqual([{ relations: 0 }]);

        const installed = psql(withPsql, scriptFile);

        expect(installed.errors).toEqual([]);
        expect(installed.code).toBe(0);
        expect(installed.notices).toEqual(notices);
        expect(differencesText(compare(await model(withRunner), await model(withPsql)))).toBe('');
        expect(await ledgerOf(withPsql)).toEqual(await ledgerOf(withRunner));
    });

    // M7.21-AC-04
    test('takes the parameters from "set" before "\\i" in a session too, and the script takes them out of the session at its end', async () => {
        const script = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });
        const scriptFile = scriptFileOf(script);
        const database = await emptyDatabase();
        // A path as psql takes it on every system: with forward slashes, in single quotes.
        const session = scriptFileOf([
            "set migace.parameters = 'install';", "set migace.install = 'yes';", `\\i '${scriptFile.split(path.sep).join('/')}'`,
            "select current_setting('migace.install') as install, current_setting('migace.parameters') as parameters, current_setting('search_path') as search_path \\gset",
            "\\echo left: [:install] [:parameters] [:search_path]", '',
        ].join('\n'), 'session.sql');

        const result = psql(database, session, {});

        expect(result.errors).toEqual([]);
        expect(result.code).toBe(0);
        expect(result.notices[result.notices.length - 1]).toBe('Done: 17 steps ran.');
        expect(result.output.trim()).toBe('left: [] [] ["$user", public]');
    });

    // M7.21-AC-04
    test('a parameter with a value that the list of the parameters does not name stops the run with a message that says what to add', async () => {
        const database = await bookshop();
        const { host, port, user } = server().connection(database);
        const program = path.join(server().installation.bin, process.platform === 'win32' ? 'psql.exe' : 'psql');

        const result = spawnSync(program, ['-X', '-q', '-o', os.devNull, '-h', host, '-p', String(port), '-U', user, '-d', database, '-f', scriptFileOf(await scriptOf(BOOKSHOP_MIGRATIONS))],
            { encoding: 'utf8', env: { ...process.env, PGOPTIONS: '-c migace.lock_timeout=30s' } });

        expect(result.status).toBe(3);
        expect(messagesOf(result.stderr).map(message => message.text)).toEqual(['The setting migace.lock_timeout has a value, and migace.parameters does not name it. '
            + 'A run takes the parameters that migace.parameters names, separated by commas: add lock_timeout there, or take the value away. '
            + 'With psql both are given the same way, such as PGOPTIONS="-c migace.parameters=install -c migace.install=yes".']);
        expect(await rows(database, "select count(*)::integer as runs from mig_run where outcome <> 'done'")).toEqual([{ runs: 0 }]);
    });

    // M7.21-AC-05
    test('a text of a part with lines that look like lines of the script arrives in the rows as written', async () => {
        const text = ['first', '\\if :migace_guard', ';', '\\gset', '-- @migace finally', "it's \\ the last"];
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      native:', '        postgresql: |', "          update customer set name = 'first",
            ...text.slice(1, -1).map(line => `          ${line}`), "          it''s \\ the last' where id = 1"] });
        const database = await bookshop();

        const result = psql(database, scriptFileOf(script));

        expect(result.errors).toEqual([]);
        expect(result.notices).toEqual(['20260302-0900-a, part p: done', 'Done: 1 step ran.']);
        expect(await rows(database, 'select name from customer where id = 1')).toEqual([{ name: text.join('\n') }]);
    });
});

// M7.21-AC-03, M7.21-AC-06
describe('A part that fails in a run of psql', () => {
    const FAILING = { '20260302-0900-a': ['parts:', '  - add:', '      do: alter table customer add column a integer', '  - fill:', '      do: update customer set a = 1 / (id - id)',
        '  - after:', '      do: alter table customer add column b integer'] };

    test('stops psql with the code 3 and the message of the runner, and is recorded as the runner records it', async () => {
        const script = await scriptWith(FAILING);
        const withRunner = await bookshop();
        const withPsql = await bookshop();
        const notices: string[] = [];
        const failure = await run(withRunner, script, {}, notices).then(() => undefined, (error: Error) => error.message);

        const result = psql(withPsql, scriptFileOf(script));

        expect(result.code).toBe(3);
        expect(result.notices).toEqual(notices);
        expect(result.errors).toEqual([failure]);
        expect(failure).toBe('20260302-0900-a, part fill: division by zero');
        expect(await ledgerOf(withPsql)).toEqual(await ledgerOf(withRunner));
        expect((await rows(withPsql, RUNS)).map(row => row.outcome)).toEqual(['failed']);
        // psql ended, and its session with it: nothing of the run is left in the server.
        expect(await rows(withPsql, SESSIONS_WITH_A_LOCK)).toEqual([{ held: 0 }]);
    });

    // M7.21-AC-03: what psql cannot do. A runner sends the statements after "finally", and the first of them records
    // a failure that only the runner saw; psql ends at the error.
    test('a statement outside a transaction that fails is recorded by a runner as failed, and after psql as a run that ended without a word', async () => {
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - unique:', '      do: create unique index concurrently ux_customer_name on customer (name)'] });
        const withRunner = await bookshop();
        const withPsql = await bookshop();
        for (const database of [withRunner, withPsql]) {
            await rows(database, "update customer set name = 'two of a name' where id in (1, 2)");
        }
        await run(withRunner, script).catch(() => undefined);

        const result = psql(withPsql, scriptFileOf(script));

        expect(result.code).toBe(3);
        expect(result.errors).toHaveLength(1);
        expect(result.errors[0]).toContain('could not create unique index "ux_customer_name"');
        expect((await rows(withRunner, RUNS)).map(row => row.outcome)).toEqual(['failed']);
        expect((await rows(withPsql, RUNS)).map(row => row.outcome)).toEqual(['running']);
        expect(await rows(withPsql, "select value from mig_meta where key = 'run'")).toEqual([{ value: 'running: 20260302-0900-a, part unique' }]);
        expect(await rows(withPsql, SESSIONS_WITH_A_LOCK)).toEqual([{ held: 0 }]);

        // The next run says what it found, clears the half-built index away and tries the part again.
        const again = psql(withPsql, scriptFileOf(script));

        expect(again.notices[0]).toContain('The run before this one ended without a word');
        expect(again.code).toBe(3);
        expect((await rows(withPsql, RUNS)).map(row => row.outcome)).toEqual(['interrupted', 'running']);
    });
});

// M7.21-AC-07
describe('The phases of a rolling upgrade in psql', () => {
    const BEFORE = { '20260301-0900-r': ['parts:', '  - p:', '      do: alter table book add column r integer'] };
    const UPGRADE = { ...BEFORE, '20260302-0900-a': ['parts:', '  - add:', '      do: alter table book add column language varchar(2)',
        '  - drop:', '      do: alter table book drop column r', '      phase: finish'] };

    test('start and finish are runs with the parameter phase, and the statement that takes the mark back is never sent', async () => {
        const before = await scriptWith(BEFORE, { ha: true });
        const upgrade = await scriptWith(UPGRADE, { ha: true, compatible: [fingerprintOf(before)!] });
        const scriptFile = scriptFileOf(upgrade);
        const withRunner = await bookshop();
        const withPsql = await bookshop();
        for (const database of [withRunner, withPsql]) {
            await run(database, before);
        }
        const columns = async (database: string) => (await rows(database, "select column_name from information_schema.columns where table_name = 'book' and column_name in ('r', 'language') order by 1")).map(row => row.column_name);

        const started = psql(withPsql, scriptFile, { ...RUN_PARAMETERS, phase: 'start' });

        expect(started.errors).toEqual([]);
        expect(started.notices).toEqual(await run(withRunner, upgrade, { phase: 'start' }));
        expect(await columns(withPsql)).toEqual(['language', 'r']);

        const finished = psql(withPsql, scriptFile, { ...RUN_PARAMETERS, phase: 'finish' });

        expect(finished.errors).toEqual([]);
        expect(finished.notices).toEqual(await run(withRunner, upgrade, { phase: 'finish' }));
        expect(await columns(withPsql)).toEqual(['language']);
        expect(await rows(withPsql, "select value from mig_meta where key = 'phase'")).toEqual([{ value: `finished ${fingerprintOf(upgrade)}` }]);
        expect(await ledgerOf(withPsql)).toEqual(await ledgerOf(withRunner));
    });
});

// M7.21-AC-04, M7.21-AC-06
describe('The page for hosts about psql', () => {
    const PAGE = fileURLToPath(new URL('../../../website/src/pages/docs/host/with-psql.md', import.meta.url));
    const REPORT = fileURLToPath(new URL('../../../build/psql-report', import.meta.url));
    /** The blocks of the page that a run stands behind: each has the comment before it, and starts with the command that was typed. */
    const blocksOfThePage = (): string[] => (fs.existsSync(PAGE) ? [...fs.readFileSync(PAGE, 'utf8').matchAll(/<!-- from a run of psql -->\n```text\n([^]*?)\n```/g)].map(([, text]) => text) : []);
    // psql on Windows ends a line with a carriage return. It goes before the end of a line is looked at.
    /** A line of the page or of a run without what differs between them: the folder of the script and the number of its line, the name of the database, the digits of a fingerprint, the line of the script's own block that raised an error. */
    const withoutTheRun = (line: string) => line.replace(/^psql:.*?migration-script-pg\.sql:\d+:/, 'psql:migration-script-pg.sql:…:').replace(/\bs1:[0-9a-f]+…?/g, 's1:…')
        .replace(/of the database \S+ is empty/, 'of the database … is empty').trimEnd().replace(/ line \d+ at RAISE$/, ' line … at RAISE');

    /** What was typed and printed, in order: `build/psql-report/transcript.txt`. The page is written from it. */
    const transcript: string[] = [];
    /** Runs the script as the page says, and notes the command as the page shows it: for the database `bookshop` of the reader. */
    const typed = (database: string, scriptFile: string, parameters: Record<string, string> = {}) => {
        const names = Object.keys(parameters);
        const settings = names.length === 0 ? '' : `PGOPTIONS="-c migace.parameters=${names.join(',')} ${names.map(name => `-c migace.${name}=${parameters[name]}`).join(' ')}" `;
        const result = psql(database, scriptFile, parameters);
        transcript.push(`$ ${settings}psql -X -q -o /dev/null -d bookshop -f migration-script-pg.sql\n${result.errorOutput}${result.output}(exit code ${result.code})\n`);
        return result;
    };

    /** The step of the scenario `divide-by-zero` of the release with a mistake, as the developers shipped it, and the row that it fails on. */
    const COPIES = ['doc: Every book says how many copies of it 100.00 buy.', 'parts:', '  - add-copies:', '      do: alter table book add column copies_for_100 integer',
        '  - fill-copies:', '      do: update book set copies_for_100 = 10000 / price_cents'];
    const LEAFLET = "insert into book (id, title, author, price_cents, stock) values (900001, 'A free leaflet', 'The bookshop', 0, 100)";
    const LANGUAGE = { '20261101-0900-book-language': ['parts:', '  - add-language:', '      do: alter table book add column language varchar(2)'] };
    const SHELF = { ...LANGUAGE, '20261201-0900-book-shelf': ['parts:', '  - add-shelf:', '      do: alter table book add column shelf varchar(10)',
        '  - drop-language:', '      do: alter table book drop column language', '      phase: finish'] };

    test('every block of the page that a run stands behind shows what psql printed in that run', async () => {
        // The first install: refused without the permission, then with it, then a run that finds nothing to do.
        const installing = scriptFileOf(await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA }));
        const empty = await emptyDatabase();
        expect(typed(empty, installing).code).toBe(3);
        expect(typed(empty, installing, { install: 'yes' }).code).toBe(0);
        expect(typed(empty, installing).code).toBe(0);

        // An upgrade with a step that fails on a row of this database, and the same script again when the row is repaired.
        const failing = scriptFileOf(await scriptWith({ '20261201-0900-book-copies': COPIES }));
        const shop = await bookshop();
        await rows(shop, LEAFLET);
        expect(typed(shop, failing).code).toBe(3);
        await rows(shop, 'update book set price_cents = 1 where id = 900001');
        expect(typed(shop, failing).code).toBe(0);

        // The two steps of an upgrade without downtime.
        const before = await scriptWith(LANGUAGE, { ha: true });
        const rolling = scriptFileOf(await scriptWith(SHELF, { ha: true, compatible: [fingerprintOf(before)!] }));
        const running = await bookshop();
        await run(running, before);
        // M7.21-AC-29: what the script would do, asked with psql and without a change.
        expect(typed(running, rolling, { dry_run: 'yes' }).code).toBe(0);
        expect(typed(running, rolling, { phase: 'start' }).code).toBe(0);
        expect(typed(running, rolling, { phase: 'finish' }).code).toBe(0);

        writeReport(REPORT, 'transcript.txt', transcript.join('\n'));

        const notShown = blocksOfThePage().filter(block => {
            const [command, ...lines] = block.split('\n').map(withoutTheRun);
            const printed = transcript.filter(entry => entry.split('\n')[0] === command).map(entry => entry.split('\n').slice(1).map(withoutTheRun));
            // A line "…" of the page stands for lines that it leaves out.
            return !printed.some(run => lines.filter(line => line !== '…').reduce((from, line) => (from < 0 ? from : run.indexOf(line, from) + 1 || -1), 0) >= 0);
        });
        expect(notShown).toEqual([]);
        if (fs.existsSync(PAGE)) {
            expect(blocksOfThePage().length).toBeGreaterThanOrEqual(8);
        }
    });
});

// M7.21-AC-21, M7.21-AC-24
describe('A database that reads a backslash in a text the old way', () => {
    /** A copy of the bookshop whose new sessions have `standard_conforming_strings = off`, as an old application may ask for. */
    async function oldWay(): Promise<string> {
        const database = await bookshop();
        await rows(database, `alter database "${database}" set standard_conforming_strings = off`);
        expect(await rows(database, 'show standard_conforming_strings')).toEqual([{ standard_conforming_strings: 'off' }]);
        return database;
    }
    const SAID = /^This database reads a backslash in an ordinary text another way than the project of this script: standard_conforming_strings is off here, and on for the native SQL of the project\./;

    test('the script of the bookshop runs on it with the reference runner, with psql and with the Java runner, and gives what it gives on a database that reads the standard way', async () => {
        const script = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });
        const scriptFile = scriptFileOf(script);
        const standard = await bookshop();
        const notices = await run(standard, script);
        const [withRunner, withPsql, withJava] = [await oldWay(), await oldWay(), await oldWay()];

        const ofRunner = await run(withRunner, script);
        const ofPsql = psql(withPsql, scriptFile);

        expect(ofRunner[0]).toMatch(SAID);
        expect(ofRunner.slice(1)).toEqual(notices);
        expect(ofPsql.errors).toEqual([]);
        expect(ofPsql.notices[0]).toMatch(SAID);
        expect(ofPsql.notices.slice(1)).toEqual(notices);
        for (const database of [withRunner, withPsql]) {
            expect(differencesText(compare(await model(standard), await model(database)))).toBe('');
            expect(await ledgerOf(database)).toEqual(await ledgerOf(standard));
            // A session that starts after the run reads the old way, as before it.
            expect(await rows(database, 'show standard_conforming_strings')).toEqual([{ standard_conforming_strings: 'off' }]);
        }
        if (hasJdk) {
            const ofJava = java(withJava, [scriptFile]);
            expect(ofJava.errors).toBe('');
            expect(ofJava.lines.slice(1)).toEqual(notices);
            expect(await ledgerOf(withJava)).toEqual(await ledgerOf(standard));
        }
    });

    test('a second session of that database reads the old way while the run goes on and after it: the run changes its own session alone', async () => {
        const database = await oldWay();
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - wait:', '      native:', '        postgresql: select pg_sleep(1.5)',
            '  - text:', "      do: update customer set name = 'a\\\\b' where id = 1"] });
        const other = await connect(database);
        const itsWay = async () => (await other.query("select current_setting('standard_conforming_strings') as way, 'a\\\\b' as text")).rows[0];
        // Two backslashes are one for a session that reads the old way.
        expect(await itsWay()).toEqual({ way: 'off', text: 'a\\b' });

        const running = run(database, script);
        await new Promise(resolve => setTimeout(resolve, 600));
        const during = await itsWay();
        const started = (await rows(database, 'select count(*)::integer as started from mig_part_run where part = \'wait\'')) as Array<{ started: number }>;
        await running;

        expect(started).toEqual([{ started: 1 }]);
        expect(during).toEqual({ way: 'off', text: 'a\\b' });
        expect(await itsWay()).toEqual({ way: 'off', text: 'a\\b' });
        // The part of MigQL was read the standard way: two backslashes are two.
        expect(await rows(database, 'select name from customer where id = 1')).toEqual([{ name: 'a\\\\b' }]);
    });
});

// M7.28-AC-10: the three ways to ask agree. A script decides a condition once for a database (question 170).
describe('A part that a run left out, and whose condition has become true since', () => {
    const PARTS = { '20261201-0900-nickname': ['parts:',
        '  - copy-nickname:', '      when: column customer.nickname exists', '      do: update customer set name = nickname',
        '  - mark:', '      do: alter table customer add column marked integer'] };
    const DECIDED = /^20261201-0900-nickname, part copy-nickname: left out by its condition, decided on \d{4}-\d\d-\d\d$/;
    const names = (database: string) => rows(database, "select count(*)::integer as renamed from customer where name = 'by its nickname'");
    /** A database on which the script left the part out, and on which its condition has become true. */
    const leftOutAndNowTrue = async (script: string) => {
        const database = await bookshop();
        expect((await run(database, script))[0]).toBe('20261201-0900-nickname, part copy-nickname: skipped, because this is not true: column customer.nickname exists');
        const admin = await connect(database);
        await admin.query("alter table customer add column nickname varchar(100) default 'by its nickname'");
        await admin.end();
        return database;
    };

    test('without the option a dry run, the runner and psql say that the part stays left out, with the day of the decision, and none of them runs it', async () => {
        const script = await scriptWith(PARTS);
        const scriptFile = scriptFileOf(script);
        const database = await leftOutAndNowTrue(script);

        // M7.40-AC-10: psql sends a script a second time without asking, and that run took back that the snippet was complete.
        const state = async () => (await rows(database, "select state from mig_snippet where name = '20261201-0900-nickname'"))[0].state;
        expect(await state()).toBe('skipped');
        const dry = await run(database, script, { dry_run: 'yes' });
        const withPsql = psql(database, scriptFile);
        expect(await state()).toBe('skipped');
        const withRunner = await run(database, script);

        expect(dry[1]).toMatch(DECIDED);
        expect(dry.at(-1)).toBe('Dry run: nothing is left to run. Nothing was changed.');
        expect(withPsql.errors).toEqual([]);
        expect(withPsql.notices).toEqual([dry[1], '20261201-0900-nickname, part mark: already done', 'Nothing to do.']);
        expect(withRunner).toEqual(withPsql.notices);
        expect(psql(database, scriptFile, { ...RUN_PARAMETERS, dry_run: 'yes' }).notices).toEqual(dry);
        if (hasJdk) {
            expect(java(database, [scriptFile]).lines).toEqual(expect.arrayContaining(withPsql.notices));
        }
        expect(await names(database)).toEqual([{ renamed: 0 }]);
        expect(await state()).toBe('skipped');
        expect((await rows(database, RUNS)).map(row => row.outcome).slice(1)).toEqual(expect.arrayContaining(['nothing to do']));
        expect(await rows(database, "select count(*)::integer as tries from mig_part_run where part = 'copy-nickname'")).toEqual([{ tries: 1 }]);
    });

    test.each(['the runner', 'psql', ...(hasJdk ? ['the Java runner'] : [])])('with the option, a dry run says that the part would run, and %s runs it', async way => {
        const script = await scriptWith(PARTS);
        const scriptFile = scriptFileOf(script);
        const database = await leftOutAndNowTrue(script);
        const again = { ...RUN_PARAMETERS, decide_again: 'yes' };
        const ran = ['20261201-0900-nickname, part copy-nickname: done', '20261201-0900-nickname, part mark: already done', 'Done: 1 step ran.'];

        expect((await run(database, script, { decide_again: 'yes', dry_run: 'yes' }))[1]).toBe('20261201-0900-nickname, part copy-nickname: would run');
        expect(psql(database, scriptFile, { ...again, dry_run: 'yes' }).notices[1]).toBe('20261201-0900-nickname, part copy-nickname: would run');
        expect(await names(database)).toEqual([{ renamed: 0 }]);

        if (way === 'the runner') {
            expect(await run(database, script, { decide_again: 'yes' })).toEqual(ran);
        } else if (way === 'psql') {
            expect(psql(database, scriptFile, again).notices).toEqual(ran);
        } else {
            expect(java(database, ['--decide-again', scriptFile]).lines).toEqual(expect.arrayContaining(ran));
        }

        expect((await names(database))[0].renamed).toBeGreaterThan(0);
        // What is done stays done for every way, with and without the option.
        expect(psql(database, scriptFile).notices[0]).toBe('20261201-0900-nickname, part copy-nickname: already done');
        expect((await run(database, script, { decide_again: 'yes' }))[0]).toBe('20261201-0900-nickname, part copy-nickname: already done');
    });
});

// M7.39-AC-08: PostgreSQL converts a time without a zone with the zone of the session. A driver of Java sets that to the
// zone of its computer, and psql leaves the one of the server or takes the one of its environment.
describe('The same script from clients of several time zones', () => {
    const CONVERT = { '20261201-0900-meeting': ['parts:', '  - convert:', '      native:', '        postgresql: alter table meeting alter column at type timestamptz'] };
    const MEETINGS = "create table meeting (id bigint primary key, at timestamp); insert into meeting values (1, timestamp '2026-06-01 12:00:00'), (2, timestamp '2026-12-01 23:30:00')";
    const instants = (database: string) => rows(database, "select id::integer as id, to_char(at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as utc from meeting order by id");

    /** A bookshop with the table of the meetings, which holds times without a zone. */
    async function withMeetings(): Promise<string> {
        const database = await bookshop();
        const client = await connect(database);
        await client.query(MEETINGS);
        await client.end();
        return database;
    }

    test('leaves the same rows: the runner with three zones of its client, and psql with the zone of the server and with one of its own', async () => {
        const script = await scriptWith(CONVERT);
        const file = scriptFileOf(script);
        const found: Record<string, unknown> = {};

        for (const zone of ['UTC', 'Europe/Berlin', 'America/New_York']) {
            const database = await withMeetings();
            const client = await connect(database);
            await client.query(`set timezone = '${zone}'`);
            await runScript(script, executeOn(client), { parameters: RUN_PARAMETERS });
            // The session has the zone of its client again.
            expect((await client.query('show timezone')).rows[0].TimeZone).toBe(zone);
            await client.end();
            found[`the runner, ${zone}`] = await instants(database);
        }
        for (const [name, env] of [['the zone of the server', {}], ['America/New_York', { PGTZ: 'America/New_York' }]] as Array<[string, Record<string, string>]>) {
            const database = await withMeetings();
            expect(psql(database, file, RUN_PARAMETERS, [], env).errors).toEqual([]);
            found[`psql, ${name}`] = await instants(database);
        }

        const asUtc = [{ id: 1, utc: '2026-06-01 12:00' }, { id: 2, utc: '2026-12-01 23:30' }];
        expect(found).toEqual(Object.fromEntries(Object.keys(found).map(name => [name, asUtc])));
        expect(Object.keys(found)).toHaveLength(5);
    });
});
