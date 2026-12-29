import { describe, expect, test } from 'vitest';
import { placeInText } from '../src/place-in-text.js';

const FILE = [
    'parts:',
    '  - fill:',
    '      native:',
    '        postgresql: |',
    '          update orders',
    "             set note = 'no (1 +'",
    '           where id = 1',
    '  - other:',
    '      do: update orders set note = 1 wher id = 2',
];

// The owner, 29 December 2026: what PostgreSQL says about a statement is shown at the place that PostgreSQL names.
describe('The place of a character of a statement in the text of a file', () => {
    test('a statement on one line stands at the end of its line: the place is the word that starts at the character', () => {
        const statement = 'update orders set note = 1 wher id = 2';

        expect(placeInText(FILE, 7, 8, statement, statement.indexOf('wher'))).toEqual({ line: 8, character: 37, length: 4 });
    });

    test('the lines of a literal block have their indentation in the file, and not in the statement', () => {
        const statement = "update orders\n   set note = 'no (1 +'\n where id = 1";

        expect(placeInText(FILE, 1, 6, statement, statement.indexOf('note'))).toEqual({ line: 5, character: 17, length: 4 });
        expect(placeInText(FILE, 1, 6, statement, statement.indexOf('where'))).toEqual({ line: 6, character: 11, length: 5 });
        expect(placeInText(FILE, 1, 6, statement, 0)).toEqual({ line: 4, character: 10, length: 6 });
    });

    test('a text in quotes is one place, and anything else that is no word is one character', () => {
        const statement = "update orders\n   set note = 'no (1 +'\n where id = 1";

        expect(placeInText(FILE, 1, 6, statement, statement.indexOf("'no"))).toEqual({ line: 5, character: 24, length: 9 });
        expect(placeInText(FILE, 1, 6, statement, statement.indexOf('='))).toEqual({ line: 5, character: 22, length: 1 });
    });

    test('the statement is looked for between the two lines alone', () => {
        const statement = 'update orders set note = 1 wher id = 2';

        expect(placeInText(FILE, 1, 6, statement, 0)).toBeUndefined();
        expect(placeInText(FILE, 7, 20, statement, 0)).toEqual({ line: 8, character: 10, length: 6 });
        // A last line behind the end of the file: the search ends with the file.
        expect(placeInText(FILE, 7, 20, 'select 2', 0)).toBeUndefined();
        // Two parts with the same statement: the place is in the part that was asked for.
        expect(placeInText(['do: select 1', 'do: select 1'], 1, 1, 'select 1', 0)).toEqual({ line: 1, character: 4, length: 6 });
    });

    test('white space at the end of a line counts on neither side', () => {
        expect(placeInText(['  select 1', '  from orders  '], 0, 1, 'select 1  \nfrom orders', 9 + 2)).toEqual({ line: 1, character: 2, length: 4 });
    });

    test('a statement that the file does not hold as it is has no place there', () => {
        expect(placeInText(FILE, 0, 8, 'update "orders" set note = 1 wher id = 2', 0)).toBeUndefined();
        // Something stands before a later line of the statement: these are not its lines.
        expect(placeInText(['do: select 1', 'x from orders'], 0, 1, 'select 1\nfrom orders', 0)).toBeUndefined();
        expect(placeInText(FILE, 0, 8, '', 0)).toBeUndefined();
    });

    test('a file with the line ends of Windows has the same places', () => {
        const statement = 'update orders set note = 1 wher id = 2';

        expect(placeInText(FILE.map(line => `${line}\r`), 7, 8, statement, statement.indexOf('wher'))).toEqual({ line: 8, character: 37, length: 4 });
    });
});
