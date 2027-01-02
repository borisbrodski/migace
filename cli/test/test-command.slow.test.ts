import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { dryRunBefore, PGLITE, loadStatements, runOn } from '@openbrod/migace-postgresql';
import { COMMANDS } from '../src/main.js';
import { testCommand } from '../src/test-command.js';
import { statementsOf } from '@openbrod/migace-migql';
import { bookshopCopy, folderWith, mig, temporaryFolder } from './support.js';

const edit = (folder: string, file: string, change: (text: string) => string) =>
    fs.writeFileSync(path.join(folder, file), change(fs.readFileSync(path.join(folder, file), 'utf8')));

const BASELINE = 'baselines/1.0.0/1.0.0.sql';

/** The lines of the report, without the details below a failed step. */
const steps = (stdout: string) => stdout.split('\n').filter(line => /^\S/.test(line));

// M7.32-AC-12
describe('mig test plays the dry run of the script before every upgrade', () => {
    const commandsWith = (plays: Parameters<typeof testCommand>[1]) => [testCommand(PGLITE, plays), ...COMMANDS.filter(each => each.name !== 'test')];

    test('once for each upgrade and never for an install, with the script of the upgrade, and says nothing where the dry run and the run agree', async () => {
        const played: Array<{ parameters: Record<string, string>, wouldRun: number, tried: number, leftOut: number }> = [];
        const watching = commandsWith({
            dryRunBefore: async (database, script, schema, prefix, more = {}) => {
                const dry = await dryRunBefore(database, script, schema, prefix, more);
                played.push({ parameters: more, wouldRun: dry.wouldRun.length, tried: dry.tried.length, leftOut: dry.leftOut.length });
                return dry;
            },
        });

        const { code, stdout } = await mig(['test'], { cwd: bookshopCopy(), commands: watching });

        expect(code).toBe(0);
        expect(stdout).not.toContain('dry run');
        // The upgrade of the baseline, and the one from the newest release.
        expect(played).toEqual([{ parameters: {}, wouldRun: 21, tried: 1, leftOut: 0 }, { parameters: {}, wouldRun: 1, tried: 0, leftOut: 0 }]);
    });

    test('a dry run that differs from the run fails the upgrade, with what differs', async () => {
        const wrong = commandsWith({
            dryRunBefore: async () => ({ wouldRun: [], tried: [], leftOut: [], problems: async () => ['the dry run said that 20260302-0900-order-note, part add-note would run, and it did not'] }),
        });

        const { code, stdout } = await mig(['test'], { cwd: bookshopCopy(), commands: wrong });

        expect(code).toBe(1);
        expect(stdout).toContain([
            '1.0.0      dry run: differs from the run                    FAILED',
            '  ✗ the dry run said that 20260302-0900-order-note, part add-note would run, and it did not',
            '    A host sees the dry run before every upgrade, as `status` and as --dry-run. This is a defect of MIG-Ace. Please report it.',
        ].join('\n'));
        expect(steps(stdout)).not.toContain('1.0.0      compared: A = B                                  ok');
    });
});

