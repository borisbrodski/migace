import { describe, expect, test } from 'vitest';
import type { TestEntry } from '../../src/make/files.js';
import { askedEntries, entriesWithValues, TEST_DATA_SYSTEM, testDataQuestion } from '../../src/make/llm-testdata.js';
import { column, ID, model, table } from './models.js';

const REVIEW = table('review', [
    ID,
    column('book_id', 'bigint', undefined, { nullable: false }),
    column('stars', 'integer', undefined, { nullable: false, comment: 'One to five' }),
    column('review_text', 'text'),
    column('verified', 'boolean', undefined, { nullable: false, default: 'false' }),
    column('written_on', 'date'),
    column('length', 'integer', undefined, { generated: 'length(review_text)' }),
    column('no', 'bigint', undefined, { nullable: false, identity: 'always' }),
], {
    primaryKey: { name: 'review_pkey', columns: ['id'] },
    foreignKeys: [{ name: 'fk_review_book', columns: ['book_id'], target: 'book', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'no action' }],
});
const MODEL = model([REVIEW, table('tag', [ID], { primaryKey: { name: 'tag_pkey', columns: ['id'] } })]);
const ENTRIES: TestEntry[] = [{ table: 'review', fill: 'all' }, { table: 'review', fill: 'required' }, { table: 'tag', fill: 'all' }];
const ASKED = askedEntries(ENTRIES, MODEL);

// M6.3-AC-09
describe('The entries that an LLM is asked about', () => {
    test('have an id each, and the plain columns: all for a full row, the mandatory ones without a default for a minimal row', () => {
        expect(ASKED.map(each => [each.id, each.columns.map(each => each.name)])).toEqual([
            ['e1', ['stars', 'review_text', 'verified', 'written_on']],
            ['e2', ['stars']],
            ['e3', []],
        ]);
    });

    test('have no columns for a table that the model does not have', () => {
        expect(askedEntries([{ table: 'gone', fill: 'all' }], MODEL)[0].columns).toEqual([]);
    });
});

// M6.3-AC-10
describe('The system text for test data', () => {
    test('says what the rows are for, that they look real, that they keep to the schema, and how to answer', () => {
        expect(TEST_DATA_SYSTEM).toContain('A developer reads them in a review, and a proof inserts them into a database.');
        expect(TEST_DATA_SYSTEM).toContain('They look like the rows of a real application');
        expect(TEST_DATA_SYSTEM).toContain('They keep to the checks and the lengths of the schema.');
        expect(TEST_DATA_SYSTEM).toMatch(/You answer with one JSON object and nothing else\.$/);
    });
});

// M6.3-AC-09
describe('The question for the test data of a snippet', () => {
    test('has the context, then every entry that needs a value with its table, its fill and its columns', () => {
        expect(testDataQuestion(ASKED, 'The schema of the database:\n\nTable review')).toBe([
            'The schema of the database:',
            '',
            'Table review',
            '',
            'The test rows of a new snippet of a migration. Give a value for every column that is listed.',
            '',
            'e1: a row of review with a value in every column (fill: all)',
            '- stars: integer, not empty. One to five',
            '- review_text: text, may be empty',
            '- verified: boolean, not empty',
            '- written_on: date, may be empty',
            'e2: a row of review with only its mandatory columns (fill: required)',
            '- stars: integer, not empty. One to five',
            '',
            'Answer with one JSON object and nothing else, with an entry for every row:',
            '{"e1": {"<column>": <value>}, "e2": {"<column>": <value>}}',
            'A text, a date and a time stamp are JSON strings; a number is a JSON number; true and false are JSON booleans. Two rows of a table get different values, above all in a column of a key or of a unique constraint.',
        ].join('\n'));
    });

    test('is nothing when no entry needs a value', () => {
        expect(testDataQuestion(askedEntries([{ table: 'tag', fill: 'all' }], MODEL), 'context')).toBeUndefined();
    });
});

const read = (answer: unknown) => entriesWithValues(typeof answer === 'string' ? answer : JSON.stringify(answer), ASKED);

// M6.3-AC-11, M6.3-AC-12
describe('The answer about the test data', () => {
    test('gives every entry its values as literals of MigQL, in the order of the columns', () => {
        expect(read({ e2: { stars: 1 }, e1: { written_on: '2026-03-09', verified: true, review_text: "Couldn't put it down.", stars: 5 } })).toEqual({
            entries: [
                { table: 'review', fill: 'all', row: [['stars', '5'], ['review_text', "'Couldn''t put it down.'"], ['verified', 'true'], ['written_on', "'2026-03-09'"]] },
                { table: 'review', fill: 'required', row: [['stars', '1']] },
                { table: 'tag', fill: 'all' },
            ],
            leftOut: 0,
        });
    });

    test('is read from the first JSON object, whatever stands around it', () => {
        expect(read('Here you are:\n```json\n{"e2": {"stars": 2}}\n```')).toMatchObject({ entries: [{ fill: 'all' }, { row: [['stars', '2']] }, {}], leftOut: 4 });
    });

    test('leaves out a value of the wrong kind, and counts it', () => {
        const result = read({ e1: { stars: 'five', review_text: 7, verified: 'yes', written_on: null }, e2: { stars: 1.5e300 } });

        expect(result).toEqual({ entries: ENTRIES, leftOut: 5 });
    });

    test('leaves out a text of several lines and an object', () => {
        expect(read({ e1: { stars: 4, review_text: 'one\ntwo', written_on: { year: 2026 } }, e2: { stars: 1 } })).toMatchObject({ entries: [{ row: [['stars', '4']] }, { row: [['stars', '1']] }, {}], leftOut: 3 });
    });

    test('ignores a key that is no column of the entry and an entry that was not asked for, and counts them', () => {
        expect(read({ e1: { stars: 5, review_text: 'Fine', verified: false, written_on: '2026-01-02', id: 7, book_id: 3 }, e2: { stars: 1, review_text: 'x' }, e3: { id: 1 }, e9: { a: 1, b: 2 } }))
            .toMatchObject({ entries: [{ row: [['stars', '5'], ['review_text', "'Fine'"], ['verified', 'false'], ['written_on', "'2026-01-02'"]] }, { row: [['stars', '1']] }, { table: 'tag' }], leftOut: 6 });
    });

    test('counts every value of a missing entry and of an entry that is no object', () => {
        expect(read({ e1: 'none' })).toEqual({ entries: ENTRIES, leftOut: 5 });
        expect(read({ e1: ['Fine', 5], e2: null })).toEqual({ entries: ENTRIES, leftOut: 5 });
    });

    test('is wrong without a JSON object', () => {
        expect(read('I cannot help.')).toEqual({ wrong: 'the answer has no JSON object' });
        expect(read('[1]')).toEqual({ wrong: 'the answer has no JSON object' });
    });

    test('writes a negative number and a fraction as they are', () => {
        const asked = askedEntries([{ table: 'price', fill: 'all' }], model([table('price', [column('amount', 'numeric', '12,2'), column('delta', 'double precision')])]));

        expect(entriesWithValues('{"e1": {"amount": 12.5, "delta": -3}}', asked)).toEqual({ entries: [{ table: 'price', fill: 'all', row: [['amount', '12.5'], ['delta', '-3']] }], leftOut: 0 });
    });
});
