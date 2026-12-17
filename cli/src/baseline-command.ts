import * as fs from 'node:fs';
import * as path from 'node:path';
import type { DatabaseProvider, SchemaModel, Table } from '@migace/core';
import { computedColumns, readModel, rowWriter, RowRefused, type RowRequest, type RowWriter, runOn, writeScript } from '@migace/postgresql';
import { type Command, EXIT, type Invocation } from './command.js';
import { count, expectedSchema, failureText, planOf, slashes, writeFile } from './compile-command.js';
import { UsageError } from './errors.js';
import { painter } from './paint.js';
import { configuredModel, type LanguageModel, LlmFailed } from './llm.js';
import { earlierDescriptions, schemaContext } from './llm-context.js';
import { plainColumns, questionFor, rowsOf, SYSTEM } from './llm-rows.js';
import { type Project, PROJECT_OPTIONS, projectOf } from './project.js';

/**
 * `mig baseline <name>`: the first baseline of a project. The script installs the schema of now on an empty database,
 * with a ledger in which every snippet is included; every table gets a full and a minimal row; the database is dumped.
 */
export function baselineCommand(databases: DatabaseProvider): Command {
    return {
        name: 'baseline',
        summary: 'Makes a baseline: a dump of the schema of now, with its ledger and test rows.',
        usage: 'mig baseline <name>',
        options: [
            ...PROJECT_OPTIONS,
            { name: 'replace', description: 'Makes a baseline again whose name exists already.' },
            { name: 'no-llm', description: 'Makes the baseline without an LLM, also when llm.endpoint is set.' },
            { name: 'llm-rows', value: 'number', description: 'The number of rows per table that the LLM writes; default 5, at most 100.' },
        ],
        async run(invocation: Invocation) {
            const [name] = invocation.args;
            if (!name) {
                throw new UsageError('the baseline needs a name: mig baseline <name>, for example the release of the database: mig baseline 1.3.0.');
            }
            const project = await projectOf(invocation, databases);
            const baselines = project.settings.get<string>('baselines');
            const folder = path.join(project.settings.folder, baselines, name);
            if (fs.existsSync(folder) && !invocation.options.has('replace')) {
                throw new UsageError(`the baseline ${name} exists already in ${baselines}/${name}/. Give another name, or --replace to make it again.`);
            }
            const llm = languageModel(project, invocation);
            const paint = painter(project.color);
            const plan = await planOf(project, invocation, paint);
            if (!plan) {
                return EXIT.problem;
            }
            const expected = await expectedSchema(project, databases);
            await expected.database.close();
            if (expected.failure) {
                invocation.environment.stderr.write(failureText(expected.failure, paint));
                return EXIT.problem;
            }
            const schema = project.settings.get<string>('postgresql.schema');
            const prefix = project.settings.get<string>('ledger.prefix');
            const database = await databases.create();
            try {
                await database.send(`create schema if not exists ${quoted(schema)}`);
                const install = await runOn(database, writeScript({ ...plan, fingerprint: expected.fingerprint }), schema, prefix);
                if (install.failure) {
                    invocation.environment.stderr.write(`mig baseline: the install failed: ${install.failure.label}: ${install.failure.message}\n`);
                    return EXIT.problem;
                }
                // The ledger holds the times of the install. A baseline gets one fixed time instead, so that it is the same every time it is made.
                for (const column of await database.query("select table_name, column_name from information_schema.columns where table_schema = $1 " +
                    "and left(table_name, length($2)) = $2 and data_type like 'timestamp%' order by table_name, column_name", [schema, prefix])) {
                    const [table, name] = [quoted(String(column.table_name)), quoted(String(column.column_name))];
                    await database.send(`update ${quoted(schema)}.${table} set ${name} = timestamptz '2000-01-01 00:00:00+00' where ${name} is not null`);
                }
                const model = await readModel(database, schema, prefix);
                const order = insertOrder(model);
                if ('ring' in order) {
                    invocation.environment.stderr.write(`mig baseline: the tables ${order.ring.join(', ')} refer to each other with foreign keys that may not be empty. ` +
                        'No row of one can be inserted before a row of the other.\n');
                    return EXIT.problem;
                }
                const writer = rowWriter(database, schema);
                const computed = await computedColumns(database, schema);
                const summary: string[] = [];
                let rows = 0;
                let llmFailure: string | undefined;
                let warnedOver = false;
                for (const table of order.tables) {
                    for (const row of generatedRows(table, order.tables)) {
                        try {
                            await writer.insert(row);
                        } catch (error) {
                            if (!(error instanceof RowRefused)) {
                                throw error;
                            }
                            invocation.environment.stderr.write(`mig baseline: a row of ${table.name} cannot be inserted: ${error.message}\n${error.hint ? `${error.hint}\n` : ''}`);
                            return EXIT.problem;
                        }
                        rows++;
                    }
                    if (llm && !llmFailure && plainColumns(table, computed).length > 0) {
                        const context = schemaContext(model, [table.name], { writing: [], earlier: earlierDescriptions(plan.snippets, [table.name]) },
                            project.settings.get<number>('llm.context-length'));
                        if (context.over && !warnedOver) {
                            invocation.environment.stderr.write(`warning: the context of the LLM is longer than llm.context-length, ${project.settings.get<number>('llm.context-length')} tokens.\n`);
                            warnedOver = true;
                        }
                        const result = await llmRowsOf(table, computed, llm, writer, context.text);
                        rows += result.inserted;
                        llmFailure = result.failure;
                        if (llmFailure) {
                            invocation.environment.stderr.write(`warning: ${llmFailure} The baseline is made with the generated rows only.\n`);
                        }
                        summary.push(...result.summary.map(line => `  ${line}`));
                    }
                }
                if (llmFailure) {
                    const left = order.tables.filter(table => !summary.some(line => line.startsWith(`  ${table.name}:`)) && plainColumns(table, computed).length > 0).map(table => table.name)
                        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
                    summary.push(`  no rows of the LLM for ${left.join(', ')}: ${llmFailure}`);
                }
                const file = path.join(folder, `${name}.sql`);
                fs.rmSync(folder, { recursive: true, force: true });
                writeFile(file, await database.dump());
                const names = order.tables.map(table => table.name).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
                invocation.environment.stdout.write([
                    `wrote ${slashes(path.relative(project.settings.folder, file))}`,
                    `  ${count(names.length, 'table')}, ${count(rows, 'row')}: ${names.join(', ')}`,
                    ...summary,
                    ...(llm ? [] : ['An LLM could add realistic rows: set llm.endpoint, see mig config.']),
                    '',
                ].join('\n'));
                return EXIT.done;
            } finally {
                await database.close();
            }
        },
    };
}

