import { canBeEmpty, type Database, type Plan, type PlanSnippet, type PlanTestRow, type SchemaModel, type Table } from '@openbrod/migace-core';
import { failureOf, INSTALLS, readModel, type RunResult } from './proof.js';
import { runScript, ScriptFailed } from './runner.js';
import { RowRefused, type RowWriter, rowWriter } from './test-rows.js';

/**
 * A run of the script with the test data of the proof. The script is not changed: it is sent statement by statement,
 * and between two snippets the rows are sent. A snippet is new when the ledger has no done part of it before the run;
 * only a new snippet gets its rows of `testdata-before` before its first statement and its rows of `testdata` after
 * its last. After every new snippet the tables that it affected must have a full and a minimal row.
 */
export interface TestDataResult extends RunResult {
    failure?: RunResult['failure'] & { hint?: string };
    /** The tables that got test rows, in the order of their names. */
    tables: string[];
    /** What the report says without failing: test data that was left out. */
    notes: string[];
    /** One text per table that misses a row of the coverage rule. */
    coverage: string[];
}

class RowFailed extends Error {
    constructor(readonly failure: NonNullable<TestDataResult['failure']>, readonly table: string) {
        super(failure.message);
    }
}

/**
 * Inserts the rows that a snippet has for one moment. The names of their tables are added to `tables`. A row that
 * the database refuses ends in a `RowFailed`, with no transaction left open.
 */
async function insertRows(writer: RowWriter, snippet: PlanSnippet, moment: 'before' | 'after', tables: Set<string>): Promise<void> {
    const all = (snippet.testData ?? []).filter(each => each.moment === moment);
    let current: PlanTestRow | undefined;
    try {
        for (const row of all) {
            current = row;
            await writer.insert(row);
            tables.add(row.table);
        }
        current = undefined;
        await writer.complete();
    } catch (error) {
        if (!(error instanceof RowRefused)) {
            throw error;
        }
        const row = current ?? all.find(each => each === error.row)!;
        // The rows before the refused one may wait in a transaction: it ends here, with or without them.
        await writer.complete().catch(() => undefined);
        throw new RowFailed({
            label: `${snippet.name}, the test row at ${row.file}:${row.line}`, message: error.message,
            ...(error.statement ? { statement: error.statement } : {}), ...(error.hint ? { hint: error.hint } : {}),
        }, row.table);
    }
}

/** A test row that the database refused, outside a run. */
export type RefusedRow = NonNullable<TestDataResult['failure']> & { snippet: string, table: string };

/**
 * Inserts the rows of `testdata` of the snippets into a database as it is, without a run of a script, in the order
 * of the snippets. The proof of a rolling upgrade does this between the two phases: these are rows that the new
 * version of the application writes while the phase `finish` has not run. So a row is written as that version
 * writes it: with the values of its entry, and with generated values only for the columns that `knows` says the
 * application knows; every other column is left to the database. A row of `testdata-before` is one for the moment
 * before its snippet, which a database between the phases is not at. The first row that the database refuses ends
 * it and is returned.
 */
export async function insertTestRows(database: Database, schema: string, snippets: PlanSnippet[], knows: (table: string, column: string) => boolean):
    Promise<{ tables: string[], refused?: RefusedRow }> {
    const writer = rowWriter(database, schema, knows);
    const tables = new Set<string>();
    for (const snippet of snippets) {
        try {
            await insertRows(writer, snippet, 'after', tables);
        } catch (error) {
            if (!(error instanceof RowFailed)) {
                throw error;
            }
            return { tables: [...tables].sort(), refused: { ...error.failure, snippet: snippet.name, table: error.table } };
        }
    }
    return { tables: [...tables].sort() };
}

const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;

