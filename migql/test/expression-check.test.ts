import { describe, expect, test } from 'vitest';
import { expressionProblem } from '../src/expression-check.js';

// M6.1-AC-21: the value for the rows that exist is a MigQL expression.
describe('The check of an expression', () => {
    test.each([["'BRONZE'"], ['0'], ['current_timestamp'], ["upper('a') || 'b'"], ['-1.5'], ['null'], ["date '2026-01-01'"]])('%s is one', async text => {
        expect(await expressionProblem(text)).toBeUndefined();
    });

    test.each([
        ["'BRONZE", 'Unexpected character'],
        ['1 +', 'Expected'],
        ['1 2', 'complete before'],
        ['?', 'todo'],
        ['1; drop table customer', ''],
        ['1\n      do: delete from customer', 'one line'],
    ])('%s is none, with the message of the parser', async (text, part) => {
        const problem = await expressionProblem(text);

        expect(problem).toBeDefined();
        expect(problem).toContain(part);
    });
});
