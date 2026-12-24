import { describe, expect, test } from 'vitest';
import { narrower } from '../src/validation/narrower-type.js';

const to = (name: string, ...parameters: number[]) => ({ name, parameters, quoted: false });

// M7.16-AC-06
describe('Whether a type is narrower than the type that a column has', () => {
    test('a whole number with fewer bytes is', () => {
        expect(narrower('bigint', to('integer'))).toBe(true);
        expect(narrower('integer', to('smallint'))).toBe(true);
        expect(narrower('bigint', to('int'))).toBe(true);
        expect(narrower('integer', to('bigint'))).toBe(false);
        expect(narrower('integer', to('integer'))).toBe(false);
        expect(narrower('smallint', to('int8'))).toBe(false);
    });

    test('a text with a smaller length is, and a text with a length where it had none', () => {
        expect(narrower('character varying(200)', to('varchar', 100))).toBe(true);
        expect(narrower('character varying(200)', to('character varying', 199))).toBe(true);
        expect(narrower('character(10)', to('char', 5))).toBe(true);
        expect(narrower('text', to('varchar', 50))).toBe(true);
        expect(narrower('character varying', to('varchar', 50))).toBe(true);
        expect(narrower('character varying(200)', to('varchar', 200))).toBe(false);
        expect(narrower('character varying(200)', to('varchar', 400))).toBe(false);
        expect(narrower('character varying(200)', to('text'))).toBe(false);
        expect(narrower('character varying(200)', to('varchar'))).toBe(false);
    });

    test('a number with fewer digits before or behind the point is, and one with a limit where it had none', () => {
        expect(narrower('numeric(10,2)', to('numeric', 8, 2))).toBe(true);
        expect(narrower('numeric(10,2)', to('decimal', 10, 4))).toBe(true);
        expect(narrower('numeric(10,2)', to('numeric', 10, 1))).toBe(true);
        expect(narrower('numeric(10,2)', to('numeric', 10))).toBe(true);
        expect(narrower('numeric', to('numeric', 10, 2))).toBe(true);
        expect(narrower('numeric(10,2)', to('numeric', 12, 2))).toBe(false);
        expect(narrower('numeric(10,2)', to('numeric', 12, 4))).toBe(false);
        expect(narrower('numeric(10,2)', to('numeric'))).toBe(false);
        expect(narrower('numeric(10,0)', to('numeric', 10))).toBe(false);
    });

    test('what is not of one of these kinds is not judged: another kind of type, a type that the editor does not know, and a type in quotes', () => {
        expect(narrower('integer', to('varchar', 10))).toBe(false);
        expect(narrower('character varying(200)', to('integer'))).toBe(false);
        expect(narrower('timestamp with time zone', to('date'))).toBe(false);
        expect(narrower('order_state', to('varchar', 5))).toBe(false);
        expect(narrower('bigint', { name: 'integer', parameters: [], quoted: true })).toBe(false);
        expect(narrower('BIGINT', to('INTEGER'))).toBe(true);
    });
});
