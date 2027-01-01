import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { columnsOfCheck, valueForChecks, valuesRefusedLater } from '../../generators/postgresql/check-values.js';

beforeAll(() => loadModule());

const TEXT = { type: 'character varying', typeDetails: '10' };
const NUMBER = { type: 'integer' };

// M6.4-AC-07: the checks as PostgreSQL stores them.
describe('A value that the checks of a column allow', () => {
    test.each([
        ["((format)::text = ANY ((ARRAY['PAPER'::character varying, 'EBOOK'::character varying])::text[]))", 'format', TEXT, "'PAPER'"],
        ["(format = ANY (ARRAY['It''s'::text, 'b'::text]))", 'format', { type: 'text' }, "'It''s'"],
        ['(n = ANY (ARRAY[7, 9]))', 'n', NUMBER, '7'],
        ["((code)::text = 'X'::text)", 'code', TEXT, "'X'"],
        ['(n = 5)', 'n', NUMBER, '5'],
        ["(n = '-5'::integer)", 'n', NUMBER, '-5'],
    ])('is the first value of a list and the value of an equation: %s', (check, name, column, value) => {
        expect(valueForChecks([check], name, column)).toBe(value);
    });

    test.each([
        ['(n > 0)', '1'],
        ['(n >= 10)', '10'],
        ['(n < 0)', '-1'],
        ['(n <= 100)', '100'],
        ['((n >= 2) AND (n <= 5))', '2'],
        ['((n > 2) AND (n < 5))', '3'],
        ["(n > '-5'::integer)", '-4'],
        ['(n >= 0.5)', '0.5'],
        ['(n > (0)::numeric)', '1'],
        ['(10 > n)', '9'],
        ['(10 <= n)', '10'],
    ])('lies at a bound of a comparison or inside a range: %s gives %s', (check, value) => {
        expect(valueForChecks([check], 'n', { type: 'numeric' })).toBe(value);
    });

    test('is a text of the smallest length that the check asks for, as long as the column takes it', () => {
        expect(valueForChecks(['(length((code)::text) >= 3)'], 'code', TEXT)).toBe("'xxx'");
        expect(valueForChecks(['(char_length((code)::text) > 3)'], 'code', TEXT)).toBe("'xxxx'");
        expect(valueForChecks(['(length(code) = 2)'], 'code', { type: 'text' })).toBe("'xx'");
        expect(valueForChecks(['((length((code)::text) >= 2) AND (length((code)::text) <= 4))'], 'code', TEXT)).toBe("'xx'");
        expect(valueForChecks(['(length((code)::text) >= 30)'], 'code', TEXT)).toBeUndefined();
    });

    test('is read from several checks together, and from the parts of one that are joined with and', () => {
        expect(valueForChecks(['(n > 0)', '(n >= 18)', '(n < 100)'], 'n', NUMBER)).toBe('18');
        expect(valueForChecks(['(n >= 18)', '(n > 0)'], 'n', NUMBER)).toBe('18');
        expect(valueForChecks(['(n <= 5)', '(n <= 100)'], 'n', NUMBER)).toBe('5');
        expect(valueForChecks(['(n = ANY (ARRAY[1, 2]))', '(n = ANY (ARRAY[2, 3]))'], 'n', NUMBER)).toBe('2');
        expect(valueForChecks(['((n > 0) AND (n = ANY (ARRAY[\'-1\'::integer, 3])))'], 'n', NUMBER)).toBe('3');
        expect(valueForChecks(["((format)::text = ANY ((ARRAY['a'::character varying, 'long'::character varying])::text[]))", '(length((format)::text) > 2)'], 'format', TEXT)).toBe("'long'");
    });

    test('is nothing when no check is of a form that is read, and when the readable parts leave no value', () => {
        expect(valueForChecks(['(upper((code)::text) = (code)::text)'], 'code', TEXT)).toBeUndefined();
        expect(valueForChecks(['((n > 5) OR (n > 8))'], 'n', NUMBER)).toBeUndefined();
        expect(valueForChecks(['(NOT (n > 5))'], 'n', NUMBER)).toBeUndefined();
        expect(valueForChecks(['(n > ANY (ARRAY[1, 2]))'], 'n', NUMBER)).toBeUndefined();
        expect(valueForChecks(["(d > '2020-01-01'::date)"], 'd', { type: 'date' })).toBeUndefined();
        expect(valueForChecks(['((n > 5) AND (n < 3))'], 'n', NUMBER)).toBeUndefined();
        expect(valueForChecks(['(n = ANY (ARRAY[1, 2]))', '(n > 2)'], 'n', NUMBER)).toBeUndefined();
        expect(valueForChecks([], 'n', NUMBER)).toBeUndefined();
        expect(valueForChecks(['not sql ('], 'n', NUMBER)).toBeUndefined();
    });

    test('takes what it can read and leaves the rest to the trial in the database', () => {
        expect(valueForChecks(['((n > 5) AND ((n % 2) = 0))'], 'n', NUMBER)).toBe('6');
    });

    test('ignores a comparison with another column, and the length of another column', () => {
        expect(valueForChecks(['(n > m)', '(n >= 3)'], 'n', NUMBER)).toBe('3');
        expect(valueForChecks(['(length((title)::text) >= 3)'], 'code', TEXT)).toBeUndefined();
    });
});

