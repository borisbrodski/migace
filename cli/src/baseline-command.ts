import * as fs from 'node:fs';
import * as path from 'node:path';
import type { DatabaseProvider, SchemaModel, Table } from '@migace/core';
import { readModel, rowWriter, RowRefused, runOn, writeScript } from '@migace/postgresql';
import { type Command, EXIT, type Invocation } from './command.js';
import { count, expectedSchema, failureText, planOf, slashes, writeFile } from './compile-command.js';
import { UsageError } from './errors.js';
import { painter } from './paint.js';
import { PROJECT_OPTIONS, projectOf } from './project.js';

/**
 * `mig baseline <name>`: the first baseline of a project. The script installs the schema of now on an empty database,
 * with a ledger in which every snippet is included; every table gets a full and a minimal row; the database is dumped.
 */
export function baselineCommand(databases: DatabaseProvider): Command {
    return {
        name: 'baseline',
        summary: 'Makes a baseline: a dump of the schema of now, with its ledger and test rows.',
        usage: 'mig baseline <name>',
        options: [...PROJECT_OPTIONS, { name: 'replace', description: 'Makes a baseline again whose name exists already.' }],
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
                let rows = 0;
                for (const table of order.tables) {
                    // A foreign key that may be empty and points to a table that gets its rows later stays empty.
                    const later = new Set(order.tables.slice(order.tables.indexOf(table)).map(each => each.name));
                    const empty = Object.fromEntries(table.foreignKeys.filter(key => later.has(key.target))
                        .flatMap(key => key.columns).map(column => [column, { sql: 'null' }]));
                    const fills: Array<'all' | 'required'> = table.columns.some(column => column.nullable) ? ['all', 'required'] : ['all'];
                    for (const fill of fills) {
                        try {
                            await writer.insert({ table: table.name, fill, values: empty });
                        } catch (error) {
                            if (!(error instanceof RowRefused)) {
                                throw error;
                            }
                            invocation.environment.stderr.write(`mig baseline: a row of ${table.name} cannot be inserted: ${error.message}\n${error.hint ? `${error.hint}\n` : ''}`);
                            return EXIT.problem;
                        }
                        rows++;
                    }
                }
                const file = path.join(folder, `${name}.sql`);
                fs.rmSync(folder, { recursive: true, force: true });
                writeFile(file, await database.dump());
                const names = order.tables.map(table => table.name).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
                invocation.environment.stdout.write([
                    `wrote ${slashes(path.relative(project.settings.folder, file))}`,
                    `  ${count(names.length, 'table')}, ${count(rows, 'row')}: ${names.join(', ')}`,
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
 * The tables in an order in which every table comes after the tables that its mandatory foreign keys point to,
 * by name where the keys leave the choice. A ring of mandatory foreign keys has no such order.
 */
function insertOrder(model: SchemaModel): { tables: Table[] } | { ring: string[] } {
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
