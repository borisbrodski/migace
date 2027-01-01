import type { CheckConstraint, SchemaModel, Table } from '@openbrod/migace-core';
import { columnsOfCheck, valueForChecks } from '@openbrod/migace-migql';
import { RowRefused, type RowRequest, type RowWriter } from '@openbrod/migace-postgresql';
import type { TestEntry } from './files.js';
import type { GeneratedSnippet } from './order.js';

/**
 * M6.4: test rows that pass the check constraints of their table. Every row is inserted as the proof inserts it. A
 * row that a check refuses gets a value for the column of the check: one that is read from the check, or one that
 * the author gives. A value of an LLM that is refused for another reason is taken out again.
 */

/** Asks the author for a value of one column of a check that a test row does not pass. Nothing: there is nobody to ask. */
export type CheckQuestion = (row: { table: string, fill: 'all' | 'required' }, check: CheckConstraint, columns: string[], column: string) => Promise<string | undefined>;

/** A row was refused by a check, and neither the check nor the author gave a value. */
export class NoValueForCheck extends Error {
    constructor(readonly row: { table: string, fill: 'all' | 'required' }, readonly check: CheckConstraint, readonly columns: string[]) {
        super(`a test row of ${row.table} (fill: ${row.fill}) does not pass the check ${check.name}, ${check.expression}, and there is no value for ${columns.join(', ')}`);
    }
}

interface Passed {
    /** The values of the row, by column, as literals. */
    values: Map<string, string>;
    /** The values of the LLM that are still in the row. */
    kept: number;
    /** The message of PostgreSQL for the values of the LLM, when they were taken out. */
    dropped?: string;
    /** The message of PostgreSQL when the row is refused for a reason that no value of a check column changes. */
    refused?: string;
}

const literals = (values: Map<string, string>) => Object.fromEntries([...values].map(([column, literal]) => [column, { sql: literal }]));

async function refusal(writer: RowWriter, row: RowRequest): Promise<string | undefined> {
    try {
        await writer.insert(row);
        return undefined;
    } catch (error) {
        if (!(error instanceof RowRefused)) {
            throw error;
        }
        return error.message;
    }
}

/** Sets the references that wait. One that PostgreSQL refuses stays empty: the proof reports it. */
async function completed(writer: RowWriter): Promise<void> {
    try {
        await writer.complete();
    } catch (error) {
        if (!(error instanceof RowRefused)) {
            throw error;
        }
    }
}

/**
 * Inserts the row, with other values for the columns of a check as long as a check refuses it. `given` are the values
 * of an LLM; `fixed` are values that stay, such as an empty foreign key.
 */
export async function passing(row: { table: string, fill: 'all' | 'required', name?: string }, given: Array<[string, string]>, fixed: RowRequest['values'], table: Table | undefined, writer: RowWriter, ask: CheckQuestion): Promise<Passed> {
    const values = new Map(given);
    const fromLlm = new Set(values.keys());
    const read = new Set<string>();
    let dropped: string | undefined;
    for (;;) {
        const message = await refusal(writer, { ...row, values: { ...fixed, ...literals(values) } });
        if (message === undefined) {
            return { values, kept: fromLlm.size, ...(dropped !== undefined ? { dropped } : {}) };
        }
        const name = /violates check constraint "((?:[^"]|"")+)"/.exec(message)?.[1].replace(/""/g, '"');
        const check = table?.checks.find(each => each.name === name);
        if (!table || !check) {
            if (fromLlm.size === 0) {
                return { values, kept: 0, refused: message, ...(dropped !== undefined ? { dropped } : {}) };
            }
            // Not a check: the values of the LLM are the only thing that can be taken back.
            fromLlm.forEach(column => values.delete(column));
            fromLlm.clear();
            dropped = message;
            continue;
        }
        const columns = columnsOfCheck(check.expression).filter(column => table.columns.some(each => each.name === column));
        const [only] = columns;
        if (columns.length === 1 && !read.has(only)) {
            read.add(only);
            const alone = table.checks.filter(each => columnsOfCheck(each.expression).join('\n') === only).map(each => each.expression);
            const value = valueForChecks(alone, only, table.columns.find(each => each.name === only)!);
            if (value !== undefined) {
                values.set(only, value);
                fromLlm.delete(only);
                continue;
            }
        }
        for (const column of columns) {
            const answer = await ask(row, check, columns, column);
            if (answer === undefined) {
                throw new NoValueForCheck(row, check, columns);
            }
            values.set(column, answer);
            fromLlm.delete(column);
        }
    }
}

export interface PassingEntries {
    snippets: GeneratedSnippet[];
    warnings: string[];
    /** How many rows still have a value of the LLM, and how many such values there are. */
    llm: { rows: number, values: number };
}

/**
 * The snippets with test data entries that pass the checks. `rows` are rows that every table gets first, so that a
 * foreign key of an entry finds a row; one of them that cannot be made to pass is left out. `entriesOf` gives the
 * entries of a snippet.
 */
export async function passingEntries(snippets: GeneratedSnippet[], entriesOf: (snippet: GeneratedSnippet) => TestEntry[], rows: RowRequest[], model: SchemaModel, writer: RowWriter,
    ask: CheckQuestion): Promise<PassingEntries> {
    const tableOf = (name: string) => model.tables.find(table => table.name === name);
    for (const row of rows) {
        try {
            await passing(row, [], row.values, tableOf(row.table), writer, async () => undefined);
        } catch (error) {
            if (!(error instanceof NoValueForCheck)) {
                throw error;
            }
        }
    }
    const warnings: string[] = [];
    const llm = { rows: 0, values: 0 };
    const result: GeneratedSnippet[] = [];
    for (const snippet of snippets) {
        const entries: TestEntry[] = [];
        for (const entry of entriesOf(snippet)) {
            // A row with a name is inserted with it, and a row that points to it takes its value from that row.
            const fromRows = Object.fromEntries((entry.refers ?? []).map(([column, row, from]) => [column, { row, column: from }]));
            const passed = await passing({ table: entry.table, fill: entry.fill, ...(entry.as ? { name: entry.as } : {}) }, entry.row ?? [], fromRows, tableOf(entry.table), writer, ask);
            if (passed.dropped !== undefined) {
                warnings.push(`the values of the LLM for a row of ${entry.table} (fill: ${entry.fill}) in ${snippet.name} are not used: ${passed.dropped.replace(/\.$/, '')}`);
            }
            llm.rows += passed.kept > 0 ? 1 : 0;
            llm.values += passed.kept;
            entries.push({
                table: entry.table, fill: entry.fill, ...(entry.as ? { as: entry.as } : {}), ...(passed.values.size > 0 ? { row: [...passed.values] } : {}),
                ...(entry.refers ? { refers: entry.refers } : {}),
            });
        }
        await completed(writer);
        result.push({ ...snippet, entries });
    }
    return { snippets: result, warnings, llm };
}
