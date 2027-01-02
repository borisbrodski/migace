import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { DatabaseProvider } from '@openbrod/migace-core';
import { compilePlan, generatedInsteadText, loadProject } from '@openbrod/migace-migql';
import { fingerprintOf, PGLITE, writeScript } from '@openbrod/migace-postgresql';
import { compileCommand } from '../src/compile-command.js';
import { version } from '../src/version.js';
import { bookshopCopy, folderWith, mig, withoutItsDescription } from './support.js';

const SNIPPET = (name: string, uid: string, ...part: string[]) => [`migration: ${name}`, `uid: ${uid}`, 'parts:', ...part].join('\n') + '\n';
const ADD_NOTE = SNIPPET('20260302-0900-order-note', '01JG0000000000000000000001', '  - add-note:', '      do: alter table orders add column note varchar(200)');
const TABLES = 'create table orders (id bigint primary key, total integer not null);\n';

/** A small project: one table in schema/ and one snippet. */
function project(files: Record<string, string> = {}): string {
    return folderWith({ 'migace.yaml': '', 'schema/10-tables.sql': TABLES, 'migrations/20260302-0900-order-note.migql.yaml': ADD_NOTE, ...files });
}

const SCRIPT = 'build/migace/migration-script-pg.sql';
const FINGERPRINT_SCHEMA = fileURLToPath(new URL('../../clients/contract/fingerprint-file.schema.json', import.meta.url));
const exists = (folder: string, file: string) => fs.existsSync(path.join(folder, file));

// M5.1-AC-08, M5.1-AC-28, M5.1-AC-33
describe('mig compile with a problem in a snippet', () => {
    test('prints every problem as file:line:column: error: message, ends with exit code 1 and writes nothing', async () => {
        const folder = project({
            'migrations/20260303-0900-b.migql.yaml': SNIPPET('20260303-0900-b', '01JG0000000000000000000002', '  - p:', '      todo: Choose a value', '      do: update orders set total = ?'),
            'migrations/20260304-0900-c.migql.yaml': SNIPPET('20260304-0900-c', '01JG0000000000000000000003', '  - p:', '      do: update orders set total = lower(total) + upper(total)'),
        });

        const { code, stdout, stderr } = await mig(['compile'], { cwd: folder });

        expect(code).toBe(1);
        expect(stdout).toBe('');
        expect(stderr.split('\n').filter(line => line.includes(': error: '))).toEqual([
            'migrations/20260303-0900-b.migql.yaml:4:5: error: a todo is left: Choose a value',
        ]);
        expect(exists(folder, SCRIPT)).toBe(false);
    });

    test('lists the problems in the order of the files and places', async () => {
        const folder = project({
            'migrations/20260304-0900-c.migql.yaml': SNIPPET('20260304-0900-c', '01JG0000000000000000000003', '  - p:', '      do: update orders set total = trim(1, 2', '  - q:', '      do: update orders set total = ?'),
            'migrations/20260303-0900-b.migql.yaml': SNIPPET('20260303-0900-b', '01JG0000000000000000000002', '  - p:', '      do: update orders set total = upper()'),
        });

        const { stderr } = await mig(['compile'], { cwd: folder });
        const places = stderr.split('\n').filter(line => line.includes(': error: ')).map(line => line.split(': error: ')[0]);

        expect(places.length).toBeGreaterThan(1);
        expect(places).toEqual([...places].sort((a, b) => {
            const [fa, la, ca] = a.split(':');
            const [fb, lb, cb] = b.split(':');
            return fa < fb ? -1 : fa > fb ? 1 : Number(la) - Number(lb) || Number(ca) - Number(cb);
        }));
    });

    test('a problem of schema/ is printed with its place in the schema folder', async () => {
        const folder = project({ 'schema/20-views.sql': 'create table t (id bigint);\ncreate view other.v as select 1 as one;\n' });

        const { code, stderr } = await mig(['compile'], { cwd: folder });

        expect(code).toBe(1);
        expect(stderr).toBe('schema/20-views.sql:2:1: error: the view other.v names a schema. A run puts its objects into the schema of the migration; write the name without it.\n');
    });

    test('a warning of a snippet is printed with its place', async () => {
        const folder = project({
            'migrations/20260303-0900-b.migql.yaml': SNIPPET('20260303-0900-b', '01JG0000000000000000000002', '  - p:', '      do: alter table orders alter column total set not null'),
        });

        const { code, stderr } = await mig(['compile'], { cwd: folder });

        expect(code).toBe(0);
        expect(stderr).toMatch(/^migrations\/20260303-0900-b\.migql\.yaml:5:11: warning: /m);
    });

    test('a warning is printed with its place and does not stop the command', async () => {
        const folder = project({
            'schema/20-views.sql': 'create view v_totals as select sum(total) as total from orders;\n',
            'migrations/20260303-0900-b.migql.yaml': SNIPPET('20260303-0900-b', '01JG0000000000000000000002', '  - widen:', '      do: alter table orders alter column total type bigint'),
        });

        const { code, stdout, stderr } = await mig(['compile'], { cwd: folder });

        expect(code).toBe(0);
        expect(stderr).toMatch(/^migrations\/20260303-0900-b\.migql\.yaml:4:5: warning: the views v_totals go for a time/m);
        expect(stdout).toContain(SCRIPT);
    });
});