// M6.4-AC-13
describe('The columns of a check', () => {
    test('are the columns that it names, each once, in the order in which they stand', () => {
        expect(columnsOfCheck('((stars >= 1) AND (stars <= 5))')).toEqual(['stars']);
        expect(columnsOfCheck('((ship_by IS NULL) OR (ship_by >= (created_at)::date))')).toEqual(['ship_by', 'created_at']);
        expect(columnsOfCheck('(length(("Note")::text) > 0)')).toEqual(['Note']);
        expect(columnsOfCheck('(1 = 1)')).toEqual([]);
        expect(columnsOfCheck('not sql (')).toEqual([]);
    });
});

// M7.39-AC-10: a constant of an enum gets another name. The older version goes on writing the old one until the phase finish.
describe('The values that the checks of an older release allow and a new check refuses', () => {
    const OLDER = "((level)::text = ANY ((ARRAY['BRONZE'::character varying, 'GOLD'::character varying])::text[]))";

    test('are, for two lists of values, each value of the older list that the new one does not have', () => {
        expect(valuesRefusedLater([OLDER], "((level)::text = ANY ((ARRAY['BRONZE'::character varying, 'PREMIUM'::character varying])::text[]))", 'level')).toEqual(["'GOLD'"]);
        expect(valuesRefusedLater(['(stars = ANY (ARRAY[1, 2, 3, 4, 5]))'], '(stars = ANY (ARRAY[1, 2, 3]))', 'stars')).toEqual(['4', '5']);
        expect(valuesRefusedLater([OLDER], "((level)::text = ANY ((ARRAY['it''s'::character varying])::text[]))", 'level')).toEqual(["'BRONZE'", "'GOLD'"]);
    });

    test('are, for a range, the whole number next to each bound that the older checks allow', () => {
        expect(valuesRefusedLater([], '((stars >= 1) AND (stars <= 5))', 'stars')).toEqual(['0', '6']);
        expect(valuesRefusedLater(['(stars >= 1)'], '((stars >= 1) AND (stars <= 5))', 'stars')).toEqual(['6']);
        expect(valuesRefusedLater(['(stars = ANY (ARRAY[1, 2, 6]))'], '(stars <= 5)', 'stars')).toEqual(['6']);
    });

    test('are none where the new check refuses nothing that the older ones allow, and none that can be made where nothing says which values the older version writes', () => {
        expect(valuesRefusedLater([OLDER], "((level)::text = ANY ((ARRAY['BRONZE'::character varying, 'GOLD'::character varying, 'PREMIUM'::character varying])::text[]))", 'level')).toEqual([]);
        // The older release has no list: what it writes is any text, and the proof cannot say which.
        expect(valuesRefusedLater([], "((level)::text = ANY ((ARRAY['BRONZE'::character varying])::text[]))", 'level')).toBeUndefined();
        expect(valuesRefusedLater([], '(length((level)::text) > 2)', 'level')).toBeUndefined();
        expect(valuesRefusedLater([OLDER], 'not an expression (', 'level')).toBeUndefined();
    });
});
