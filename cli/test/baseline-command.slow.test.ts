import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { loadStatements, PGLITE } from '@openbrod/migace-postgresql';
import { statementsOf } from '@openbrod/migace-migql';
import { bookshopCopy, folderWith, mig } from './support.js';

const steps = (stdout: string) => stdout.split('\n').filter(line => /^\S/.test(line));

// M5.3-AC-35, M5.3-AC-36, M5.3-AC-37, M5.3-AC-39, M5.3-AC-40
describe('mig baseline', () => {
    test('makes the folder of the baseline with one dump, which mig test proves', async () => {
        const folder = bookshopCopy();
        fs.rmSync(path.join(folder, 'baselines'), { recursive: true });

        const made = await mig(['baseline', '1.3.0'], { cwd: folder });

        expect(made.stderr).not.toContain(': error: ');
        expect(made.code).toBe(0);
        expect(fs.readdirSync(path.join(folder, 'baselines/1.3.0'))).toEqual(['1.3.0.sql']);
        expect(made.stdout).toMatch(/^wrote baselines\/1\.3\.0\/1\.3\.0\.sql$/m);
        expect(made.stdout).toMatch(/^ {2}6 tables, 9 rows: book, customer, order_item, order_status, orders, review$/m);
        const tested = await mig(['test'], { cwd: folder });
        expect(steps(tested.stdout).at(-1)).toBe('Proven with 1 baseline.');
    });

    test('has the install of now: every snippet included, every table with a full and a minimal row, and no row in the tables of the ledger', async () => {
        const folder = bookshopCopy();
        await mig(['baseline', '1.3.0'], { cwd: folder });
        const database = await PGLITE.create();
        try {
            await loadStatements(database, statementsOf(fs.readFileSync(path.join(folder, 'baselines/1.3.0/1.3.0.sql'), 'utf8')).map(each => ({ ...each, file: 'x' })));

            expect(await database.query("select count(*)::integer as snippets, count(*) filter (where state = 'included')::integer as included from public.mig_snippet"))
                .toEqual([{ snippets: 10, included: 10 }]);
            expect(await database.query('select count(*)::integer as rows from public.review')).toEqual([{ rows: 2 }]);
            expect(await database.query('select count(*)::integer as rows from public.review where review_text is null')).toEqual([{ rows: 1 }]);
            // The ledger has the steps of the install only, and no test row.
            expect(await database.query("select count(*)::integer as runs from public.mig_part_run where snippet_uid not like '@%'")).toEqual([{ runs: 0 }]);
        } finally {
            await database.close();
        }
    });

    test('gives the same file, byte for byte, every time', async () => {
        const first = bookshopCopy();
        const second = bookshopCopy();

        await mig(['baseline', 'b'], { cwd: first });
        await mig(['baseline', 'b'], { cwd: second });

        expect(fs.readFileSync(path.join(second, 'baselines/b/b.sql'), 'utf8')).toBe(fs.readFileSync(path.join(first, 'baselines/b/b.sql'), 'utf8'));
    });

    test('with a name that a baseline has already ends with exit code 2, unless --replace is given', async () => {
        const folder = bookshopCopy();

        const refused = await mig(['baseline', '1.0.0'], { cwd: folder });
        const replaced = await mig(['baseline', '1.0.0', '--replace'], { cwd: folder });

        expect(refused.code).toBe(2);
        expect(refused.stderr).toContain('mig baseline: the baseline 1.0.0 exists already in baselines/1.0.0/. Give another name, or --replace to make it again.\n');
        expect(replaced.code).toBe(0);
        expect(fs.readdirSync(path.join(folder, 'baselines/1.0.0'))).toEqual(['1.0.0.sql']);
    });

    // M5.3-AC-41
    test('of the bookshop is migrated by mig test with only a snippet that is added later', async () => {
        const folder = bookshopCopy();
        fs.rmSync(path.join(folder, 'baselines'), { recursive: true });
        await mig(['baseline', '1.3.0'], { cwd: folder });
        fs.writeFileSync(path.join(folder, 'migrations/20261001-0900-book-isbn.migql.yaml'), 'migration: 20261001-0900-book-isbn\nuid: 01JG0000000000000000000097\nparts:\n' +
            '  - add-isbn:\n      do: alter table book add column isbn varchar(17)\n\ntestdata:\n  - table: book\n    fill: all\n');
        fs.writeFileSync(path.join(folder, 'schema/101-generated.sql'), fs.readFileSync(path.join(folder, 'schema/101-generated.sql'), 'utf8')
            .replace('  stock       integer       not null,', '  stock       integer       not null,\n  isbn        varchar(17),'));

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(0);
        expect(steps(stdout)).toContain('1.3.0      migrated: 1 snippet, 1 part                      ok');
    });

    test('without a name ends with exit code 2 and says how to call it', async () => {
        const { code, stderr } = await mig(['baseline'], { cwd: bookshopCopy() });

        expect(code).toBe(2);
        expect(stderr).toContain('mig baseline: the baseline needs a name: mig baseline <name>, for example the release of the database: mig baseline 1.3.0.\n');
    });
});