// M5.2-AC-19, M5.2-AC-20, M5.2-AC-22, M5.2-AC-23, M5.2-AC-27, M5.3-AC-29, M5.3-AC-30
describe('mig test in the bookshop', () => {
    test('passes: one line per step in the order of the steps, and a last line with the number of baselines', async () => {
        const { code, stdout, stderr } = await mig(['test'], { cwd: bookshopCopy() });

        expect(stderr).not.toContain(': error: ');
        expect(code).toBe(0);
        expect(steps(stdout)).toEqual([
            'schema A   built from schema/                               ok',
            '1.0.0      loaded from baselines/1.0.0/                     ok',
            '1.0.0      migrated: 10 snippets, 22 parts                  ok',
            '1.0.0      test data: customer, order_status, orders, revi… ok',
            '1.0.0      compared: A = B                                  ok',
            '1.0.0      run again: nothing left to do                    ok',
            // M7.15-AC-02: one more upgrade, from the newest release as the release files have it
            'at 1.2.1   the release 1.2.1 on baseline 1.0.0              ok',
            'at 1.2.1   migrated: 1 snippet, 1 part                      ok',
            'at 1.2.1   test data: no rows                               ok',
            'at 1.2.1   compared: A = B                                  ok',
            'at 1.2.1   run again: nothing left to do                    ok',
            // M7.14-AC-13: the proof builds its own databases and installs without being told
            'install    installed on an empty database                   ok',
            'install    compared: A = installed                          ok',
            'install    run again: nothing left to do                    ok',
            'Proven with 1 baseline.',
        ]);
    });

    // M5.5-AC-15
    test('has the result of every step in the same column; a text longer than its column is cut, and written in full below', async () => {
        const { stdout } = await mig(['test'], { cwd: bookshopCopy() });

        const results = steps(stdout).filter(line => / (ok|FAILED)$/.test(line));
        expect(results.length).toBeGreaterThan(5);
        expect(new Set(results.map(line => line.lastIndexOf(' ')))).toEqual(new Set([59]));
        expect(stdout).toContain('1.0.0      test data: customer, order_status, orders, revi… ok\n  test data: customer, order_status, orders, review\n');
    });

    // M5.2-AC-04
    test('writes the script that mig compile writes', async () => {
        const folder = bookshopCopy();
        await mig(['compile'], { cwd: folder });
        const compiled = fs.readFileSync(path.join(folder, 'build/migace/migration-script-pg.sql'), 'utf8');
        fs.rmSync(path.join(folder, 'build'), { recursive: true });

        await mig(['test'], { cwd: folder });

        expect(fs.readFileSync(path.join(folder, 'build/migace/migration-script-pg.sql'), 'utf8')).toBe(compiled);
    });

    // M9.3-AC-02: a build tool keeps what a command writes in its own build folder.
    test('writes the script and its fingerprint file as mig compile does, also to the file of --output', async () => {
        const folder = bookshopCopy();
        await mig(['compile'], { cwd: folder });
        const compiled = ['sql', 'json'].map(ending => fs.readFileSync(path.join(folder, `build/migace/migration-script-pg.${ending}`), 'utf8'));
        fs.rmSync(path.join(folder, 'build'), { recursive: true });

        const { code } = await mig(['test', '--output', 'out/proven.sql'], { cwd: folder });

        expect(code).toBe(0);
        expect(fs.readFileSync(path.join(folder, 'out/proven.sql'), 'utf8')).toBe(compiled[0]);
        // The file names its script, and the way from its folder to the schemas of the project.
        expect(fs.readFileSync(path.join(folder, 'out/proven.json'), 'utf8'))
            .toBe(compiled[1].replace('migration-script-pg.sql', 'proven.sql').replace('"../../.migace/schemas/', '"../.migace/schemas/'));
        expect(fs.existsSync(path.join(folder, 'build'))).toBe(false);

        await mig(['test'], { cwd: folder });
        expect(['sql', 'json'].map(ending => fs.readFileSync(path.join(folder, `build/migace/migration-script-pg.${ending}`), 'utf8'))).toEqual(compiled);
    });
});

