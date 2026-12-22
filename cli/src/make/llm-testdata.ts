import type { Column, SchemaModel } from '@openbrod/migace-core';
import { firstJson } from '../llm.js';
import { columnLine } from '../llm-context.js';
import { plainColumns } from '../llm-rows.js';
import type { TestEntry } from './files.js';

/**
 * M6.3: an LLM gives the values of the test data entries of a generated snippet. MIG-Ace keeps the entries: their
 * tables, their `fill` and their order. The LLM sees the schema only, and gives the plain columns; keys, foreign keys
 * and computed columns stay with the proof.
 */

export const TEST_DATA_SYSTEM = 'You write test rows for a database migration. A developer reads them in a review, and a proof inserts them into a database. ' +
    'They look like the rows of a real application: real names, real titles, plausible numbers and dates. They keep to the checks and the lengths of the schema. ' +
    'You answer with one JSON object and nothing else.';

/** An entry as the question names it, with the columns that the LLM gives a value for. */
export interface AskedEntry {
    id: string;
    entry: TestEntry;
    columns: Column[];
}

/** The entries with their ids, e1, e2, …, and their plain columns: all of a full row, the mandatory ones without a default of a minimal row. */
export function askedEntries(entries: TestEntry[], model: SchemaModel): AskedEntry[] {
    return entries.map((entry, index) => {
        const table = model.tables.find(each => each.name === entry.table);
        const computed = new Set((table?.columns ?? []).filter(column => column.generated !== undefined || column.identity !== undefined).map(column => `${entry.table}.${column.name}`));
        const plain = table ? plainColumns(table, computed) : [];
        return { id: `e${index + 1}`, entry, columns: entry.fill === 'all' ? plain : plain.filter(column => !column.nullable && column.default === undefined) };
    });
}

/** The question for the entries of one snippet, after the context; nothing when no entry needs a value. */
export function testDataQuestion(asked: AskedEntry[], context: string): string | undefined {
    const needed = asked.filter(each => each.columns.length > 0);
    if (needed.length === 0) {
        return undefined;
    }
    return [
        context,
        '',
        'The test rows of a new snippet of a migration. Give a value for every column that is listed.',
        '',
        ...needed.flatMap(({ id, entry, columns }) => [
            `${id}: a row of ${entry.table} with ${entry.fill === 'all' ? 'a value in every column (fill: all)' : 'only its mandatory columns (fill: required)'}`,
            ...columns.map(column => columnLine(column)),
        ]),
        '',
        'Answer with one JSON object and nothing else, with an entry for every row:',
        `{${needed.map(({ id }) => `"${id}": {"<column>": <value>}`).join(', ')}}`,
        'A text, a date and a time stamp are JSON strings; a number is a JSON number; true and false are JSON booleans. Two rows of a table get different values, above all in a column of a key or of a unique constraint.',
    ].join('\n');
}

const NUMBERS = new Set(['smallint', 'integer', 'bigint', 'numeric', 'real', 'double precision']);

/** A value of an answer as a literal of MigQL, or nothing when it is of the wrong kind for the column. */
function literal(value: unknown, column: Column): string | undefined {
    if (NUMBERS.has(column.type)) {
        return typeof value === 'number' && /^-?\d+(\.\d+)?$/.test(String(value)) ? String(value) : undefined;
    }
    if (column.type === 'boolean') {
        return typeof value === 'boolean' ? String(value) : undefined;
    }
    return typeof value === 'string' && !/[\r\n]/.test(value) ? `'${value.replace(/'/g, "''")}'` : undefined;
}

/**
 * The entries with the values of an answer. A value of the wrong kind, a key that is no column of its entry, and a
 * missing entry are left out and counted; such an entry keeps what it has.
 */
export function entriesWithValues(answer: string, asked: AskedEntry[]): { entries: TestEntry[], leftOut: number } | { wrong: string } {
    const object = firstJson(answer, 'object');
    if (!object) {
        return { wrong: 'the answer has no JSON object' };
    }
    const ids = new Set(asked.map(each => each.id));
    const keysOf = (value: unknown) => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {});
    let leftOut = Object.entries(object).filter(([id]) => !ids.has(id)).reduce((sum, [, value]) => sum + Object.keys(keysOf(value)).length, 0);
    const entries = asked.map(({ id, entry, columns }) => {
        const given = keysOf(object[id]);
        const row = columns.flatMap((column): Array<[string, string]> => {
            const value = column.name in given ? literal(given[column.name], column) : undefined;
            return value === undefined ? [] : [[column.name, value]];
        });
        leftOut += columns.length - row.length + Object.keys(given).filter(key => !columns.some(column => column.name === key)).length;
        return row.length > 0 ? { ...entry, row } : entry;
    });
    return { entries, leftOut };
}
