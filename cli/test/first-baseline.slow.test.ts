import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { folderWith, mig } from './support.js';

const HIBERNATE = fs.readFileSync(fileURLToPath(new URL('./fixtures/hibernate-first-hour/101-generated.sql', import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const project = (schema: string) => folderWith({ 'migace.yaml': '', 'migrations/x.txt': '', 'schema/101-generated.sql': schema });
const run = (args: string[], folder: string) => mig(args, { cwd: folder, env: { NO_COLOR: '1' } });
const dump = (folder: string, name: string) => fs.readFileSync(path.join(folder, 'baselines', name, `${name}.sql`), 'utf8');
/** How many rows the dump of a baseline has for a table. */
const rowsOf = (text: string, table: string) => text.split('\n').filter(line => line.startsWith(`INSERT INTO public.${table} `)).length;

// M7.34-AC-01, M7.34-AC-03: the first command of a new project, on the table that Hibernate writes for @Enumerated(EnumType.STRING).
describe('The first baseline of a Hibernate project', () => {
    const SHELF = "    create table shelf (\n        id bigint not null,\n        place varchar(10) not null check ((place in ('HALL','CELLAR'))),\n        primary key (id)\n    );\n";

    test('is made for an entity with an enum as a text and its check, and mig make goes on from it', async () => {
        const folder = project(SHELF);

        const made = await run(['baseline', '1.0.0'], folder);

        expect(made.stderr).toBe('');
        expect(made.code).toBe(0);
        expect(made.stdout).toMatch(/^ {2}1 table, 1 row: shelf$/m);
        expect(dump(folder, '1.0.0')).toMatch(/^INSERT INTO public\.shelf VALUES \(\d+, '(HALL|CELLAR)'\);$/m);

        fs.writeFileSync(path.join(folder, 'schema/101-generated.sql'), SHELF.replace("        primary key (id)", "        room varchar(20),\n        primary key (id)"));
        const next = await run(['make', '--batch'], folder);
        expect(next.code, next.stdout + next.stderr).toBe(0);
        const [snippet] = fs.readdirSync(path.join(folder, 'migrations')).filter(name => name.endsWith('.migql.yaml'));
        // The column alone: the check of the enum reads the same in schema/ and in the baseline, which was dumped and loaded.
        expect(fs.readFileSync(path.join(folder, 'migrations', snippet), 'utf8').match(/^ {2}- [\w-]+:$/gm)).toEqual(['  - shelf-add-column-room:']);
        const proven = await run(['test'], folder);
        expect(proven.stdout).toMatch(/^Proven with 1 baseline\.$/m);
    }, 300_000);

    // M7.41-AC-13: found by the tester on 1 January 2027. mig make wrote files for such a name and ended well, and mig test found up to thirty errors in them.
    test('a name with a double quote stops mig baseline and mig make before they write, with the sentence that MigQL has for such a name', async () => {
        const folder = project('create table "a""b" (id bigint not null, primary key (id));\n');

        const first = await run(['baseline', '1.0.0'], folder);

        // The key that PostgreSQL names after the table is named too.
        expect(first.stderr.split('\n')[0]).toBe('mig baseline: the table a"b has a double quote in its name. A double quote inside a name is not supported. Choose a name without it.');
        expect(first.code).toBe(1);
        expect(fs.existsSync(path.join(folder, 'baselines'))).toBe(false);

        const plain = project(SHELF);
        await run(['baseline', '1.0.0'], plain);
        fs.writeFileSync(path.join(plain, 'schema/101-generated.sql'), `${SHELF}create table "a""b" (id bigint not null, primary key (id));\n`);
        const made = await run(['make', '--batch'], plain);

        expect(made.stderr).toContain('mig make: the table a"b has a double quote in its name. A double quote inside a name is not supported. Choose a name without it.\n');
        expect(made.code).toBe(1);
        expect(fs.readdirSync(path.join(plain, 'migrations')).filter(name => name.endsWith('.migql.yaml'))).toEqual([]);
    }, 300_000);

    // M7.35-AC-19: enums in three mappings, @Embedded, @ElementCollection, inheritance in its three forms, @Version, a mandatory @Lob,
    // a composite key, @ManyToMany, sequences and an identity, a name that needs quotes. The schema is committed as text.
    test('is made from the schema that Hibernate writes for the entities of a first hour: every table gets its rows, a mandatory @Lob among them', async () => {
        const folder = project(HIBERNATE);

        const made = await run(['baseline', '1.0.0'], folder);

        expect(made.stderr).toBe('');
        expect(made.code).toBe(0);
        const tables = ['author', 'author_nicknames', 'book', 'book_author', 'letter', 'order', 'parcel', 'payment', 'stock', 'truck', 'van', 'vehicle'];
        expect(made.stdout).toMatch(new RegExp(`^ {2}12 tables, \\d+ rows: ${tables.join(', ')}$`, 'm'));
        const text = dump(folder, '1.0.0');
        for (const table of tables) {
            expect(rowsOf(text, table === 'order' ? '"order"' : table), table).toBeGreaterThanOrEqual(1);
        }
        const proven = await run(['test'], folder);
        expect(proven.stdout, proven.stderr).toMatch(/^Proven with 1 baseline\.$/m);
    }, 300_000);
});

// M7.34-AC-02
describe('A check that mig baseline cannot read', () => {
    const TABLES = ['create table room (id bigint primary key, code varchar(10) not null check (code = upper(code)), note varchar(10));',
        'create table span (id bigint primary key, low integer not null, high integer not null, constraint ck_span check (low < high));',
        'create table armchair (id bigint primary key, room_id bigint not null references room);',
        'create table guest (id bigint primary key, name varchar(50) not null);', ''].join('\n');

    test('does not stop the command: every table and check without a row is named, the baseline is written with the rows that could be made, and the message says how to add the others', async () => {
        const folder = project(TABLES);

        const made = await run(['baseline', '1.0.0'], folder);

        expect(made.code).toBe(0);
        expect(made.stderr.split('\n')).toEqual([
            // In the order of their names; room, which has two rows, once.
            'mig baseline: rows could not be made for 3 tables. The baseline is written with the other rows.',
            '  armchair: the table room has no row for the column room_id',
            '  room: the check room_code_check, ((code)::text = upper((code)::text)), refuses a generated value of code',
            '  span: the check ck_span, (low < high), refuses the generated values of low, high',
            'Give these rows in a file, in the form of the entries of testdata, and make the baseline again: mig baseline 1.0.0 --replace --rows <file>',
            'A row of the file comes before the generated rows, so a generated row can refer to it. See https://migace.openbrod.org/docs/proof-loop/#rows-that-mig-baseline-cannot-make',
            '',
        ]);
        expect(made.stdout).toMatch(/^ {2}4 tables, 1 row: armchair, guest, room, span$/m);
        expect(rowsOf(dump(folder, '1.0.0'), 'guest')).toBe(1);
    }, 300_000);

    // Found by the tester on 2 January 2027: with a unique enum, boolean, bytea or jsonb the command never ended and said nothing.
    test('ends where a unique column has a type with one made-up value: the second row of that table is named, and a unique bytea and jsonb get two rows', async () => {
        const folder = project(["create type kind as enum ('mail', 'sms', 'post');", 'create table notice (id bigint primary key, kind kind not null unique, note varchar(10));',
            'create table token (id bigint primary key, hash bytea unique, claims jsonb unique);', ''].join('\n'));

        const made = await run(['baseline', '1.0.0'], folder);

        expect(made.code).toBe(0);
        expect(made.stderr).toContain('  notice: The table notice has a row with the one value that MIG-Ace makes up for the column kind (kind)');
        expect(made.stderr).not.toContain('token');
        expect([rowsOf(dump(folder, '1.0.0'), 'notice'), rowsOf(dump(folder, '1.0.0'), 'token')]).toEqual([1, 2]);
    }, 120_000);

    // Found by the tester on 2 January 2027: "no row can be the first", and no baseline for any table of the project.
    test('is made for a tree whose root is its own parent: the first row of that table refers to itself', async () => {
        const folder = project(['create table category (id bigint primary key, name varchar(40) not null, parent_id bigint not null, constraint parent foreign key (parent_id) references category (id));',
            'create table item (id bigint primary key, category_id bigint not null references category);', ''].join('\n'));

        const made = await run(['baseline', '1.0.0'], folder);

        expect(made).toMatchObject({ code: 0, stderr: '' });
        expect([rowsOf(dump(folder, '1.0.0'), 'category'), rowsOf(dump(folder, '1.0.0'), 'item')]).toEqual([1, 1]);
    }, 120_000);

    // Found by the tester on 2 January 2027: `collation "de-x-icu" for encoding "UTF8" does not exist`, for a collation that every server has.
    test('is made for a column that is sorted in German, and the proof of the project passes', async () => {
        const folder = project('create table book (id bigint primary key, title varchar(40) collate "de-x-icu");\n');

        const made = await run(['baseline', '1.0.0'], folder);
        const proven = await run(['test'], folder);

        expect(made).toMatchObject({ code: 0, stderr: '' });
        expect(dump(folder, '1.0.0')).toContain('"de-x-icu"');
        expect(proven, proven.stdout + proven.stderr).toMatchObject({ code: 0 });
    }, 120_000);

    test('with --rows the rows of the file are inserted first, a generated row refers to them, and nothing is left to say', async () => {
        const folder = project(TABLES);
        fs.writeFileSync(path.join(folder, 'rows.yaml'), ['testdata:', '  - table: room', '    as: hall', '    fill: all', "    row: { code: 'HALL' }",
            '  - table: span', '    fill: all', '    row: { low: 1, high: 2 }',
            '  - table: armchair', '    fill: all', '    row: { room_id: hall.id }', ''].join('\n'));

        const made = await run(['baseline', '1.0.0', '--rows', 'rows.yaml'], folder);

        expect(made.stderr).toBe('');
        expect(made.code).toBe(0);
        const text = dump(folder, '1.0.0');
        expect([rowsOf(text, 'room'), rowsOf(text, 'span'), rowsOf(text, 'guest')]).toEqual([1, 1, 1]);
        // The row of the file and a generated row that found the room of the file.
        expect(rowsOf(text, 'armchair')).toBe(2);
        expect(made.stdout).toMatch(/^ {2}3 rows of rows\.yaml$/m);
        // The three of the file, and a generated one of guest and of armchair.
        expect(made.stdout).toMatch(/^ {2}4 tables, 5 rows: armchair, guest, room, span$/m);
    }, 300_000);

    test('a row of the file that the database refuses, a table that the schema does not have, and a file that is not there end the command with the place', async () => {
        const folder = project(TABLES);
        const withRows = async (lines: string[]) => {
            fs.writeFileSync(path.join(folder, 'rows.yaml'), [...lines, ''].join('\n'));
            return run(['baseline', '1.0.0', '--rows', 'rows.yaml'], folder);
        };

        const refused = await withRows(['testdata:', '  - table: room', '    fill: all', "    row: { code: 'hall' }"]);
        expect(refused.code).toBe(1);
        expect(refused.stderr).toContain('rows.yaml:2: the row of room cannot be inserted: new row for relation "room" violates check constraint "room_code_check"');
        expect(fs.existsSync(path.join(folder, 'baselines'))).toBe(false);

        const unknown = await withRows(['testdata:', '  - table: floor', '    fill: all']);
        expect([unknown.code, unknown.stderr]).toEqual([1, expect.stringContaining('rows.yaml:2: the row of floor cannot be inserted: The table floor does not exist')]);

        const wrong = await withRows(['testdata:', '  - tabel: room']);
        expect([wrong.code, wrong.stderr]).toEqual([1, expect.stringMatching(/^rows\.yaml:2:\d+: error: /)]);

        const missing = await run(['baseline', '1.0.0', '--rows', 'none.yaml'], folder);
        expect([missing.code, missing.stderr]).toEqual([2, expect.stringContaining('the file of rows none.yaml does not exist')]);
    }, 300_000);
});