// M5.2-AC-28
describe('A broken copy of the bookshop', () => {
    test('whose part makes a column mandatory without a value for the rows fails on the rows of the baseline', async () => {
        const folder = bookshopCopy();
        fs.writeFileSync(path.join(folder, 'migrations/20260303-0900-mail-mandatory.migql.yaml'),
            'migration: 20260303-0900-mail-mandatory\nuid: 01JG0000000000000000000099\nparts:\n  - make-mandatory:\n      do: alter table customer alter column mail set not null\n');

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(stdout).toMatch(/^1\.0\.0 +migrated: stopped +FAILED$/m);
        expect(stdout).toContain('  ✗ 20260303-0900-mail-mandatory, part make-mandatory failed on baseline 1.0.0');
        expect(stdout).toContain('    alter table customer alter column mail set not null');
        expect(stdout).toMatch(/^ {4}ERROR: column "mail" of relation "customer" contains null values$/m);
        expect(steps(stdout).at(-1)).toBe('Not proven: 1 of 1 baseline failed.');
    });

    // M7.41-AC-16: found by the tester on 1 January 2027. A unique rule that stopped at two rows of the test data named neither the
    // rows nor where they come from, and the developer looked for two equal rows in the data of a customer.
    test('whose part builds a unique index at which two of its test rows stop names those rows and the two ways', async () => {
        const folder = bookshopCopy();
        fs.writeFileSync(path.join(folder, 'migrations/20270101-0900-name-once.migql.yaml'), [
            'migration: 20270101-0900-name-once', 'uid: 01JG0000000000000000000098', 'parts:', '  - once:', '      native:',
            '        postgresql: create unique index customer_name_once on customer (name)', '',
            'testdata-before:', '  - table: customer', '    fill: all', "    row: { name: 'Twice' }", '  - table: customer', '    fill: required', "    row: { name: 'Twice' }", '',
        ].join('\n'));

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(stdout).toContain('  ✗ 20270101-0900-name-once, part once failed on baseline 1.0.0');
        expect(stdout).toContain('    This proof wrote test rows into customer. The statement may have failed at one of them, or at a row that an installation can have as well:');
        expect(stdout).toMatch(/^ {6}20270101-0900-name-once, the test row at 20270101-0900-name-once\.migql\.yaml:9; generated by MIG-Ace: /m);
        expect(stdout).toMatch(/^ {6}20270101-0900-name-once, the test row at 20270101-0900-name-once\.migql\.yaml:12; generated by MIG-Ace: /m);
        expect(stdout).toContain('    Where no customer can have two such rows: give one of the test rows another value, under "row:" of its entry.');
    });

    test('whose snippet writes varchar(10) where schema/ has varchar(20) gives one difference with both values', async () => {
        const folder = bookshopCopy();
        edit(folder, 'schema/101-generated.sql', text => text.replace('loyalty_level varchar(10)', 'loyalty_level varchar(20)'));

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(stdout).toMatch(/^1\.0\.0 +compared: 1 difference +FAILED$/m);
        expect(stdout).toContain('    expected: schema/; actual: baseline 1.0.0 after the migration');
        expect(stdout).toContain('    different   column customer.loyalty_level: type details: expected 20, actual 10');
    });

    // M5.2-AC-21: the install is proven also when a baseline failed.
    test('whose schema/ has a column that no snippet adds gives one difference: the column is missing in the migrated baseline', async () => {
        const folder = bookshopCopy();
        edit(folder, 'schema/101-generated.sql', text => text.replace('  stock       integer       not null,', '  stock       integer       not null,\n  isbn        varchar(17),'));

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(stdout).toContain('    missing     column book.isbn');
        expect(steps(stdout)).toContain('install    compared: A = installed                          ok');
    });
});

// M5.5-AC-13
describe('A copy of the bookshop with a composite type in schema/', () => {
    test('is proven, with a note that the type is not compared', async () => {
        const folder = bookshopCopy();
        fs.writeFileSync(path.join(folder, 'schema/105-types.sql'), 'create type address_type as (street text, city text);\n');
        fs.writeFileSync(path.join(folder, 'migrations/20260303-0900-types.migql.yaml'), ['migration: 20260303-0900-types', 'uid: 01JG0000000000000000000099',
            'parts:', '  - address:', '      native:', '        postgresql: create type address_type as (street text, city text)'].join('\n'));

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(0);
        expect(stdout).toMatch(/^not compared: composite type address_type$/m);
    });
});

// M5.5-AC-11
describe('A copy of the bookshop with a materialized view', () => {
    const SALES = 'create materialized view mv_customer_sales as select customer_id, count(*) as orders from orders group by customer_id;\n';

    test('that schema/ has and no snippet creates fails the comparison with its name', async () => {
        const folder = bookshopCopy();
        fs.writeFileSync(path.join(folder, 'schema/190-sales.sql'), SALES);

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(stdout).toMatch(/^1\.0\.0 +compared: 1 difference +FAILED$/m);
        expect(stdout).toContain('    missing     materialized view mv_customer_sales');
    });

    test('that a snippet creates and schema/ does not have fails the comparison with its name', async () => {
        const folder = bookshopCopy();
        fs.writeFileSync(path.join(folder, 'migrations/20260303-0900-sales.migql.yaml'), ['migration: 20260303-0900-sales', 'uid: 01JG0000000000000000000099',
            'parts:', '  - sales:', '      native:', `        postgresql: ${SALES}`].join('\n'));

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(stdout).toMatch(/^1\.0\.0 +compared: 1 difference +FAILED$/m);
        expect(stdout).toContain('    unexpected  materialized view mv_customer_sales');
    });
});

