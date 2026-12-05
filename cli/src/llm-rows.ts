import type { Column, Table } from '@migace/core';

/**
 * The questions to an LLM for the rows of a baseline, and the reading of its answers. Only the schema goes into a
 * question: names, types, lengths, whether a column may be empty, checks and comments; never a row of a database.
 * The LLM gives the plain columns only; MIG-Ace fills the keys, the foreign keys and the computed columns.
 */

export const SYSTEM = 'You write test rows for a database. They look like the rows of a real application: real names, real titles, plausible numbers and dates. ' +
    'You answer with a JSON array of objects and nothing else.';

/** The columns that are no part of the primary key or of a foreign key, and that the database does not compute. `computed` has `table.column`. */
export function plainColumns(table: Table, computed: ReadonlySet<string>): Column[] {
    const keys = new Set([...(table.primaryKey?.columns ?? []), ...table.foreignKeys.flatMap(key => key.columns)]);
    return table.columns.filter(column => !keys.has(column.name) && !computed.has(`${table.name}.${column.name}`));
}

/** The question for a table: the same project gives the same question on every system. */
export function questionFor(table: Table, computed: ReadonlySet<string>, rows: number): string {
    const plain = plainColumns(table, computed);
    const references = [...new Set(table.foreignKeys.map(key => key.target))];
    return [
        `Table: ${table.name}`,
        `Comment: ${table.comment ?? 'none'}`,
        'Columns:',
        ...plain.map(column => `- ${column.name}: ${column.type}${column.typeDetails ? `(${column.typeDetails})` : ''}, ${column.nullable ? 'may be empty' : 'not empty'}` +
            (column.comment ? `. ${column.comment}` : '')),
        ...(table.checks.length > 0 ? [`Checks: ${table.checks.map(check => check.expression).join('; ')}`] : []),
        `It references: ${references.length > 0 ? references.join(', ') : 'nothing'}`,
        `Write ${rows} rows as a JSON array of objects with exactly these keys: ${plain.map(column => column.name).join(', ')}.`,
    ].join('\n');
}

/** The objects of the first JSON array of an answer, with the plain columns only, and the other keys that the answer gave. */
export function rowsOf(answer: string, plain: Column[]): { rows: Array<Record<string, unknown>>, ignored: string[] } {
    const array = firstArray(answer);
    if (!array) {
        throw new Error('The answer has no JSON array.');
    }
    const names = new Set(plain.map(column => column.name));
    const ignored = new Set<string>();
    const rows = array.filter((element): element is Record<string, unknown> => typeof element === 'object' && element !== null && !Array.isArray(element))
        .map(element => Object.fromEntries(Object.entries(element).filter(([key]) => {
            if (!names.has(key)) {
                ignored.add(key);
            }
            return names.has(key);
        })));
    return { rows, ignored: [...ignored] };
}

/** The first text from a `[` to its `]` that is JSON, whatever stands around it. */
function firstArray(text: string): unknown[] | undefined {
    for (let start = text.indexOf('['); start >= 0; start = text.indexOf('[', start + 1)) {
        for (let end = text.indexOf(']', start); end >= 0; end = text.indexOf(']', end + 1)) {
            try {
                const value = JSON.parse(text.slice(start, end + 1)) as unknown;
                if (Array.isArray(value)) {
                    return value;
                }
            } catch {
                // Not yet the end of the array.
            }
        }
    }
    return undefined;
}
