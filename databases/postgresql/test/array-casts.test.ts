import { describe, expect, test } from 'vitest';
import { arrayCastsAsReloaded } from '../src/array-casts.js';

// M7.34-AC-03: the check that Hibernate writes for an enum as a text reads differently once a dump was loaded.
describe('A list of values with one cast for the whole list', () => {
    test('is written as PostgreSQL writes it after a dump and a load: each value with the cast', () => {
        expect(arrayCastsAsReloaded("((place)::text = ANY ((ARRAY['HALL'::character varying, 'CELLAR'::character varying])::text[]))"))
            .toBe("((place)::text = ANY (ARRAY[('HALL'::character varying)::text, ('CELLAR'::character varying)::text]))");
    });

    test('keeps a comma, a bracket and a quote inside a value', () => {
        expect(arrayCastsAsReloaded("(note = ANY ((ARRAY['a, b'::character varying, 'it''s ]'::character varying, f(1, 2)])::text[]))"))
            .toBe("(note = ANY (ARRAY[('a, b'::character varying)::text, ('it''s ]'::character varying)::text, (f(1, 2))::text]))");
    });

    test('takes a type of several words, with a length, and in quotes', () => {
        expect(arrayCastsAsReloaded("(ARRAY['a'::text])::character varying(10)[]")).toBe("ARRAY[('a'::text)::character varying(10)]");
        expect(arrayCastsAsReloaded('(ARRAY[a, b])::"Cover"[]')).toBe('ARRAY[(a)::"Cover", (b)::"Cover"]');
    });

    test('handles two lists, and a list inside a value of a list', () => {
        expect(arrayCastsAsReloaded("(ARRAY[f((ARRAY['a'::bpchar])::text[])])::text[]")).toBe("ARRAY[(f(ARRAY[('a'::bpchar)::text]))::text]");
        expect(arrayCastsAsReloaded("((a = ANY ((ARRAY['x'::bpchar])::text[])) AND (b = ANY ((ARRAY['y'::bpchar, 'z'::bpchar])::text[])))"))
            .toBe("((a = ANY (ARRAY[('x'::bpchar)::text])) AND (b = ANY (ARRAY[('y'::bpchar)::text, ('z'::bpchar)::text])))");
    });

    test('leaves alone what has no such cast: a list of numbers, a list as it reads after a load, a text that only looks like one', () => {
        for (const same of [
            '(state = ANY (ARRAY[0, 1, 2]))',
            "((place)::text = ANY (ARRAY[('HALL'::character varying)::text, ('CELLAR'::character varying)::text]))",
            "(note <> '(ARRAY[1])::text[]'::text)",
            '(ARRAY[1, 2])::text',
            '(ARRAY[1, 2',
            '(low < high)',
        ]) {
            expect(arrayCastsAsReloaded(same), same).toBe(same);
        }
    });
});
