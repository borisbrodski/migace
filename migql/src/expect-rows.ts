import type { ColumnValue, ExpectRowsEntry } from './generated/ast.js';

/**
 * The bounds of `expect-rows`, with what each says. `exactly` stands alone; otherwise one lower and one upper bound.
 * The same descriptions are kept for people in `MIG-Ace-vault/architecture/snippets.md`.
 */
export const BOUNDS: Record<string, string> = {
    'exactly': 'The statement changes exactly this number of rows. It stands alone.',
    'at-least': 'The statement changes this number of rows or more.',
    'at-most': 'The statement changes this number of rows or fewer.',
    'more-than': 'The statement changes more rows than this number.',
    'less-than': 'The statement changes fewer rows than this number.',
};

const LOWER = ['at-least', 'more-than'];
const UPPER = ['at-most', 'less-than'];

/** The range of the script, both ends included, and the bounds as written for the message of a failed part. No `max` means no upper end. */
export interface RowRange {
    min: number;
    max?: number;
    text: string;
}

/** The bounds of the entry as key and value, in the order written: in the flow form or below the key. */
export function boundEntries(entry: ExpectRowsEntry): ColumnValue[] {
    return entry.map ? entry.map.values : entry.values;
}

/** The range of a valid entry. */
export function boundsOf(entry: ExpectRowsEntry): RowRange {
    const given = new Map(boundEntries(entry).map(bound => [bound.column, numberOf(bound)!]));
    const text = boundEntries(entry).map(bound => `${bound.column} ${numberOf(bound)}`).join(', ');
    if (given.has('exactly')) {
        return { min: given.get('exactly')!, max: given.get('exactly')!, text };
    }
    const min = given.has('at-least') ? given.get('at-least')! : given.has('more-than') ? given.get('more-than')! + 1 : 0;
    const max = given.has('at-most') ? given.get('at-most') : given.has('less-than') ? given.get('less-than')! - 1 : undefined;
    return { min, ...(max === undefined ? {} : { max }), text };
}

/** What is wrong with the bounds, one message each. */
export function boundProblems(entry: ExpectRowsEntry): Array<{ bound?: ColumnValue, message: string }> {
    if (entry.map === undefined && entry.values.length === 0) {
        const written = entry.max === undefined ? `{ exactly: ${entry.min} }` : `{ at-least: ${entry.min}, at-most: ${entry.max} }`;
        return [{ message: `"expect-rows" takes a map of bounds now. Write ${written}.` }];
    }
    const bounds = boundEntries(entry);
    if (bounds.length === 0) {
        return [{ message: '"expect-rows" names no bound. Write one or two of exactly, at-least, at-most, more-than and less-than: { at-least: 0, at-most: 1000 }.' }];
    }
    const problems: Array<{ bound?: ColumnValue, message: string }> = [];
    const seen = new Set<string>();
    for (const bound of bounds) {
        if (!(bound.column in BOUNDS)) {
            problems.push({ bound, message: `Unknown bound "${bound.column}". The bounds are exactly, at-least, at-most, more-than and less-than.` });
        } else if (seen.has(bound.column)) {
            problems.push({ bound, message: `"${bound.column}" is given twice.` });
        } else if (numberOf(bound) === undefined) {
            problems.push({ bound, message: `"${bound.column}" takes a whole number of 0 or more.` });
        }
        seen.add(bound.column);
    }
    if (problems.length > 0) {
        return problems;
    }
    const names = bounds.map(bound => bound.column);
    if (names.includes('exactly') && names.length > 1) {
        return [{ message: `"exactly" stands alone. Write either { exactly: ${numberOf(bounds.find(bound => bound.column === 'exactly')!)} } or the other bounds.` }];
    }
    for (const [kind, pair] of [['lower', LOWER], ['upper', UPPER]] as const) {
        if (pair.every(name => names.includes(name))) {
            return [{ message: `"${pair[0]}" and "${pair[1]}" are both ${kind} bounds. Write one of them.` }];
        }
    }
    const range = boundsOf(entry);
    if (range.max !== undefined && range.max < range.min) {
        return [{ message: `No number of rows is ${bounds.map(bound => `${bound.column} ${numberOf(bound)}`).join(' and ')}.` }];
    }
    return [];
}

/** The value of a bound, if it is a whole number of 0 or more. */
function numberOf(bound: ColumnValue): number | undefined {
    const value = bound.value;
    const written = value.$cstNode!.text;
    return value.$type === 'NumberLiteral' && /^\d+$/.test(written) ? Number(written) : undefined;
}
