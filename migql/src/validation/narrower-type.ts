import type { TypeSpec } from '../actions/parameters.js';

/** The kinds of type whose values have a size that can shrink: a whole number, a text, a number with digits. */
type Shape = { kind: 'integer', bytes: number } | { kind: 'text', length?: number } | { kind: 'number', precision?: number, scale: number };

const BYTES: Record<string, number> = { smallint: 2, int2: 2, integer: 4, int: 4, int4: 4, bigint: 8, int8: 8 };
const TEXTS = new Set(['character varying', 'varchar', 'character', 'char', 'text']);
const NUMBERS = new Set(['numeric', 'decimal']);

function shapeOf(name: string, parameters: number[]): Shape | undefined {
    const known = name.toLowerCase();
    if (known in BYTES) {
        return { kind: 'integer', bytes: BYTES[known] };
    }
    if (TEXTS.has(known)) {
        return { kind: 'text', ...(parameters.length > 0 ? { length: parameters[0] } : {}) };
    }
    return NUMBERS.has(known) ? { kind: 'number', ...(parameters.length > 0 ? { precision: parameters[0] } : {}), scale: parameters[1] ?? 0 } : undefined;
}

/**
 * Whether a column that has one type gets a narrower one: a value that fits the type of today may not fit the new
 * one. `has` is the type as PostgreSQL writes it, such as `character varying(200)`; `gets` is the type as the snippet
 * writes it. Judged are a whole number with fewer bytes, a text with a smaller length, and a number with fewer digits
 * before or behind the point. Everything else is not judged here: the proof of `mig test` decides.
 */
export function narrower(has: string, gets: TypeSpec): boolean {
    const written = /^([^(]+?)\s*(?:\((\d+)(?:\s*,\s*(\d+))?\))?$/.exec(has.trim());
    const before = written && shapeOf(written[1], [written[2], written[3]].filter(each => each !== undefined).map(Number));
    const after = gets.quoted ? undefined : shapeOf(gets.name, gets.parameters);
    if (!before || !after) {
        return false;
    }
    if (before.kind === 'integer' && after.kind === 'integer') {
        return after.bytes < before.bytes;
    }
    if (before.kind === 'text' && after.kind === 'text') {
        return after.length !== undefined && (before.length === undefined || after.length < before.length);
    }
    if (before.kind === 'number' && after.kind === 'number') {
        if (after.precision === undefined) {
            return false;
        }
        return before.precision === undefined || after.scale < before.scale || after.precision - after.scale < before.precision - before.scale;
    }
    return false;
}