function quoted(name: string): string {
    return `"${name.replace(/"/g, '""')}"`;
}

/**
 * The rows that every table of a baseline gets: one with a value in every column, and one with only the mandatory
 * columns when a column may be empty. `order` is the order in which the tables get their rows.
 */
export function generatedRows(table: Table, order: Table[]): RowRequest[] {
    // A foreign key that may be empty and points to a table that gets its rows later stays empty.
    const later = new Set(order.slice(order.indexOf(table)).map(each => each.name));
    const empty = Object.fromEntries(table.foreignKeys.filter(key => later.has(key.target)).flatMap(key => key.columns).map(column => [column, { sql: 'null' }]));
    const fills: Array<'all' | 'required'> = table.columns.some(column => column.nullable) ? ['all', 'required'] : ['all'];
    return fills.map(fill => ({ table: table.name, fill, values: empty }));
}

/**
 * The tables in an order in which every table comes after the tables that its mandatory foreign keys point to,
 * by name where the keys leave the choice. A ring of mandatory foreign keys has no such order.
 */
export function insertOrder(model: SchemaModel): { tables: Table[] } | { ring: string[] } {
    const mandatory = (table: Table) => new Set(table.foreignKeys
        .filter(key => key.target !== table.name && key.columns.every(column => !table.columns.find(each => each.name === column)?.nullable))
        .map(key => key.target));
    const left = [...model.tables].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const placed: Table[] = [];
    while (left.length > 0) {
        const next = left.find(table => [...mandatory(table)].every(target => placed.some(each => each.name === target)));
        if (!next) {
            return { ring: left.map(table => table.name) };
        }
        placed.push(next);
        left.splice(left.indexOf(next), 1);
    }
    return { tables: placed };
}

/** The LLM of the settings with the number of rows it writes per table, or none. */
function languageModel(project: Project, invocation: Invocation): (LanguageModel & { rows: number }) | undefined {
    const model = configuredModel(project, invocation);
    if (!model) {
        return undefined;
    }
    const written = invocation.options.get('llm-rows');
    const rows = written === undefined ? 5 : Number(written);
    if (!Number.isInteger(rows) || rows < 1 || rows > 100) {
        throw new UsageError('--llm-rows takes a whole number from 1 to 100.');
    }
    return { ask: (system, question) => model.ask(system, question), rows };
}

/**
 * Asks the LLM for rows of one table and inserts them after the generated rows. Every row is inserted on its own; a row
 * that the database refuses is dropped and counted. A failure of the LLM itself is returned: then no more table is asked.
 */
export async function llmRowsOf(table: Table, computed: ReadonlySet<string>, llm: LanguageModel & { rows: number }, writer: RowWriter, context = ''):
    Promise<{ inserted: number, summary: string[], failure?: string }> {
    let answer: string;
    try {
        answer = await llm.ask(SYSTEM, `${context === '' ? '' : `${context}\n\n`}${questionFor(table, computed, llm.rows)}`);
    } catch (error) {
        if (!(error instanceof LlmFailed)) {
            throw error;
        }
        return { inserted: 0, summary: [], failure: error.message };
    }
    let given;
    try {
        given = rowsOf(answer, plainColumns(table, computed));
    } catch (error) {
        return { inserted: 0, summary: [`${table.name}: no rows of the LLM: ${(error as Error).message}`] };
    }
    let inserted = 0;
    let firstRefusal: string | undefined;
    for (const [index, values] of given.rows.entries()) {
        const keys = Object.fromEntries(table.foreignKeys.flatMap(key => key.columns).map(column => [column, { any: true as const, nth: index }]));
        try {
            await writer.insert({ table: table.name, fill: 'all', values: { ...keys, ...Object.fromEntries(Object.entries(values).map(([column, value]) => [column, { sql: sqlLiteral(value) }])) } });
            inserted++;
        } catch (error) {
            if (!(error instanceof RowRefused)) {
                throw error;
            }
            firstRefusal ??= error.message;
        }
    }
    const dropped = given.rows.length - inserted;
    return {
        inserted,
        summary: [
            `${table.name}: ${count(inserted, 'row')} of the LLM${dropped > 0 ? `, ${dropped} dropped: ${firstRefusal}` : ''}`,
            ...(given.ignored.length > 0 ? [`${table.name}: the LLM gave keys that are no plain column, which were ignored: ${given.ignored.join(', ')}`] : []),
        ],
    };
}

/** A value of an answer as SQL: a text in quotes, a number, true or false, null; anything else as JSON in quotes. */
function sqlLiteral(value: unknown): string {
    if (value === null || value === undefined) {
        return 'null';
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
        return String(value);
    }
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return `'${text.replace(/'/g, "''")}'`;
}