// M7.4-AC-05
describe('mig compile starts no database', () => {
    const NO_DATABASE: DatabaseProvider = { create: () => Promise.reject(new Error('mig compile asked for a database')), describe: () => PGLITE.describe() };

    test('a file of schema/ that PostgreSQL would refuse is not run: mig test shows that', async () => {
        const folder = project({ 'schema/20-views.sql': 'create view v_totals as\n  select sum(amount) from orders;\n' });

        const { code, stderr } = await mig(['compile'], { cwd: folder, commands: [compileCommand(NO_DATABASE)] });

        expect(stderr).toBe('');
        expect(code).toBe(0);
        expect(exists(folder, SCRIPT)).toBe(true);
    });

    test('a file of schema/ that cannot be split into statements is still a problem', async () => {
        const folder = project({ 'schema/20-views.sql': "create view v_totals as select 'open from orders;\n" });

        const { code, stderr } = await mig(['compile'], { cwd: folder, commands: [compileCommand(NO_DATABASE)] });

        expect(code).toBe(1);
        expect(stderr).toMatch(/^schema\/20-views\.sql:1:\d+: error: /);
        expect(exists(folder, SCRIPT)).toBe(false);
    });
});

// M5.1-AC-30, M5.1-AC-31
describe('mig compile', () => {
    test('writes the script that the functions of the library give, with the prefix of the ledger, and prints its fingerprint', async () => {
        const folder = project({ 'migace.yaml': 'postgresql:\n  schema: shop\nledger:\n  prefix: lg_\n' });

        const { code, stdout, stderr } = await mig(['compile'], { cwd: folder });

        expect(stderr).toBe('');
        expect(code).toBe(0);
        const script = await libraryScript(folder, 'lg_');
        // The file says more than the library knows: when it was built, and by which version. The fingerprint leaves that out.
        const written = fs.readFileSync(path.join(folder, SCRIPT), 'utf8');
        expect(withoutItsDescription(written)).toBe(script);
        expect(written.split('\n').filter(line => /^-- @migace (release|revision|built|migace|releases) /.test(line))).toEqual(['-- @migace built 2026-12-06T09:00:00Z', `-- @migace migace ${version()}`]);
        expect(stdout).toBe([
            `wrote ${SCRIPT}`,
            '  1 snippet, 1 part, 0 replaceable objects',
            `  fingerprint ${fingerprintOf(script)}`,
            '',
        ].join('\n'));
        expect(fingerprintOf(script)).toMatch(/^s1:[0-9a-f]{64}$/);
    });

    // M7.4-AC-03
    // M9.2-AC-03
    test('writes the fingerprint file next to the script: its keys in a fixed order, as the committed JSON Schema says', async () => {
        const folder = project();

        await mig(['compile'], { cwd: folder });

        const script = fs.readFileSync(path.join(folder, SCRIPT), 'utf8');
        const text = fs.readFileSync(path.join(folder, 'build/migace/migration-script-pg.json'), 'utf8');
        expect(text).toBe(`{\n  "$schema": "../../.migace/schemas/fingerprint.schema.json",\n  "fingerprint": "${fingerprintOf(script)}",\n  "script": "migration-script-pg.sql",\n  "ledger-prefix": "mig_",\n  "built": "2026-12-06T09:00:00Z",\n  "format": 3\n}\n`);
        const valid = new Ajv2020({ strict: true }).compile(JSON.parse(fs.readFileSync(FINGERPRINT_SCHEMA, 'utf8')));
        expect(valid(JSON.parse(text)), JSON.stringify(valid.errors)).toBe(true);
        expect(valid({ fingerprint: 'abc', script: 'a.sql', 'ledger-prefix': 'mig_', format: 3 })).toBe(false);
        expect(valid({ fingerprint: fingerprintOf(script), script: 'a.sql', 'ledger-prefix': 'mig_' })).toBe(false);
        // The form before, without the prefix of the ledger, is no longer one.
        expect(valid({ fingerprint: fingerprintOf(script), script: 'a.sql', format: 1 })).toBe(false);
        expect(valid({ fingerprint: fingerprintOf(script), script: 'a.sql', format: 3 })).toBe(false);
        // The prefix is part of the name of a table: it is a name of the database without quotes.
        expect(valid({ fingerprint: fingerprintOf(script), script: 'a.sql', 'ledger-prefix': 'shop_ledger_', format: 3 })).toBe(true);
        expect(valid({ fingerprint: fingerprintOf(script), script: 'a.sql', 'ledger-prefix': 'mig"; drop table x; --', format: 3 })).toBe(false);
    });

    // M9.2-AC-03
    test('the fingerprint file names the prefix of the ledger that the project sets', async () => {
        const folder = project({ 'migace.yaml': 'ledger:\n  prefix: shop_\n' });

        await mig(['compile'], { cwd: folder });

        expect(JSON.parse(fs.readFileSync(path.join(folder, 'build/migace/migration-script-pg.json'), 'utf8'))['ledger-prefix']).toBe('shop_');
        expect(fs.readFileSync(path.join(folder, SCRIPT), 'utf8')).toContain('.shop_meta (key text primary key');
    });

    // M7.13-AC-03: a project that switched rolling upgrades off keeps its snippets
    test('a part of the phase finish is built in a project without ha.enabled too, with one warning that the phase means nothing there', async () => {
        const finish = { 'migrations/20260303-0900-b.migql.yaml': SNIPPET('20260303-0900-b', '01JG0000000000000000000002', '  - p:', '      do: delete from orders where total < 0', '      phase: finish') };

        const without = await mig(['compile'], { cwd: project(finish) });
        expect(without.code).toBe(0);
        expect(without.stderr).toMatch(/^migrations\/20260303-0900-b\.migql\.yaml:\d+:\d+: warning: The part "p" has "phase: finish", which means nothing here: the project has no ha\.enabled, and a run does every part in the order of the snippets\.\n$/);

        const withHa = await mig(['compile'], { cwd: project({ ...finish, 'migace.yaml': 'ha:\n  enabled: true\n' }) });
        expect(withHa.stderr).toBe('');
        expect(withHa.code).toBe(0);
    });

    // M7.17-AC-16
    test('with ha.enabled it prints a note for a part that is generated in another form than it says, once for the part, and none without ha.enabled', async () => {
        const files = { 'migrations/20260303-0900-b.migql.yaml': SNIPPET('20260303-0900-b', '01JG0000000000000000000002',
            '  - index:', '      do: create index ix_orders_total on orders (total)', '  - drop:', '      do: alter table orders drop column note') };

        const withHa = await mig(['compile'], { cwd: project({ ...files, 'migace.yaml': 'ha:\n  enabled: true\n' }) });

        expect(withHa.code).toBe(0);
        expect(withHa.stderr.split('\n')).toEqual([
            `migrations/20260303-0900-b.migql.yaml:4:5: note: ${generatedInsteadText('create-index')}`,
            `migrations/20260303-0900-b.migql.yaml:6:5: note: ${generatedInsteadText('drop-column')}`,
            '',
        ]);
        expect((await mig(['compile'], { cwd: project(files) })).stderr).toBe('');
    });

    // Found by the tester on 1 January 2027: the letter went into the script as the sign for "not readable", and on into the rows of a customer.
    test.each([
        ['a file of schema/', 'schema/10-tables.sql', "-- The orders of M\xfcller\n"],
        ['a snippet', 'migrations/20260303-0900-b.migql.yaml', "migration: 20260303-0900-b\nuid: 01JG0000000000000000000002\nparts:\n  - p:\n      do: update orders set note = 'K\xf6ln'\n"],
        ['the project file', 'migace.yaml', "# the shop in K\xf6ln\n"],
    ])('stops at %s that is not UTF-8, names the file and its line, and writes nothing', async (_, file, latin) => {
        const folder = project();
        fs.appendFileSync(path.join(folder, file), Buffer.from(latin, 'latin1'));
        const line = fs.readFileSync(path.join(folder, file), 'latin1').split('\n').findIndex(each => /\xfc|\xf6/.test(each)) + 1;

        const { code, stderr } = await mig(['compile'], { cwd: folder });

        expect(stderr).toMatch(new RegExp(`^mig compile: ${file.replace(/\./g, '\\.')}:${line}:\\d+: the file is not UTF-8: its byte \\d+ \\((fc|f6)\\) is no part of a letter\\. `));
        expect(stderr).toContain('Save the file as UTF-8.');
        expect(code).toBe(2);
        expect(fs.existsSync(path.join(folder, 'build'))).toBe(false);
    });

    // Found by the tester on 2 January 2027: it was "an error of MIG-Ace itself", with a stack trace and without the name.
    test('stops at a folder in schema/ whose name ends in .sql, names it, and ends as for a mistake of the project', async () => {
        const folder = project();
        fs.mkdirSync(path.join(folder, 'schema/90-later.sql'));

        const { code, stderr } = await mig(['compile'], { cwd: folder });

        expect(stderr).toBe('mig compile: schema/90-later.sql: the file cannot be read: it is a folder.\n');
        expect(code).toBe(2);
    });

    // M7.38-AC-07: the database keeps the name, so that a script of another product is told what the database belongs to.
    test('the script says the name of its project, the setting name, and the fingerprint is the one of the project without a name', async () => {
        const plain = project();
        const named = project({ 'migace.yaml': 'name: bookshop\n' });
        await mig(['compile'], { cwd: plain });
        expect(await mig(['compile'], { cwd: named })).toMatchObject({ code: 0, stderr: '' });

        const script = (folder: string) => fs.readFileSync(path.join(folder, SCRIPT), 'utf8');
        expect(script(named).split('\n').filter(line => line.startsWith('-- @migace name '))).toEqual(['-- @migace name bookshop']);
        expect(script(plain).split('\n').filter(line => line.startsWith('-- @migace name '))).toEqual([]);
        expect(fingerprintOf(script(named))).toBe(fingerprintOf(script(plain)));
    });

    // M7.40-AC-01
    test('a byte order mark at the start of a schema file, of a snippet and of the project file is left out: the script is the one without it', async () => {
        const plain = project();
        const marked = project();
        for (const file of ['schema/10-tables.sql', 'migrations/20260302-0900-order-note.migql.yaml', 'migace.yaml']) {
            fs.writeFileSync(path.join(marked, file), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), fs.readFileSync(path.join(marked, file))]));
        }

        expect(await mig(['compile'], { cwd: plain })).toMatchObject({ code: 0 });
        expect(await mig(['compile'], { cwd: marked })).toMatchObject({ code: 0, stderr: '' });

        const withoutBuild = (folder: string) => fs.readFileSync(path.join(folder, SCRIPT), 'utf8').replace(/^-- @migace built .*$/m, '');
        expect(withoutBuild(marked)).toBe(withoutBuild(plain));
    });

    // M7.39-AC-06
    test('the script sets the time zone of a run: UTC, or the zone that the project names in postgresql.time-zone', async () => {
        const zoneOf = async (yaml: string) => {
            const folder = project({ 'migace.yaml': yaml });
            expect(await mig(['compile'], { cwd: folder })).toMatchObject({ code: 0 });
            return /perform set_config\('timezone', '([^']+)', false\);/.exec(fs.readFileSync(path.join(folder, 'build/migace/migration-script-pg.sql'), 'utf8'))?.[1];
        };

        expect(await zoneOf('')).toBe('UTC');
        expect(await zoneOf('postgresql:\n  time-zone: Europe/Berlin\n')).toBe('Europe/Berlin');
    });

    // M7.21-AC-22, M7.21-AC-23
    test('in a project whose native SQL reads a backslash the old way, the script runs a native part so, and the build warns at every ordinary text with a backslash', async () => {
        const native = SNIPPET('20260303-0900-b', '01JG0000000000000000000002',
            '  - paths:', '      native:', "        postgresql: update orders set note = 'C:\\new' || 'plain' where note = E'old\\n' or note = $$a\\b$$ or note = 'D:\\\\x'",
            '  - plain:', "      do: update orders set note = 'E:\\y'");
        const folder = project({ 'migace.yaml': 'postgresql:\n  native-sql:\n    standard-conforming-strings: off\n', 'migrations/20260303-0900-b.migql.yaml': native });
        const file = 'migrations/20260303-0900-b.migql.yaml';
        const warning = (text: string) => `${file}:4:5: warning: the text ${text} has a backslash, which the native SQL of this project reads as an escape: `
            + 'postgresql.native-sql.standard-conforming-strings is off. Written with an E before it, with every backslash as the old way reads it, a text means the same with both values; '
            + 'when every such text is written so, the project can leave the setting alone. See https://migace.openbrod.org/docs/native-sql#a-backslash-in-a-text\n';

        const { code, stderr } = await mig(['compile'], { cwd: folder });

        // A text with E, a text in dollar quotes and a text of MigQL are read the same with both values: no word about them.
        expect(stderr).toBe(warning("'C:\\new'") + warning("'D:\\\\x'"));
        expect(code).toBe(0);
        const script = fs.readFileSync(path.join(folder, SCRIPT), 'utf8');
        expect(script).toMatch(/select pg_temp\.migace_step\('01JG0000000000000000000002', '20260303-0900-b', 'paths', [^;]*, 'off'\)\n;/);
        // The part of MigQL in the same script is a step like any other.
        expect(script.match(/, 'off'\)\n;/g)).toHaveLength(1);
    });

    // M7.21-AC-23
    test('in a project that reads a backslash the standard way, which is the default, a backslash in a text of native SQL is the standard and no finding', async () => {
        const native = SNIPPET('20260303-0900-b', '01JG0000000000000000000002', '  - paths:', '      native:', "        postgresql: update orders set note = 'C:\\new'");
        const folder = project({ 'migrations/20260303-0900-b.migql.yaml': native });

        const { code, stderr } = await mig(['compile'], { cwd: folder });

        expect(stderr).toBe('');
        expect(code).toBe(0);
        expect(fs.readFileSync(path.join(folder, SCRIPT), 'utf8')).not.toContain(", 'off')");
    });

    // M7.8, choice 5; the list comes from the release files: M7.9-AC-14 in ha.test.ts
    test('with ha.enabled the fingerprint file of the script has a list of compatible releases; without it the file has no list', async () => {
        const folder = project({ 'migace.yaml': 'ha:\n  enabled: true\n' });

        const { code, stderr } = await mig(['compile'], { cwd: folder });

        expect(stderr).toBe('');
        expect(code).toBe(0);
        expect(fs.readFileSync(path.join(folder, SCRIPT), 'utf8').split('\n')[0]).toBe('-- @migace script format=3');
        const file = JSON.parse(fs.readFileSync(path.join(folder, 'build/migace/migration-script-pg.json'), 'utf8')) as Record<string, unknown>;
        expect(Object.keys(file)).toEqual(['$schema', 'fingerprint', 'script', 'ledger-prefix', 'compatible', 'built', 'format']);
        expect(file.compatible).toEqual([]);
        const valid = new Ajv2020({ strict: true }).compile(JSON.parse(fs.readFileSync(FINGERPRINT_SCHEMA, 'utf8')));
        expect(valid(file), JSON.stringify(valid.errors)).toBe(true);
        const fingerprint = `s1:${'ab12'.repeat(16)}`;
        expect(valid({ ...file, compatible: [{ release: '1.0.0', fingerprint }, { fingerprint }] })).toBe(true);
        expect(valid({ ...file, compatible: [fingerprint] })).toBe(false);
        expect(valid({ ...file, compatible: [{ release: '1.0.0' }] })).toBe(false);
        expect(valid({ ...file, compatible: [{ release: '1.0.0', fingerprint: 'abc' }] })).toBe(false);
        expect(valid({ ...file, release: '1.1.0' })).toBe(true);
        expect(valid({ ...file, release: '' })).toBe(false);

        const without = project();
        await mig(['compile'], { cwd: without });
        expect(JSON.parse(fs.readFileSync(path.join(without, 'build/migace/migration-script-pg.json'), 'utf8'))).not.toHaveProperty('compatible');
    });

    // M7.17-AC-01
    test('the fingerprint file names the release of the script behind its fingerprint, where a release file holds that fingerprint; a project needs no ha.enabled for it', async () => {
        const folder = project();
        const keys = () => Object.keys(JSON.parse(fs.readFileSync(path.join(folder, 'build/migace/migration-script-pg.json'), 'utf8')) as object);
        const release = () => (JSON.parse(fs.readFileSync(path.join(folder, 'build/migace/migration-script-pg.json'), 'utf8')) as { release?: string }).release;

        expect((await mig(['release', '1.0.0'], { cwd: folder })).code).toBe(0);
        await mig(['compile'], { cwd: folder });
        expect(keys()).toEqual(['$schema', 'fingerprint', 'release', 'script', 'ledger-prefix', 'built', 'format']);
        expect(release()).toBe('1.0.0');

        fs.writeFileSync(path.join(folder, 'migrations/20260303-0900-b.migql.yaml'), SNIPPET('20260303-0900-b', '01JG0000000000000000000002', '  - p:', '      do: delete from orders where total < 0'));
        await mig(['compile'], { cwd: folder });
        expect(keys()).toEqual(['$schema', 'fingerprint', 'script', 'ledger-prefix', 'built', 'format']);
    });

    // M7.10 choice 3
    test('the fingerprint file names the setup of a project that has a name, before the list of compatible releases; the fingerprint does not', async () => {
        const named = project({ 'migace.yaml': 'name: bookshop\nha:\n  enabled: true\n' });
        const plain = project({ 'migace.yaml': 'ha:\n  enabled: true\n' });
        await mig(['compile'], { cwd: named });
        await mig(['compile'], { cwd: plain });

        const file = JSON.parse(fs.readFileSync(path.join(named, 'build/migace/migration-script-pg.json'), 'utf8')) as Record<string, unknown>;
        expect(Object.keys(file)).toEqual(['$schema', 'fingerprint', 'script', 'ledger-prefix', 'name', 'compatible', 'built', 'format']);
        expect(file.name).toBe('bookshop');
        const valid = new Ajv2020({ strict: true }).compile(JSON.parse(fs.readFileSync(FINGERPRINT_SCHEMA, 'utf8')));
        expect(valid(file), JSON.stringify(valid.errors)).toBe(true);
        expect(valid({ ...file, name: 'book shop' })).toBe(false);
        // The name is a mark of the deployment, not of the schema: the fingerprint is that of the project without it. Since M7.38-AC-07
        // the script says the name in one line that the fingerprint leaves out, and is the script of the project without a name otherwise.
        const scriptOf = (folder: string) => fs.readFileSync(path.join(folder, SCRIPT), 'utf8');
        expect(fingerprintOf(scriptOf(named))).toBe(fingerprintOf(scriptOf(plain)));
        expect(scriptOf(named).replace('-- @migace name bookshop\n', '')).toBe(scriptOf(plain));

        const withoutPhases = project({ 'migace.yaml': 'name: bookshop\n' });
        await mig(['compile'], { cwd: withoutPhases });
        expect(Object.keys(JSON.parse(fs.readFileSync(path.join(withoutPhases, 'build/migace/migration-script-pg.json'), 'utf8')) as object)).toEqual(['$schema', 'fingerprint', 'script', 'ledger-prefix', 'name', 'built', 'format']);
    });

    // The database keeps a name without quotes in small letters. A prefix with a capital letter would name tables that a reader does not find.
    test('a prefix of the ledger with a capital letter is a wrong setting, not an error of MIG-Ace', async () => {
        const folder = project({ 'migace.yaml': 'ledger:\n  prefix: Shop_\n' });

        const { code, stderr } = await mig(['compile'], { cwd: folder });

        expect(stderr).toContain('ledger.prefix takes the start of a name: small letters, digits and _, and no digit first.');
        expect(code).toBe(2);
        expect(exists(folder, SCRIPT)).toBe(false);
    });

    // M7.4-AC-03
    test('with --output the fingerprint file has the name of the script with .json in place of .sql', async () => {
        const folder = project();

        await mig(['compile', '--output=out/script.sql'], { cwd: folder });
        await mig(['compile', '--output=out/no-ending'], { cwd: folder });

        expect(JSON.parse(fs.readFileSync(path.join(folder, 'out/script.json'), 'utf8')).script).toBe('script.sql');
        expect(JSON.parse(fs.readFileSync(path.join(folder, 'out/no-ending.json'), 'utf8')).script).toBe('no-ending');
        expect(exists(folder, 'build/migace/migration-script-pg.json')).toBe(false);
    });

    // M7.4-AC-04
    test.each([
        ['a statement of a part changes', { 'migrations/20260302-0900-order-note.migql.yaml': ADD_NOTE.replace('varchar(200)', 'varchar(300)') }, true],
        ['a part is added', { 'migrations/20260302-0900-order-note.migql.yaml': `${ADD_NOTE}  - second:\n      do: alter table orders add column more integer\n` }, true],
        ['a snippet is added', { 'migrations/20260303-0900-b.migql.yaml': SNIPPET('20260303-0900-b', '01JG0000000000000000000002', '  - p:', '      do: delete from orders') }, true],
        ['a file of schema/ changes', { 'schema/10-tables.sql': TABLES.replace('integer', 'bigint') }, true],
        ['a doc changes', { 'migrations/20260302-0900-order-note.migql.yaml': ADD_NOTE.replace('  - add-note:\n', '  - add-note:\n      doc: A note of the customer.\n') }, true],
        ['a snippet changes only in white space and comments', { 'migrations/20260302-0900-order-note.migql.yaml': `# The note of an order.\n${ADD_NOTE.replace('do: alter', 'do:   alter')}\n` }, false],
    ])('the fingerprint when %s', async (_name, files, changes) => {
        const fingerprintIn = async (folder: string) => {
            await mig(['compile'], { cwd: folder });
            return JSON.parse(fs.readFileSync(path.join(folder, 'build/migace/migration-script-pg.json'), 'utf8')).fingerprint;
        };

        const before = await fingerprintIn(project());
        const after = await fingerprintIn(project(files));

        expect(after !== before).toBe(changes);
    });

    test('writes to the file of --output', async () => {
        const folder = project();

        const { code, stdout } = await mig(['compile', '--output=out/script.sql'], { cwd: folder });

        expect(code).toBe(0);
        expect(stdout).toMatch(/^wrote out\/script\.sql$/m);
        expect(exists(folder, 'out/script.sql')).toBe(true);
        expect(exists(folder, SCRIPT)).toBe(false);
    });

    // M5.1-AC-32
    test('gives the same file byte for byte in another folder at the same time, with no path, no time but that of its build, and \\n at the end of every line', async () => {
        const first = project({ 'schema/20-more.sql': 'create table extra (id bigint primary key);\r\n' });
        const second = project({ 'schema/20-more.sql': 'create table extra (id bigint primary key);\n' });

        await mig(['compile'], { cwd: first });
        await mig(['compile'], { cwd: second });
        const script = fs.readFileSync(path.join(first, SCRIPT), 'utf8');

        expect(fs.readFileSync(path.join(second, SCRIPT), 'utf8')).toBe(script);
        expect(script).not.toContain(first);
        expect(script).not.toContain('\r');
        expect(withoutItsDescription(script)).not.toMatch(/20\d\d-\d\d-\d\dT\d\d/);
    });

    // M7.24-AC-09, M7.24-AC-11, M7.24-AC-14
    test('the script says what it is, behind its fingerprint: its release or the release that it comes after, the time of the build, the version of MIG-Ace, and the releases before it; the fingerprint file names the build too', async () => {
        const folder = project();
        const block = () => fs.readFileSync(path.join(folder, SCRIPT), 'utf8').split('\n').filter(line => /^-- @migace (release|revision|built|migace|releases) /.test(line));
        const file = () => JSON.parse(fs.readFileSync(path.join(folder, 'build/migace/migration-script-pg.json'), 'utf8')) as Record<string, unknown>;
        expect((await mig(['release', '1.0.0'], { cwd: folder })).code).toBe(0);

        await mig(['compile', '--revision', 'build 4711'], { cwd: folder });
        const first = fingerprintOf(fs.readFileSync(path.join(folder, SCRIPT), 'utf8'))!;
        expect(block()).toEqual(['-- @migace release 1.0.0', '-- @migace revision build 4711', '-- @migace built 2026-12-06T09:00:00Z', `-- @migace migace ${version()}`]);
        expect(file()).toMatchObject({ release: '1.0.0', revision: 'build 4711', built: '2026-12-06T09:00:00Z' });

        // A script that no release has comes after the newest one, and knows the releases before it with their fingerprints.
        fs.writeFileSync(path.join(folder, 'migrations/20260303-0900-b.migql.yaml'), SNIPPET('20260303-0900-b', '01JG0000000000000000000002', '  - p:', '      do: delete from orders where total < 0'));
        await mig(['compile'], { cwd: folder, env: { SOURCE_DATE_EPOCH: '1798761600' } });
        expect(block()).toEqual(['-- @migace release after 1.0.0', '-- @migace built 2027-01-01T00:00:00Z', `-- @migace migace ${version()}`, `-- @migace releases 1.0.0 ${first}`]);
        expect(file()).toMatchObject({ built: '2027-01-01T00:00:00Z' });
        expect(file()).not.toHaveProperty('revision');
    });

    // M7.24-AC-09
    test('the same project built at two times and from two revisions has one fingerprint and one script but for those lines', async () => {
        const folder = project();
        const built = async (...more: string[]) => {
            await mig(['compile', ...more], { cwd: folder, env: { SOURCE_DATE_EPOCH: more.length > 0 ? '1798761600' : '1798848000' } });
            return fs.readFileSync(path.join(folder, SCRIPT), 'utf8');
        };

        const [one, other] = [await built('--revision', '3f2a1bc'), await built()];

        expect(one).not.toBe(other);
        expect(fingerprintOf(one)).toBe(fingerprintOf(other));
        expect(withoutItsDescription(one)).toBe(withoutItsDescription(other));
    });

    // M5.1-AC-12
    test('fails with exit code 2 when a folder of a setting does not exist', async () => {
        const folder = folderWith({ 'migace.yaml': 'migrations: db/migrations\n', 'schema/10-tables.sql': TABLES });

        const { code, stderr } = await mig(['compile'], { cwd: folder });

        expect(code).toBe(2);
        expect(stderr).toBe('mig compile: migace.yaml:1: the folder db/migrations/ of the setting migrations does not exist. Create it: a project without a snippet has an empty folder.\n');
    });

    // M7.13-AC-04, finding 1 of the trial: a project that starts with a schema and no snippet
    test('says what to do about a missing folder of snippets: a project without a snippet has an empty one', async () => {
        const folder = folderWith({ 'migace.yaml': '', 'schema/10-tables.sql': TABLES });

        const { code, stderr } = await mig(['test'], { cwd: folder });

        expect(code).toBe(2);
        expect(stderr).toBe('mig test: the folder migrations/ of the setting migrations does not exist. Create it: a project without a snippet has an empty folder.\n');
        fs.mkdirSync(path.join(folder, 'migrations'));
        expect((await mig(['test'], { cwd: folder })).stdout).toContain('Proven with 0 baselines.');
    });

    test('names a missing folder of a default without a place', async () => {
        const folder = folderWith({ 'migace.yaml': '', 'migrations/x.txt': '' });

        expect((await mig(['compile'], { cwd: folder })).stderr).toBe('mig compile: the folder schema/ of the setting schema does not exist.\n');
    });

    // M5.1-AC-25
    test('warns once when production runs another version of PostgreSQL, and goes on', async () => {
        const folder = project({ 'migace.yaml': 'postgresql:\n  version: 16\n' });

        const { code, stderr } = await mig(['compile'], { cwd: folder });

        expect(code).toBe(0);
        expect(stderr).toMatch(/^warning: production runs PostgreSQL 16; MIG-Ace proves on PostgreSQL 18\.\d+ \(PGlite \d+\.\d+\.\d+\)\n$/);
    });

    // M5.1-AC-07
    test('has colours only when the setting color allows them', async () => {
        const folder = project({ 'migrations/20260303-0900-b.migql.yaml': SNIPPET('20260303-0900-b', '01JG0000000000000000000002', '  - p:', '      todo: x', '      do: delete from orders') });

        expect((await mig(['compile', '--color', 'always'], { cwd: folder })).stderr).toContain('\u001b[');
        expect((await mig(['compile'], { cwd: folder })).stderr).not.toContain('\u001b[');
        expect((await mig(['compile'], { cwd: folder, terminal: true })).stderr).toContain('\u001b[');
        expect((await mig(['compile'], { cwd: folder, terminal: true, env: { NO_COLOR: '1' } })).stderr).not.toContain('\u001b[');
        expect((await mig(['compile', '--color', 'never'], { cwd: folder, terminal: true })).stderr).not.toContain('\u001b[');
    });
});

