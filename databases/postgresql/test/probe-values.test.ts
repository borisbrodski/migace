import { describe, expect, test } from 'vitest';
import { arrivedIn, probeValue, type ProbedType } from '../src/probe-values.js';

const type = (base: string, category: string, more: Partial<ProbedType> = {}): ProbedType => ({ base, category, ...more });

// M7.35-AC-01: a value that occurs nowhere else, for the column that an upgrade drops.
describe('The value that a proof writes into a column', () => {
    test('is a short word of its own for a text, a number of its own for a number, and a day of its own for a day and a time stamp', () => {
        expect(probeValue(type('varchar', 'S', { length: 20 }), 0)).toEqual({ kind: 'text', sql: "'mgp000z'", token: 'mgp000z' });
        expect(probeValue(type('text', 'S'), 12)).toEqual({ kind: 'text', sql: "'mgp012z'", token: 'mgp012z' });
        expect(probeValue(type('int4', 'N'), 3)).toEqual({ kind: 'number', sql: '7310003', number: 7310003 });
        expect(probeValue(type('int2', 'N'), 3)).toEqual({ kind: 'number', sql: '31003', number: 31003 });
        expect(probeValue(type('numeric', 'N', { precision: 10, scale: 2 }), 1)).toEqual({ kind: 'number', sql: '7310001', number: 7310001 });
        expect(probeValue(type('numeric', 'N', { precision: 7, scale: 2 }), 1)).toEqual({ kind: 'number', sql: '73001', number: 73001 });
        expect(probeValue(type('numeric', 'N', { precision: 5, scale: 2 }), 1)).toEqual({ kind: 'number', sql: '701', number: 701 });
        expect(probeValue(type('numeric', 'N'), 1)).toEqual({ kind: 'number', sql: '7310001', number: 7310001 });
        expect(probeValue(type('date', 'D'), 0)).toEqual({ kind: 'day', sql: "date '2071-01-01'", day: '2071-01-01' });
        expect(probeValue(type('timestamp', 'D'), 31)).toEqual({ kind: 'day', sql: "timestamp '2071-02-01 12:00:00'", day: '2071-02-01' });
        expect(probeValue(type('timestamptz', 'D'), 1)).toEqual({ kind: 'day', sql: "timestamp '2071-01-02 12:00:00'", day: '2071-01-02' });
        expect(probeValue(type('uuid', 'U'), 2)).toEqual({ kind: 'text', sql: "'73100002-0000-4000-8000-000000000000'::uuid", token: '73100002-0000-4000-8000-000000000000' });
    });

    test('is none for a type that has no room for a value of its own', () => {
        expect(probeValue(type('bool', 'B'), 0)).toBeUndefined();
        expect(probeValue(type('varchar', 'S', { length: 6 }), 0)).toBeUndefined();
        expect(probeValue(type('bpchar', 'S', { length: 1 }), 0)).toBeUndefined();
        expect(probeValue(type('numeric', 'N', { precision: 4, scale: 2 }), 0)).toBeUndefined();
        expect(probeValue(type('numeric', 'N', { precision: 5, scale: 2 }), 100)).toBeUndefined();
        expect(probeValue(type('int2', 'N'), 1000)).toBeUndefined();
        expect(probeValue(type('cover', 'E'), 0)).toBeUndefined();
        expect(probeValue(type('jsonb', 'U'), 0)).toBeUndefined();
        expect(probeValue(type('time', 'D'), 0)).toBeUndefined();
        expect(probeValue(type('oid', 'N'), 0)).toBeUndefined();
        expect(probeValue(type('_int4', 'A'), 0)).toBeUndefined();
    });
});

describe('A value of a proof has arrived in a column', () => {
    const text = probeValue(type('text', 'S'), 1)!;
    const number = probeValue(type('int4', 'N'), 1)!;
    const day = probeValue(type('date', 'D'), 1)!;

    test('as a text: where the text of the column holds it, also inside a longer text', () => {
        expect(arrivedIn(text, 'mgp001z')).toBe(true);
        expect(arrivedIn(text, 'Ms mgp001z, Vienna')).toBe(true);
        expect(arrivedIn(text, 'mgp002z')).toBe(false);
        expect(arrivedIn(text, 'MGP001Z')).toBe(false);
    });

    test('as a number: where the column holds the same number, in a wider type, with decimal places or as a text of digits, and not inside another number or a text', () => {
        expect(arrivedIn(number, '7310001')).toBe(true);
        expect(arrivedIn(number, '7310001.00')).toBe(true);
        expect(arrivedIn(number, '17310001')).toBe(false);
        expect(arrivedIn(number, '7310001.5')).toBe(false);
        expect(arrivedIn(number, 'order 7310001')).toBe(false);
        expect(arrivedIn(number, '')).toBe(false);
    });

    test('as a day: where the column holds the day, alone or as the day of a time stamp', () => {
        expect(arrivedIn(day, '2071-01-02')).toBe(true);
        expect(arrivedIn(day, '2071-01-02T00:00:00')).toBe(true);
        expect(arrivedIn(day, '2071-01-02 12:00:00+00')).toBe(true);
        expect(arrivedIn(day, '2071-01-03')).toBe(false);
        expect(arrivedIn(day, 'on 2071-01-02')).toBe(false);
    });
});