// M5.2-AC-01, M5.2-AC-02, M5.2-AC-05
describe('mig test before any database', () => {
    test('a problem of a snippet ends it with exit code 1', async () => {
        const folder = bookshopCopy();
        fs.writeFileSync(path.join(folder, 'migrations/20260303-0900-x.migql.yaml'), 'migration: 20260303-0900-x\nuid: 01JG0000000000000000000099\nparts:\n  - p:\n      todo: x\n      do: delete from book\n');

        const { code, stdout, stderr } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(stdout).toBe('');
        expect(stderr).toMatch(/^migrations\/20260303-0900-x\.migql\.yaml:4:5: error: a todo is left: x$/m);
    });

    test('a project with snippets and without a baseline ends with exit code 1 and says where a baseline belongs', async () => {
        const folder = bookshopCopy();
        fs.rmSync(path.join(folder, 'baselines'), { recursive: true });

        const { code, stderr } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(stderr.split('\n').filter(line => line.startsWith('mig test:')).join('\n') + '\n').toBe('mig test: the migrations are not proven: there is no baseline. A baseline is a dump of a database of an earlier release, ' +
            'with its ledger, in a folder of its own in baselines/: baselines/<name>/<file>.sql. mig baseline will make one.\n');
    });

    // M5.2-AC-21
    test('a project without snippets needs no baseline, and its install is proven', async () => {
        const folder = folderWith({ 'migace.yaml': '', 'schema/10-tables.sql': 'create table t (id bigint primary key);\n', 'migrations/x.txt': '' });

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(0);
        expect(steps(stdout).at(-1)).toBe('Proven with 0 baselines.');
    });

    test.each([
        [{ 'baselines/loose.sql': 'select 1;' }, 'baselines/loose.sql is not in a folder. Every baseline is a folder of its own in baselines/.'],
        [{ 'baselines/1.1.0/notes.txt': 'x' }, 'baselines/1.1.0/ has no .sql file.'],
    ])('a file that is not in a folder, and a folder without an .sql file, end with exit code 2', async (files, message) => {
        const folder = bookshopCopy();
        for (const [file, content] of Object.entries(files)) {
            fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
            fs.writeFileSync(path.join(folder, file), content);
        }

        const { code, stderr } = await mig(['test'], { cwd: folder });

        expect(code).toBe(2);
        expect(stderr).toContain(`mig test: ${message}\n`);
    });
});

// M5.2-AC-03, and M5.1-AC-29: since M7.4 mig compile builds no database, and the proof shows a statement that fails
describe('An expected schema that cannot be built', () => {
    test('ends the proof with exit code 1; no baseline is tried', async () => {
        const folder = bookshopCopy();
        fs.writeFileSync(path.join(folder, 'schema/140-broken.sql'), 'create view v_broken as select amount from orders;\n');

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(steps(stdout)).toEqual(['schema A   built from schema/                               FAILED', 'Not proven: the expected schema could not be built.']);
        expect(stdout).toContain('  ✗ schema/140-broken.sql:1: error: PostgreSQL refused this statement: column "amount" does not exist');
    });
});

// M5.2-AC-18
describe('A second run that does something', () => {
    test('fails the baseline and lists what it did', async () => {
        const folder = bookshopCopy();
        fs.writeFileSync(path.join(folder, 'migrations/20260301-0900-early.migql.yaml'), 'migration: 20260301-0900-early\nuid: 01JG0000000000000000000098\nparts:\n' +
            '  - shout:\n      when: column customer.loyalty_level exists\n      do: update customer set name = upper(name)\n');

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(stdout).toMatch(/^1\.0\.0 +run again: did something +FAILED$/m);
        expect(stdout).toContain('  ✗ the second run did something; a script must be repeatable\n    20260301-0900-early, part shout: done');
    });
});

