import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { folderWith, mig } from './support.js';

const snippet = (name: string, uid: string, ...parts: string[]) => [`migration: ${name}`, `uid: ${uid}`, 'parts:', ...parts].join('\n') + '\n';
const write = (folder: string, file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.writeFileSync(path.join(folder, file), text);
};
const BOOK = 'create table book (id bigint primary key, title varchar(100));\n';
const SEQUENCE = 'create sequence book_seq increment by 50;\n';
const CREATE = ['  - create-sequence:', '      native:', '        postgresql: create sequence book_seq increment by 50'];
const BEHIND = ['  - start-behind-the-rows:', '      native:', "        postgresql: select setval('book_seq', max(id)::bigint) from book having max(id) >= 1"];
const SNIPPET = 'migrations/20270102-0900-book-numbers.migql.yaml';

/** A project whose baseline `base` has the table book with a row, and whose next snippet is given. */
async function project(tables: string, later: string[], schema: string): Promise<string> {
    const folder = folderWith({ 'migace.yaml': '', 'schema/10-tables.sql': tables });
    fs.mkdirSync(path.join(folder, 'migrations'));
    expect(await mig(['baseline', 'base'], { cwd: folder })).toMatchObject({ stderr: '', code: 0 });
    write(folder, SNIPPET, snippet('20270102-0900-book-numbers', '01JG0000000000000000000009', ...later));
    write(folder, 'schema/10-tables.sql', schema);
    return folder;
}

// M7.40-AC-15 (in place of M7.39-AC-16): found by the tester on 31 December 2026. An entity went from numbers of its own to a
// sequence; the sequence started at 1, the proof passed, and the first new row of the application met a key that existed.
describe('A new sequence that is to feed the key of a table with rows', () => {
    test('fails the proof where it would give a number at or below a key that was there before the upgrade, and the message names the part to write', async () => {
        const folder = await project(BOOK, CREATE, BOOK + SEQUENCE);

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(stdout).toContain('the sequence book_seq would give 1 next, and book.id has the key 9223372036854775807 from before the upgrade');
        expect(stdout).toContain('A row that takes its number from the sequence meets a key that exists, at once or when the sequence gets there.');
        expect(stdout).toContain(`Set the sequence behind the rows in a part behind the one that creates it, such as "select setval('book_seq', max(id)::bigint) from book having max(id) >= 1".`);
    });

    test('passes where a part sets it behind the rows, as mig make writes it', async () => {
        const folder = await project(BOOK, [...CREATE, ...BEHIND], BOOK + SEQUENCE);

        const { code, stdout, stderr } = await mig(['test'], { cwd: folder });

        expect(stderr).toBe('');
        expect(stdout).not.toContain('would give');
        expect(code).toBe(0);
    });

    test('is not asked of a sequence that the database had before the upgrade, whatever keys the rows have', async () => {
        const folder = await project(BOOK + SEQUENCE, ['  - add:', '      do: alter table book add column pages integer', 'testdata:', '  - table: book', '    fill: all'], BOOK.replace('title varchar(100)', 'title varchar(100), pages integer') + SEQUENCE);

        expect(await mig(['test'], { cwd: folder })).toMatchObject({ stderr: '', code: 0 });
    });

    // Found by the tester on 1 January 2027: one sequence for two tables became one for each, mig make renamed the old one, and the
    // proof took the renamed sequence for a new one, though it keeps the number that it has reached.
    test('is not asked of a sequence that the upgrade renames: it was there before under another name, and keeps its position', async () => {
        const shared = 'create sequence shop_seq increment by 50;\n';
        const folder = await project(BOOK + shared, ['  - rename-sequence:', '      native:', '        postgresql: alter sequence shop_seq rename to book_seq',
            'testdata:', '  - table: book', '    fill: all'], BOOK + SEQUENCE);

        const { code, stdout, stderr } = await mig(['test'], { cwd: folder });

        expect(stderr).toBe('');
        expect(stdout).not.toContain('would give');
        expect(code).toBe(0);
    });

    test('is not asked of a sequence that feeds a table which the same upgrade creates: no row was there before', async () => {
        const shelf = 'create table shelf (id bigint primary key);\ncreate sequence shelf_seq;\n';
        const folder = await project(BOOK, ['  - create-shelf:', '      do: create table shelf (id bigint primary key)', '  - create-sequence:', '      native:', '        postgresql: create sequence shelf_seq',
            'testdata:', '  - table: shelf', '    fill: all'], BOOK + shelf);

        expect(await mig(['test'], { cwd: folder })).toMatchObject({ code: 0 });
    });
});
