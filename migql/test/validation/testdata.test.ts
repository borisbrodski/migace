import { describe, expect, test } from 'vitest';
import { createMigql, error, lines } from '../support.js';

const { parseMarked } = createMigql();
const NAME = 'migration: 20260309-1400-review-table';
const PART = ['parts:', '  - p:', '      do: delete from review'];

async function expectProblems(text: string, ...messages: string[]) {
    expect(await parseMarked(text)).toHaveDocumentIssues(messages.map((message, marker) => error(message, marker)), { ignoreNonErrorDiagnostics: true });
}

// M5.3-AC-01
describe('A testdata entry', () => {
    test('with table and fill is valid', async () => {
        expect(await parseMarked(lines(NAME, ...PART, 'testdata:', '  - table: review', '    fill: all', '    row: { stars: 5 }'))).toHaveNoErrors();
    });

    test('without table is an error that names what is missing', async () => {
        await expectProblems(lines(NAME, ...PART, 'testdata:', '  <<{|-|}>> fill: all', '    row: { stars: 5 }'),
            'A testdata entry needs "table": the table of the row.');
    });

    test('without fill is an error that names what is missing', async () => {
        await expectProblems(lines(NAME, ...PART, 'testdata-before:', '  <<{|-|}>> table: review', '    row: { stars: 5 }'),
            'A testdata entry needs "fill": all, for a value in every column, or required, for the mandatory columns only.');
    });
});

// M5.3-AC-02
describe('A name given with as', () => {
    test('is used once in a snippet, over both lists', async () => {
        await expectProblems(lines(NAME, ...PART,
            'testdata-before:', '  - table: customer', '    as: maria', '    fill: all',
            'testdata:', '  - table: customer', '    as: <<{|maria|}>>', '    fill: required'),
        'The name "maria" is given to a row above already. A name stands for one row of the snippet.');
    });
});

// M5.3-AC-03
describe('A value of a row', () => {
    test('may be a literal, an expression without a column, any, or a column of a row named earlier', async () => {
        expect(await parseMarked(lines(NAME, ...PART,
            'testdata-before:', '  - table: customer', '    as: maria', '    fill: all', '    row:', "      name: 'Maria'", "      created_at: date '2026-01-01' + days(1)",
            'testdata:',
            '  - table: orders', '    as: first_order', '    fill: all', '    row:', '      customer_id: maria.id', '      total_cents: 2 * 495', '      status: null',
            '  - table: order_item', '    fill: all', '    row: { order_id: first_order.id, book_id: any }'))).toHaveNoErrors();
    });

    test('that names a row of the list below, or a row of no list, is an error', async () => {
        await expectProblems(lines(NAME, ...PART,
            'testdata:', '  - table: orders', '    fill: all', '    row: { customer_id: <<{|maria|}>>.id }',
            '  - table: customer', '    as: maria', '    fill: all'),
        '"maria" is no row named above. Give that row a name with "as", in testdata-before or above in this list.');
    });

    test('that names a column is an error', async () => {
        await expectProblems(lines(NAME, ...PART, 'testdata:', '  - table: orders', '    fill: all', '    row:', '      status: upper(<<{|status|}>>)'),
            'A value of a test row names no column: write a literal, an expression without columns, any, or <name>.<column> of a row named above.');
    });
});

// M5.3-AC-04
describe('A column of a row', () => {
    test('is given once', async () => {
        await expectProblems(lines(NAME, ...PART, 'testdata:', '  - table: review', '    fill: all', '    row:', '      stars: 5', '      <<{|stars|}>>: 4'),
            'The column "stars" is given twice in this row.');
    });
});
