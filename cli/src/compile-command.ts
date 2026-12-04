import * as fs from 'node:fs';
import * as path from 'node:path';
import { type DatabaseProvider, fingerprint, type Plan } from '@migace/core';
import { compileProject, loadProject, type Message, PlanError, readSchemaFolder } from '@migace/migql';
import { PostgresqlSchemaReader, writeScript } from '@migace/postgresql';
import { type Command, EXIT, type Invocation } from './command.js';
import { type Painter, painter } from './paint.js';
import { type Project, PROJECT_OPTIONS, projectOf } from './project.js';

export const DEFAULT_SCRIPT = 'build/migace/migration-script-pg.sql';

/** `mig compile`: the migration script from the snippets and the schema files. */
export function compileCommand(databases: DatabaseProvider): Command {
    return {
        name: 'compile',
        summary: 'Writes the migration script from the snippets and the schema files.',
        usage: 'mig compile',
        options: [...PROJECT_OPTIONS, { name: 'output', value: 'file', description: `The file of the script. Default: ${DEFAULT_SCRIPT} in the project folder.` }],
        async run(invocation: Invocation) {
            const project = await projectOf(invocation, databases);
            const paint = painter(project.color);
            const compiled = await compile(project, databases, invocation, paint);
            if (!compiled) {
                return EXIT.problem;
            }
            const output = invocation.options.get('output') as string | undefined;
            const file = output ? path.resolve(invocation.environment.cwd, output) : path.join(project.settings.folder, DEFAULT_SCRIPT);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, compiled.script);
            const { plan } = compiled;
            const parts = plan.snippets.reduce((sum, snippet) => sum + snippet.parts.length, 0);
            invocation.environment.stdout.write([
                `wrote ${shownPath(output ? invocation.environment.cwd : project.settings.folder, file)}`,
                `  ${count(plan.snippets.length, 'snippet')}, ${count(parts, 'part')}, ${count(plan.objects.length, 'replaceable object')}`,
                `  fingerprint ${plan.fingerprint}`,
                '',
            ].join('\n'));
            return EXIT.done;
        },
    };
}

/**
 * The plan and the script of a project, or nothing when the project has a problem; the problems and findings
 * are printed then. The expected schema is built in a database of its own, to read its fingerprint.
 */
export async function compile(project: Project, databases: DatabaseProvider, invocation: Invocation, paint: Painter): Promise<{ plan: Plan, script: string } | undefined> {
    const { stderr } = invocation.environment;
    const migrations = project.folder('migrations');
    const schemaFolder = project.folder('schema');
    const relative = (message: Message) => path.relative(project.settings.folder, path.join(message.folder === 'schema' ? schemaFolder : migrations, message.file));
    const print = (kind: 'error' | 'warning', message: Message) =>
        stderr.write(`${slashes(relative(message))}:${message.line}:${message.column}: ${paint(kind, kind)}: ${message.message}\n`);
    const loaded = await loadProject(migrations);
    let compiled;
    try {
        compiled = await compileProject(loaded, { schemaFolder, ledgerPrefix: project.settings.get('ledger.prefix'), postgresqlVersion: project.version });
    } catch (error) {
        if (!(error instanceof PlanError)) {
            throw error;
        }
        sorted(error.messages, relative).forEach(message => print('error', message));
        return undefined;
    }
    for (const warning of loaded.problems.filter(problem => problem.severity === 'warning')) {
        print('warning', { folder: 'migrations', ...warning, text: warning.message });
    }
    sorted(compiled.findings, relative).forEach(message => print('warning', message));
    const expected = await expectedFingerprint(project, databases, schemaFolder, paint, invocation);
    if (expected === undefined) {
        return undefined;
    }
    const plan = { ...compiled.plan, fingerprint: expected };
    return { plan, script: writeScript(plan) };
}

/** The fingerprint of the schema that the application expects: the files of schema/ run on an empty database. */
async function expectedFingerprint(project: Project, databases: DatabaseProvider, schemaFolder: string, paint: Painter, invocation: Invocation): Promise<string | undefined> {
    const schema = project.settings.get<string>('postgresql.schema');
    const folder = readSchemaFolder(schemaFolder);
    const statements = [...folder.install, ...folder.objects].sort((a, b) => a.order - b.order);
    const database = await databases.create();
    try {
        await database.send(`create schema if not exists ${quoted(schema)}; set search_path to ${quoted(schema)}`);
        for (const statement of statements) {
            const extras = 'extras' in statement ? (statement.extras as string[]) : [];
            try {
                for (const sql of [statement.sql, ...extras]) {
                    await database.send(sql);
                }
            } catch (error) {
                const where = slashes(path.relative(project.settings.folder, path.join(schemaFolder, statement.file)));
                invocation.environment.stderr.write([
                    `${where}:${statement.line}: ${paint('error', 'error')}: PostgreSQL refused this statement: ${(error as Error).message}`,
                    ...statement.sql.split('\n').map(line => `  ${line}`),
                    '',
                ].join('\n'));
                return undefined;
            }
        }
        const model = await new PostgresqlSchemaReader((sql, parameters) => database.query(sql, parameters), { schema }).read();
        return fingerprint(model);
    } finally {
        await database.close();
    }
}

function sorted(messages: Message[], relative: (message: Message) => string): Message[] {
    const key = (message: Message) => slashes(relative(message));
    return [...messages].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a.line - b.line || a.column - b.column));
}

function quoted(name: string): string {
    return `"${name.replace(/"/g, '""')}"`;
}

function count(number: number, thing: string): string {
    return `${number} ${thing}${number === 1 ? '' : 's'}`;
}

/** A path as output shows it: relative to a folder, with `/` between folders on every system. */
export function shownPath(folder: string, file: string): string {
    return slashes(path.relative(folder, file));
}

function slashes(file: string): string {
    return file.split(path.sep).join('/');
}