export async function runWithTestData(database: Database, script: string, plan: Plan, schema: string, prefix: string): Promise<TestDataResult> {
    const ran = await partsDone(database, schema, prefix);
    const isNew = (snippet: PlanSnippet) => !ran.has(snippet.uid);
    const notes = plan.snippets.filter(snippet => ran.has(snippet.uid) && (snippet.testData ?? []).length > 0
        && snippet.parts.some(part => !ran.get(snippet.uid)!.has(part.name)))
        .map(snippet => `${snippet.name}: only some of its parts are done in the baseline; its test data was left out.`);
    const writer = rowWriter(database, schema);
    const tables = new Set<string>();
    const coverage: string[] = [];
    const notices: string[] = [];
    let current: { snippet: PlanSnippet, before: SchemaModel } | undefined;
    let stopped = false;

    const insert = (snippet: PlanSnippet, moment: 'before' | 'after') => insertRows(writer, snippet, moment, tables);
    const leave = async () => {
        if (current) {
            const { snippet, before } = current;
            current = undefined;
            await insert(snippet, 'after');
            coverage.push(...await uncovered(database, schema, snippet, before, await readModel(database, schema, prefix)));
        }
    };
    const enter = async (snippet: PlanSnippet) => {
        current = { snippet, before: await readModel(database, schema, prefix) };
        await insert(snippet, 'before');
    };

    try {
        await runScript(script, (sql, onNotice) => database.send(sql, onNotice), {
            parameters: { schema, ...INSTALLS },
            onNotice: notice => notices.push(notice),
            beforeStatement: async label => {
                if (label === undefined || stopped) {
                    return;
                }
                // After a failed part the script goes through the rest without running it; then no row is inserted either.
                const [{ failed }] = await database.query("select coalesce(current_setting('migace.failed', true), '') <> '' as failed");
                if (failed === true) {
                    stopped = true;
                    current = undefined;
                    return;
                }
                const snippet = plan.snippets.find(each => label === each.name || label.startsWith(`${each.name}, `));
                if (snippet === current?.snippet) {
                    return;
                }
                await leave();
                if (snippet && isNew(snippet)) {
                    await enter(snippet);
                }
            },
            afterStatements: async () => {
                if (!stopped) {
                    await leave();
                }
            },
        });
    } catch (error) {
        if (error instanceof RowFailed) {
            return { notices, failure: error.failure, tables: [...tables].sort(), notes, coverage };
        }
        if (!(error instanceof ScriptFailed)) {
            throw error;
        }
        return { notices, failure: await failureOf(database, schema, prefix, error), tables: [...tables].sort(), notes, coverage };
    }
    return { notices, tables: [...tables].sort(), notes, coverage };
}

/** The parts that are done, by the uid of their snippet, as the ledger has them before the run. A baseline always has its ledger. */
async function partsDone(database: Database, schema: string, prefix: string): Promise<Map<string, Set<string>>> {
    const done = new Map<string, Set<string>>();
    for (const row of await database.query(`select distinct snippet_uid, part from ${quoted(schema)}.${quoted(`${prefix}part_run`)} where state = 'done'`)) {
        done.set(String(row.snippet_uid), (done.get(String(row.snippet_uid)) ?? new Set()).add(String(row.part)));
    }
    return done;
}

/**
 * The tables that a snippet affected and that miss a row of the coverage rule. Affected are a table that the snippet
 * created, a table whose columns it added, removed or changed, and a table that its data statements wrote.
 */
async function uncovered(database: Database, schema: string, snippet: PlanSnippet, before: SchemaModel, after: SchemaModel): Promise<string[]> {
    const old = new Map(before.tables.map(table => [table.name, table]));
    const writes = snippet.writes ?? { tables: [], all: false };
    const affected = after.tables.filter(table => writes.all || writes.tables.includes(table.name) || changed(old.get(table.name), table));
    const problems: string[] = [];
    for (const table of affected) {
        const name = `${quoted(schema)}.${quoted(table.name)}`;
        const optional = table.columns.filter(column => canBeEmpty(column, after)).map(column => column.name);
        if (optional.length === 0) {
            const [{ found }] = await database.query(`select exists (select 1 from ${name}) as found`);
            if (found !== true) {
                problems.push(`${table.name} has no row.\n  Add a testdata entry with "fill: all" to ${snippet.name}.`);
            }
            continue;
        }
        const [facts] = await database.query(`select exists (select 1 from ${name} where ${table.columns.map(column => `${quoted(column.name)} is not null`).join(' and ')}) as full, ` +
            `exists (select 1 from ${name} where ${optional.map(column => `${quoted(column)} is null`).join(' and ')}) as minimal, ` +
            optional.map((column, index) => `count(${quoted(column)}) as v${index}, count(*) filter (where ${quoted(column)} is null) as e${index}`).join(', ') +
            ` from ${name}`);
        if (facts.full !== true) {
            const missing = optional.filter((_column, index) => Number(facts[`v${index}`]) === 0);
            problems.push([`${table.name} has no row with a value in every column`, ...(missing.length > 0 ? [`  missing: ${missing.join(', ')}`] : []),
                `  Add a testdata entry with "fill: all" to ${snippet.name}.`].join('\n'));
        }
        if (facts.minimal !== true) {
            const never = optional.filter((_column, index) => Number(facts[`e${index}`]) === 0).sort();
            problems.push([`${table.name} has no row in which every column that may be empty is empty`, ...(never.length > 0 ? [`  never empty: ${never.join(', ')}`] : []),
                `  Add a testdata entry with "fill: required" to ${snippet.name}.`].join('\n'));
        }
    }
    return problems;
}

/** A table that is new, or whose columns differ in name, type, length or whether they may be empty. */
function changed(before: Table | undefined, after: Table): boolean {
    if (!before) {
        return true;
    }
    const shape = (table: Table) => table.columns.map(column => `${column.name} ${column.type} ${column.typeDetails ?? ''} ${column.nullable}`).sort().join('\n');
    return shape(before) !== shape(after);
}
