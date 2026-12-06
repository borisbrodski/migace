import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { fingerprint } from '@migace/core';
import { compilePlan, loadProject } from '@migace/migql';
import { PGLITE, PostgresqlSchemaReader, writeScript } from '@migace/postgresql';
import { bookshopCopy, folderWith, mig } from './support.js';

const SNIPPET = (name: string, uid: string, ...part: string[]) => [`migration: ${name}`, `uid: ${uid}`, 'parts:', ...part].join('\n') + '\n';
const ADD_NOTE = SNIPPET('20260302-0900-order-note', '01JG0000000000000000000001', '  - add-note:', '      do: alter table orders add column note varchar(200)');
const TABLES = 'create table orders (id bigint primary key, total integer not null);\n';

/** A small project: one table in schema/ and one snippet. */
function project(files: Record<string, string> = {}): string {
    return folderWith({ 'migace.yaml': '', 'schema/10-tables.sql': TABLES, 'migrations/20260302-0900-order-note.migql.yaml': ADD_NOTE, ...files });
}

const SCRIPT = 'build/migace/migration-script-pg.sql';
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

// M5.1-AC-29
describe('mig compile with a file of schema/ that fails', () => {
    test('ends with exit code 1 with the file, the line, the statement and the message of PostgreSQL, and writes nothing', async () => {
        const folder = project({ 'schema/20-views.sql': '-- the totals\ncreate view v_totals as\n  select sum(amount) from orders;\n' });

        const { code, stderr } = await mig(['compile'], { cwd: folder });

        expect(code).toBe(1);
        expect(stderr).toBe([
            'schema/20-views.sql:1: error: PostgreSQL refused this statement: column "amount" does not exist',
            '  -- the totals',
            '  create view v_totals as',
            '    select sum(amount) from orders',
            '',
        ].join('\n'));
        expect(exists(folder, SCRIPT)).toBe(false);
    });
});

// M5.1-AC-30, M5.1-AC-31
describe('mig compile', () => {
    test('writes the script that the functions of the library give, with the fingerprint and the prefix of the ledger', async () => {
        const folder = project({ 'migace.yaml': 'postgresql:\n  schema: shop\nledger:\n  prefix: lg_\n' });

        const { code, stdout, stderr } = await mig(['compile'], { cwd: folder });

        expect(stderr).toBe('');
        expect(code).toBe(0);
        const expected = await libraryScript(folder, 'shop', 'lg_');
        expect(fs.readFileSync(path.join(folder, SCRIPT), 'utf8')).toBe(expected.script);
        expect(stdout).toBe([
            `wrote ${SCRIPT}`,
            '  1 snippet, 1 part, 0 replaceable objects',
            `  fingerprint ${expected.fingerprint}`,
            '',
        ].join('\n'));
    });

    // M5.5-AC-13
    test('notes the objects of schema/ that the proof does not compare, one line for every kind, and succeeds', async () => {
        const folder = project({ 'schema/20-types.sql': 'create type address_type as (street text, city text);\ncreate type money_pair as (a integer, b integer);\n' +
            'create type price_range as range (subtype = integer);\n' });

        const { code, stdout } = await mig(['compile'], { cwd: folder });

        expect(code).toBe(0);
        expect(stdout.split('\n').filter(line => line.includes('not compared'))).toEqual([
            '  not compared: composite types address_type, money_pair',
            '  not compared: range type price_range',
        ]);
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
    test('gives the same file byte for byte in another folder, with no time, no path and \\n at the end of every line', async () => {
        const first = project({ 'schema/20-more.sql': 'create table extra (id bigint primary key);\r\n' });
        const second = project({ 'schema/20-more.sql': 'create table extra (id bigint primary key);\n' });

        await mig(['compile'], { cwd: first });
        await mig(['compile'], { cwd: second });
        const script = fs.readFileSync(path.join(first, SCRIPT), 'utf8');

        expect(fs.readFileSync(path.join(second, SCRIPT), 'utf8')).toBe(script);
        expect(script).not.toContain(first);
        expect(script).not.toContain('\r');
        expect(script).not.toMatch(/20\d\d-\d\d-\d\dT\d\d/);
    });

    // M5.1-AC-12
    test('fails with exit code 2 when a folder of a setting does not exist', async () => {
        const folder = folderWith({ 'migace.yaml': 'migrations: db/migrations\n', 'schema/10-tables.sql': TABLES });

        const { code, stderr } = await mig(['compile'], { cwd: folder });

        expect(code).toBe(2);
        expect(stderr).toBe('mig compile: migace.yaml:1: the folder db/migrations/ of the setting migrations does not exist.\n');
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
        expect(compiled.stdout).toMatch(/^ {2}10 snippets, \d+ parts, 5 replaceable objects$/m);
        expect(config.code).toBe(0);
        expect(fs.existsSync(path.join(folder, 'migace.yaml'))).toBe(true);
    });
});

/** The script and the fingerprint as the functions of the library make them. */
async function libraryScript(folder: string, schema: string, ledgerPrefix: string): Promise<{ script: string, fingerprint: string }> {
    const database = await PGLITE.create();
    try {
        await database.send(`create schema ${schema}; set search_path to ${schema}; ${TABLES}`);
        const model = await new PostgresqlSchemaReader((sql, parameters) => database.query(sql, parameters), { schema }).read();
        const plan = await compilePlan(await loadProject(path.join(folder, 'migrations')), { schemaFolder: path.join(folder, 'schema'), ledgerPrefix, fingerprint: fingerprint(model) });
        return { script: writeScript(plan), fingerprint: fingerprint(model) };
    } finally {
        await database.close();
    }
}