// M5.3-AC-38, M6.4-AC-15
describe('The rows of a baseline', () => {
    test('are inserted in the order of the foreign keys; a reference in a ring is set when the row to point to is there', async () => {
        const folder = folderWith({
            'migace.yaml': '', 'migrations/x.txt': '',
            'schema/10-tables.sql': [
                'create table author (id bigint primary key, name text not null, favourite_book_id bigint);',
                'create table book (id bigint primary key, author_id bigint not null references author, title text not null);',
                'alter table author add foreign key (favourite_book_id) references book;',
            ].join('\n'),
        });

        const { code } = await mig(['baseline', 'b'], { cwd: folder });

        expect(code).toBe(0);
        const dump = fs.readFileSync(path.join(folder, 'baselines/b/b.sql'), 'utf8');
        expect(dump.indexOf('INSERT INTO public.author')).toBeLessThan(dump.indexOf('INSERT INTO public.book'));
        const [, book] = /^INSERT INTO public\.book VALUES \((\d+), /m.exec(dump)!;
        expect(dump.match(/^INSERT INTO public\.author VALUES .*$/gm)!.map(line => /, (\w+)\);$/.exec(line)![1]).sort()).toEqual([book, 'NULL']);
    });

    // M7.28-AC-05: the two rows of such a table took the same row of the parent, and the second one was a duplicate key.
    test('of a table whose primary key is a foreign key are two, each on a row of the parent of its own', async () => {
        const folder = folderWith({
            'migace.yaml': '', 'migrations/x.txt': '',
            'schema/10-tables.sql': [
                'create table customer (id bigint primary key, name text not null, mail text);',
                'create table customer_profile (customer_id bigint primary key references customer, about text);',
            ].join('\n'),
        });

        const { code, stderr } = await mig(['baseline', 'b'], { cwd: folder });

        expect(stderr).toBe('');
        expect(code).toBe(0);
        const dump = fs.readFileSync(path.join(folder, 'baselines/b/b.sql'), 'utf8');
        const keysOf = (tableName: string) => dump.match(new RegExp(`^INSERT INTO public\\.${tableName} VALUES \\((\\d+),`, 'gm'))!.map(line => /\((\d+),/.exec(line)![1]);
        expect(keysOf('customer')).toHaveLength(3);
        expect(new Set(keysOf('customer_profile')).size).toBe(2);
        expect(keysOf('customer')).toEqual(expect.arrayContaining(keysOf('customer_profile')));
    });

    // M7.34-AC-01: mig baseline reads a simple check as mig make does.
    test('a row passes a check that compares a column with a constant, a range and a list of values', async () => {
        const folder = folderWith({ 'migace.yaml': '', 'migrations/x.txt': '',
            'schema/10-tables.sql': "create table review (id bigint primary key, stars integer not null check (stars > 3), weight integer not null check (weight between 10 and 20), kind varchar(10) not null check (kind in ('SHORT', 'LONG')));\n" });

        const { code, stderr, stdout } = await mig(['baseline', 'b'], { cwd: folder });

        expect([code, stderr]).toEqual([0, '']);
        expect(stdout).toMatch(/^ {2}1 table, 1 row: review$/m);
        expect(fs.readFileSync(path.join(folder, 'baselines/b/b.sql'), 'utf8')).toMatch(/^INSERT INTO public\.review VALUES \(\d+, 4, 10, 'SHORT'\);$/m);
    });

    test('a project with a problem, or with a file of schema/ that fails, ends with exit code 1 and writes nothing', async () => {
        const broken = folderWith({ 'migace.yaml': '', 'schema/10-tables.sql': 'create table t (id bigint);\n',
            'migrations/20260302-0900-a.migql.yaml': 'migration: 20260302-0900-a\nuid: 01JG0000000000000000000095\nparts:\n  - p:\n      todo: x\n      do: delete from t\n' });
        const failing = folderWith({ 'migace.yaml': '', 'migrations/x.txt': '', 'schema/10-tables.sql': 'create view v as select amount from nowhere;\n' });

        const problem = await mig(['baseline', 'b'], { cwd: broken });
        const failed = await mig(['baseline', 'b'], { cwd: failing });

        expect(problem.code).toBe(1);
        expect(failed.code).toBe(1);
        expect(failed.stderr).toContain('schema/10-tables.sql:1: error: PostgreSQL refused this statement: relation "nowhere" does not exist');
        expect(fs.existsSync(path.join(broken, 'baselines'))).toBe(false);
        expect(fs.existsSync(path.join(failing, 'baselines'))).toBe(false);
    });

    // M6.4-AC-16
    test('of a ring of mandatory foreign keys are inserted in one transaction when one of them is deferrable', async () => {
        const folder = folderWith({
            'migace.yaml': '', 'migrations/x.txt': '',
            'schema/10-tables.sql': [
                'create table a (id bigint primary key, b_id bigint not null);',
                'create table b (id bigint primary key, a_id bigint not null references a);',
                'alter table a add foreign key (b_id) references b deferrable initially deferred;',
            ].join('\n'),
        });

        const { code, stdout } = await mig(['baseline', 'b'], { cwd: folder });

        expect(code).toBe(0);
        expect(stdout).toContain('  2 tables, 2 rows: a, b\n');
        expect(steps((await mig(['test'], { cwd: folder })).stdout).at(-1)).toBe('Proven with 1 baseline.');
    });

    // M7.34-AC-02: a row that cannot be made is named, and the baseline is written with the others.
    test('that cannot get its reference, because a check refuses it, is left out and named', async () => {
        const folder = folderWith({ 'migace.yaml': '', 'migrations/x.txt': '',
            'schema/10-tables.sql': 'create table category (id bigint primary key, parent_id bigint references category, constraint ck_top check (parent_id is null)); create table wishlist (id bigint primary key);\n' });

        const { code, stderr } = await mig(['baseline', 'b'], { cwd: folder });

        expect(code).toBe(0);
        expect(stderr.split('\n').slice(0, 2)).toEqual(['mig baseline: rows could not be made for 1 table. The baseline is written with the other rows.',
            '  category: a reference that waited for its row could not be set: new row for relation "category" violates check constraint "ck_top"']);
        // The row is there, with its reference empty, and so is the row that has none.
        expect(fs.readFileSync(path.join(folder, 'baselines/b/b.sql'), 'utf8').split('\n').filter(line => /^INSERT INTO public\.category VALUES \(\d+, NULL\);$/.test(line))).toHaveLength(2);
    });

    // M6.4-AC-18
    test('a ring of mandatory foreign keys is an error that names the tables and the foreign keys', async () => {
        const folder = folderWith({
            'migace.yaml': '', 'migrations/x.txt': '',
            'schema/10-tables.sql': [
                'create table a (id bigint primary key, b_id bigint not null);',
                'create table b (id bigint primary key, a_id bigint not null references a);',
                'alter table a add foreign key (b_id) references b;',
            ].join('\n'),
        });

        const { code, stderr } = await mig(['baseline', 'b'], { cwd: folder });

        expect(code).toBe(1);
        expect(stderr).toContain('mig baseline: the tables a, b refer to each other with the foreign keys a_b_id_fkey, b_a_id_fkey, which can neither be empty nor be checked at the end of a transaction. ' +
            'No row can be the first. Let a column of one of them be empty, or make one deferrable.\n');
    });
});