// M5.2-AC-07
describe('A dump of a PostgreSQL server', () => {
    test('written with pg_dump --inserts --no-owner --no-privileges loads, with the restrict lines of pg_dump 18, and passes', async () => {
        const folder = bookshopCopy();
        fs.copyFileSync(path.join(import.meta.dirname, 'fixtures/server-dump-1.0.0.sql'), path.join(folder, BASELINE));

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(fs.readFileSync(path.join(folder, BASELINE), 'utf8')).toMatch(/^\\restrict \S+$/m);
        expect(code).toBe(0);
        expect(steps(stdout).at(-1)).toBe('Proven with 1 baseline.');
    });

    test('another command of psql in a dump is not loaded', async () => {
        const folder = bookshopCopy();
        edit(folder, BASELINE, text => `\\connect shop\n${text}`);

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(stdout).toContain('  ✗ baselines/1.0.0/1.0.0.sql:1: \\connect is a command of psql, which cannot be loaded. Write the dump with: pg_dump --inserts --no-owner --no-privileges');
    });
});

// M5.2-AC-08, M5.2-AC-09, M5.2-AC-10, M5.2-AC-17
describe('A baseline that cannot be proven', () => {
    test.each([
        ['COPY public.customer (id) FROM stdin;\n1\n\\.\n', [
            '  ✗ baselines/1.1.0/dump.sql:1: COPY … FROM stdin cannot be loaded. Write the dump with: pg_dump --inserts --no-owner --no-privileges',
        ]],
        ['create table t (id bigint);\nalter table t owner to shop_admin;\n', [
            '  ✗ baselines/1.1.0/dump.sql:2: role "shop_admin" does not exist',
            '    Write the dump with: pg_dump --inserts --no-owner --no-privileges',
        ]],
        ['create tabel t (id bigint);\n', ['  ✗ baselines/1.1.0/dump.sql:1: PostgreSQL cannot read this file: syntax error at or near "tabel"']],
        ['create table t (id bigint);\n', ['  ✗ baseline 1.1.0 has no ledger in the schema public with the prefix mig_. A baseline must have its ledger; mig baseline makes one.']],
    ])('fails with the reason, and the other baselines are proven: %j', async (dump, details) => {
        const folder = bookshopCopy();
        fs.mkdirSync(path.join(folder, 'baselines/1.1.0'));
        fs.writeFileSync(path.join(folder, 'baselines/1.1.0/dump.sql'), dump);

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(stdout).toContain(details.join('\n'));
        expect(steps(stdout)).toContain('1.0.0      compared: A = B                                  ok');
        expect(steps(stdout).at(-1)).toBe('Not proven: 1 of 2 baselines failed.');
    });
});

// M5.2-AC-24, M5.2-AC-25
describe('The options of mig test', () => {
    test('--from proves one baseline, the expected schema and the install', async () => {
        const folder = bookshopCopy();
        fs.mkdirSync(path.join(folder, 'baselines/0.9.0'));
        fs.writeFileSync(path.join(folder, 'baselines/0.9.0/dump.sql'), 'create table t (id bigint);\n');

        const { code, stdout } = await mig(['test', '--from', '1.0.0'], { cwd: folder });

        expect(code).toBe(0);
        expect(stdout).not.toContain('0.9.0');
        expect(steps(stdout).at(-1)).toBe('Proven with 1 baseline.');
    });

    test('--from with a name that no baseline has ends with exit code 2 and lists the names', async () => {
        const { code, stderr } = await mig(['test', '--from', '2.0.0'], { cwd: bookshopCopy() });

        expect(code).toBe(2);
        expect(stderr).toContain('mig test: there is no baseline "2.0.0". The baselines: 1.0.0.\n');
    });

    test('--dump writes every database of the proof as a dump that loads again', async () => {
        const folder = bookshopCopy();
        const dumps = temporaryFolder();

        expect((await mig(['test', '--dump', dumps], { cwd: folder })).code).toBe(0);

        expect(fs.readdirSync(dumps).sort()).toEqual(['1.0.0.sql', 'expected.sql', 'install.sql', 'release-1.2.1-from-1.0.0.sql']);
        const database = await PGLITE.create();
        try {
            await loadStatements(database, statementsOf(fs.readFileSync(path.join(dumps, '1.0.0.sql'), 'utf8')).map(each => ({ ...each, file: '1.0.0.sql' })));
            expect(await database.query('select count(*)::integer as orders from public.orders')).toEqual([{ orders: 8 }]);
        } finally {
            await database.close();
        }
    });
});

