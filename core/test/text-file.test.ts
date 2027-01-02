import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { temporaryFolder } from '../../tools/testing/temporary-folder.js';
import { FileNotRead, NotUtf8, notRead, readText, textOf } from '../src/text-file.js';

const bytes = (...parts: Array<string | number[]>) => Buffer.concat(parts.map(part => (typeof part === 'string' ? Buffer.from(part, 'utf8') : Buffer.from(part))));

// Found by the tester on 1 January 2027: a file in Latin-1 was read with a sign for "not readable" in place of each letter
// that is no UTF-8, and that sign went into the rows of a customer, the same for every letter.
describe('The text of a file', () => {
    test('is its content where that is UTF-8: letters of every length, the sign for "not readable" itself, and a file that is empty', () => {
        for (const text of ['Müller in Köln', 'Ελλάδα, 日本, 😀', 'a \uFFFD that somebody wrote', '', 'plain\r\nlines\n']) {
            expect(textOf(bytes(text), 'schema/10.sql')).toBe(text);
        }
    });

    // Found by the tester on 1 January 2027: a schema file from Windows PowerShell began with the mark, and PostgreSQL named a syntax error at a word that looked right.
    test('is without the byte order mark that some editors put at the start of a file, and with one that stands elsewhere', () => {
        expect(textOf(bytes([0xef, 0xbb, 0xbf], 'create table a (id bigint);'), 'schema/10.sql')).toBe('create table a (id bigint);');
        expect(textOf(bytes('a', [0xef, 0xbb, 0xbf], 'b'), 'schema/10.sql')).toBe('a\uFEFFb');
    });

    test('is refused where a byte is no part of a letter of UTF-8, with the file, the line and what to do', () => {
        // "Müller" as Latin-1 writes it: the ü is the one byte fc.
        const latin = bytes("insert into author (name) values ('Ada');\ninsert into author (name) values ('M", [0xfc], "ller');\n");

        expect(() => textOf(latin, 'schema/130-authors.sql')).toThrow(NotUtf8);
        expect(() => textOf(latin, 'schema/130-authors.sql')).toThrow('schema/130-authors.sql:2:37: the file is not UTF-8: its byte 79 (fc) is no part of a letter. '
            + 'The files of a project are UTF-8, and MIG-Ace stops here: read all the same, each such letter would become the sign for "not readable", in the script and in the rows of a database. '
            + 'Save the file as UTF-8.');
    });

    test.each([
        ['a letter that is cut off at the end of the file', bytes('K', [0xc3])],
        ['a byte that can only follow another, alone', bytes('K', [0xb6], 'ln')],
        ['a letter of three bytes with a wrong second byte', bytes([0xe2, 0x28, 0xa1])],
        ['two bytes for a letter that needs one', bytes([0xc0, 0xaf])],
        ['a half of a pair, as UTF-16 has them', bytes([0xed, 0xa0, 0x80])],
    ])('is refused for %s', (_, content) => {
        expect(() => textOf(content, 'a.sql')).toThrow(NotUtf8);
    });

    test('names the column in letters, not in bytes: a letter of two bytes before it counts once', () => {
        expect(() => textOf(bytes('-- Köln, M', [0xfc], 'nchen'), 'a.sql')).toThrow('a.sql:1:11: the file is not UTF-8: its byte 12 (fc)');
    });

    test('is read from a file, and a file that is not UTF-8 is named as the caller names it', () => {
        const folder = temporaryFolder('migace-text-');
        fs.writeFileSync(path.join(folder, 'good.sql'), 'select 1; -- Köln\n');
        fs.writeFileSync(path.join(folder, 'bad.sql'), bytes('-- K', [0xf6], 'ln\n'));

        expect(readText(path.join(folder, 'good.sql'))).toBe('select 1; -- Köln\n');
        expect(() => readText(path.join(folder, 'bad.sql'), 'schema/bad.sql')).toThrow('schema/bad.sql:1:5: the file is not UTF-8: its byte 5 (f6) is no part of a letter.');
    });
});

// Found by the tester on 2 January 2027: a folder of schema/ whose name ends in .sql, a link to nothing and a file that the user
// may not read were each "an error of MIG-Ace itself", with a stack trace, and the first without the name of the folder.
describe('A file that cannot be read', () => {
    test('is refused with its name as the caller names it and the reason in words: a folder, and a file that is not there', () => {
        const folder = temporaryFolder('migace-text-');
        fs.mkdirSync(path.join(folder, '20-views.sql'));

        expect(() => readText(path.join(folder, '20-views.sql'), 'schema/20-views.sql')).toThrow('schema/20-views.sql: the file cannot be read: it is a folder.');
        expect(() => readText(path.join(folder, 'none.sql'), 'schema/none.sql')).toThrow('schema/none.sql: the file cannot be read: it is not there. A link whose target is gone reads like this.');
        expect(() => readText(path.join(folder, 'none.sql'))).toThrow(FileNotRead);
    });

    test('says that the user may not read it, keeps the code of the system for a caller that asks for it, and gives another error its own words', () => {
        const refused = notRead(Object.assign(new Error('EACCES: permission denied, open'), { code: 'EACCES' }), 'schema/10.sql');

        expect(refused.message).toBe('schema/10.sql: the file cannot be read: this user has no right to read it.');
        expect(refused).toMatchObject({ name: 'FileNotRead', code: 'EACCES' });
        expect(notRead(Object.assign(new Error('EIO: i/o error, read'), { code: 'EIO' }), 'schema/10.sql').message).toBe('schema/10.sql: the file cannot be read: EIO: i/o error, read');
    });
});