// M5.1-AC-34
describe('The bookshop', () => {
    test('has a migace.yaml; mig compile and mig config work in it', async () => {
        const folder = bookshopCopy();

        const compiled = await mig(['compile'], { cwd: folder });
        const config = await mig(['config'], { cwd: folder });

        expect(compiled.stderr).not.toContain(': error: ');
        expect(compiled.stderr).toMatch(/^migrations\/20260615-0900-order-total-bigint\.migql\.yaml:\d+:5: warning: the views v_order_totals, v_top_customers go for a time/m);
        expect(compiled.code).toBe(0);
        expect(compiled.stdout).toMatch(/^ {2}10 snippets, \d+ parts, 6 replaceable objects$/m);
        expect(config.code).toBe(0);
        expect(fs.existsSync(path.join(folder, 'migace.yaml'))).toBe(true);
    });
});

/** The script as the functions of the library make it. */
async function libraryScript(folder: string, ledgerPrefix: string): Promise<string> {
    return writeScript(await compilePlan(await loadProject(path.join(folder, 'migrations')), { schemaFolder: path.join(folder, 'schema'), ledgerPrefix }));
}

// M8.1-AC-02
describe('The reference to the schema in the fingerprint file', () => {
    const fingerprintFile = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;

    test('is the path from the folder of the file, and the schemas are written when they are missing', async () => {
        const folder = project();

        await mig(['compile', '--output', 'out/deep/down/script.sql'], { cwd: folder });

        expect(fingerprintFile(path.join(folder, 'out/deep/down/script.json')).$schema).toBe('../../../.migace/schemas/fingerprint.schema.json');
        expect(fs.readdirSync(path.join(folder, '.migace/schemas'))).toHaveLength(7);
    });

    test('a project that lacks one schema gets it; with all of them there, none is touched', async () => {
        const folder = project();
        await mig(['schemas'], { cwd: folder });
        const schemas = path.join(folder, '.migace/schemas');
        fs.rmSync(path.join(schemas, 'user.schema.json'));

        await mig(['compile'], { cwd: folder });
        expect(fs.readdirSync(schemas)).toHaveLength(7);

        fs.writeFileSync(path.join(schemas, 'user.schema.json'), '{}\n');
        await mig(['compile'], { cwd: folder });
        expect(fs.readFileSync(path.join(schemas, 'user.schema.json'), 'utf8')).toBe('{}\n');
    });

    // M7.21-AC-29: what a script would still do, the script says itself in a dry run. No third file is written.
    test('a build writes the script and its fingerprint file and nothing else next to them', async () => {
        const folder = project();
        const outside = folderWith({});

        await mig(['compile', '--output', path.join(outside, 'script.sql')], { cwd: folder });

        expect(fs.readdirSync(outside).sort()).toEqual(['script.json', 'script.sql']);
        // The fingerprint file stays as small as it was: the check at the start of an application reads nothing about single parts.
        expect(Object.keys(fingerprintFile(path.join(outside, 'script.json')))).toEqual(['fingerprint', 'script', 'ledger-prefix', 'built', 'format']);
    });

    test('a file outside the project has none, and no schema is written for it', async () => {
        const folder = project();
        const outside = folderWith({});

        await mig(['compile', '--output', path.join(outside, 'script.sql')], { cwd: folder });

        expect(Object.keys(fingerprintFile(path.join(outside, 'script.json')))).toEqual(['fingerprint', 'script', 'ledger-prefix', 'built', 'format']);
        expect(exists(folder, '.migace')).toBe(false);
    });

    test('a compile that fails writes no schema', async () => {
        const folder = project({ 'migrations/20260303-0900-b.migql.yaml': SNIPPET('20260303-0900-b', '01JG0000000000000000000002', '  - p:', '      do: update orders set total = ?') });

        expect((await mig(['compile'], { cwd: folder })).code).toBe(1);

        expect(exists(folder, '.migace')).toBe(false);
    });
});
