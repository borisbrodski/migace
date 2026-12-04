import { describe, expect, test } from 'vitest';
import { boundsOf } from '../../src/expect-rows.js';
import { isExpectRowsEntry } from '../../src/generated/ast.js';
import { partsOf } from '../../src/model/snippet.js';
import { createMigql, lines } from '../support.js';

const NAME = 'migration: 20260302-0900-a';
const { parse } = createMigql();

/** The part with the lines of `expect-rows`, and a delete. */
const part = (...entry: string[]) => lines(NAME, 'parts:', '  - p:', '      do: delete from order_item where quantity = 0', ...entry.map(line => `      ${line}`));

async function errorsOf(...entry: string[]): Promise<string[]> {
    const document = await parse(part(...entry), { validation: true });
    return [...document.parseResult.lexerErrors.map(problem => problem.message), ...document.parseResult.parserErrors.map(problem => problem.message),
        ...(document.diagnostics ?? []).filter(diagnostic => diagnostic.severity === 1).map(diagnostic => String(diagnostic.message))];
}

async function bounds(...entry: string[]) {
    const document = await parse(part(...entry), { validation: true });
    expect(document).toHaveNoErrors();
    return boundsOf(partsOf(document.parseResult.value)[0].entries.find(isExpectRowsEntry)!);
}

// M4.8-AC-23
describe('expect-rows', () => {
    test('is a map with named bounds, in the flow form', async () => {
        expect(await bounds('expect-rows: { at-least: 0, at-most: 1000 }')).toEqual({ min: 0, max: 1000, text: 'at-least 0, at-most 1000' });
    });

    test('is a map with named bounds, in the block form', async () => {
        expect(await bounds('expect-rows:', '  more-than: 2', '  less-than: 10')).toEqual({ min: 3, max: 9, text: 'more-than 2, less-than 10' });
    });

    test.each([
        ['{ exactly: 5 }', { min: 5, max: 5, text: 'exactly 5' }],
        ['{ at-least: 1 }', { min: 1, text: 'at-least 1' }],
        ['{ at-most: 0 }', { min: 0, max: 0, text: 'at-most 0' }],
        ['{ less-than: 1 }', { min: 0, max: 0, text: 'less-than 1' }],
        ['{ more-than: 0 }', { min: 1, text: 'more-than 0' }],
    ])('%s gives the range of the script', async (map, range) => {
        expect(await bounds(`expect-rows: ${map}`)).toEqual(range);
    });
});

// M4.8-AC-24
describe('A wrong map of expect-rows', () => {
    test.each([
        ['{ }', '"expect-rows" names no bound. Write one or two of exactly, at-least, at-most, more-than and less-than: { at-least: 0, at-most: 1000 }.'],
        ['{ exactly: 5, at-most: 10 }', '"exactly" stands alone. Write either { exactly: 5 } or the other bounds.'],
        ['{ at-least: 1, more-than: 0 }', '"at-least" and "more-than" are both lower bounds. Write one of them.'],
        ['{ at-most: 9, less-than: 10 }', '"at-most" and "less-than" are both upper bounds. Write one of them.'],
        ['{ at-least: 10, less-than: 10 }', 'No number of rows is at-least 10 and less-than 10.'],
        ['{ more-than: 5, at-most: 5 }', 'No number of rows is more-than 5 and at-most 5.'],
        ['{ less-than: 0 }', 'No number of rows is less-than 0.'],
        ['{ at-least: 1, at-least: 2 }', '"at-least" is given twice.'],
        ['{ at-lest: 1 }', 'Unknown bound "at-lest". The bounds are exactly, at-least, at-most, more-than and less-than.'],
        ['{ at-most: -1 }', '"at-most" takes a whole number of 0 or more.'],
        ['{ at-most: 1.5 }', '"at-most" takes a whole number of 0 or more.'],
        ["{ at-most: 'ten' }", '"at-most" takes a whole number of 0 or more.'],
    ])('%s is an error that names the problem', async (map, message) => {
        expect(await errorsOf(`expect-rows: ${map}`)).toEqual([message]);
    });
});

// M4.8-AC-25
describe('The forms of expect-rows before M4.8', () => {
    test.each([
        ['5', '"expect-rows" takes a map of bounds now. Write { exactly: 5 }.'],
        ['0..50', '"expect-rows" takes a map of bounds now. Write { at-least: 0, at-most: 50 }.'],
    ])('expect-rows: %s is an error that shows the same limit in the new form', async (old, message) => {
        expect(await errorsOf(`expect-rows: ${old}`)).toEqual([message]);
    });
});

// M4.8-AC-27
describe('expect-rows and batch on one part', () => {
    test('is an error at expect-rows', async () => {
        const document = await parse(part('batch: 100 by id', 'expect-rows: { at-most: 50 }'), { validation: true });

        expect((document.diagnostics ?? []).filter(diagnostic => diagnostic.severity === 1).map(diagnostic => [diagnostic.range.start.line, diagnostic.message])).toEqual([
            [5, '"expect-rows" and "batch" cannot stand on one part: a batch saves every portion, so a limit on the rows cannot undo them.'],
        ]);
    });
});