// M5.2-AC-29
describe('A baseline with a ledger that holds snippets', () => {
    test('gets only the snippets that its ledger is missing', async () => {
        const folder = bookshopCopy();
        const early = bookshopCopy();
        for (const file of fs.readdirSync(path.join(early, 'migrations')).sort().slice(3)) {
            fs.rmSync(path.join(early, 'migrations', file));
        }
        // The early bookshop has no release yet: a release that lists a snippet which is gone would stop the build of the script.
        fs.rmSync(path.join(early, 'releases'), { recursive: true });
        expect((await mig(['compile'], { cwd: early })).code).toBe(0);
        const database = await PGLITE.create();
        try {
            await loadStatements(database, statementsOf(fs.readFileSync(path.join(folder, BASELINE), 'utf8')).map(each => ({ ...each, file: '1.0.0.sql' })));
            await runOn(database, fs.readFileSync(path.join(early, 'build/migace/migration-script-pg.sql'), 'utf8'), 'public');
            fs.mkdirSync(path.join(folder, 'baselines/1.1.0'));
            fs.writeFileSync(path.join(folder, 'baselines/1.1.0/1.1.0.sql'), await database.dump());
        } finally {
            await database.close();
        }

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(0);
        expect(steps(stdout)).toContain('1.1.0      migrated: 7 snippets, 14 parts                   ok');
        expect(steps(stdout).at(-1)).toBe('Proven with 2 baselines.');
    });
});

/** A copy of the bookshop whose baseline 1.0.0 is changed by the statements. */
async function changedBaseline(sql: string): Promise<string> {
    const folder = bookshopCopy();
    const database = await PGLITE.create();
    try {
        await loadStatements(database, statementsOf(fs.readFileSync(path.join(folder, BASELINE), 'utf8')).map(each => ({ ...each, file: '1.0.0.sql' })));
        await database.send(`set search_path to public; ${sql}`);
        fs.writeFileSync(path.join(folder, BASELINE), await database.dump());
    } finally {
        await database.close();
    }
    return folder;
}

// M5.2-AC-11
describe('A baseline with a ledger of an older format', () => {
    test('is brought to the current format by the script, and passes', async () => {
        const folder = await changedBaseline("alter table mig_part_run drop column rows_changed; drop table mig_batch; alter table mig_run drop column fingerprint; update mig_meta set value = '2' where key = 'format'");

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(0);
        expect(steps(stdout).at(-1)).toBe('Proven with 1 baseline.');
    });
});

// M5.2-AC-16
describe('What a run reports about objects', () => {
    test('is in the report: an object that it left alone', async () => {
        const folder = await changedBaseline("create function admin_report() returns integer language sql as 'select 1'");

        const { stdout } = await mig(['test'], { cwd: folder });

        expect(stdout).toContain('  note: Left alone, not installed by MIG-Ace: function admin_report()');
    });
});

// M5.2-AC-12, M5.2-AC-30
describe('A copy of the bookshop in the schema "Shop One"', () => {
    test('passes; its baseline creates the schema', async () => {
        const folder = bookshopCopy();
        fs.writeFileSync(path.join(folder, 'migace.yaml'), 'postgresql:\n  schema: Shop One\n');
        const database = await PGLITE.create();
        try {
            await loadStatements(database, statementsOf(fs.readFileSync(path.join(folder, BASELINE), 'utf8')).map(each => ({ ...each, file: '1.0.0.sql' })));
            await database.send('alter schema public rename to "Shop One"; create schema public');
            fs.writeFileSync(path.join(folder, BASELINE), await database.dump());
        } finally {
            await database.close();
        }

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(0);
        expect(steps(stdout).at(-1)).toBe('Proven with 1 baseline.');
    });
});
