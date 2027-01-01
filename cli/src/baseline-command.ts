import { namesMigqlCannotRead } from './make/names-migql-cannot-read.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { type Database, type DatabaseProvider, ringText, type Table } from '@openbrod/migace-core';
import { computedColumns, readModel, rowWriter, RowRefused, type RowWriter, runOn, writeScript } from '@openbrod/migace-postgresql';
import { type Command, EXIT, type Invocation } from './command.js';
import { insertGeneratedRows, notMadeText, RowsFileRefused, rowsOfFile } from './baseline-rows.js';
import { generatedRows } from './generated-rows.js';
import { count, expectedSchema, failureText, planOf, slashes, writeFile } from './compile-command.js';
import { UsageError } from './errors.js';
import { notNewerThanHaBaseline } from './ha.js';
import { type Painter, painter } from './paint.js';
import { startOf, stepAt, stepAtRelease, type Stepped, withProjectsAt } from './path.js';
import { configuredModel, type LanguageModel, LlmFailed } from './llm.js';
import { contextBuilder, earlierDescriptions } from './llm-context.js';
import { plainColumns, questionFor, rowsOf, SYSTEM } from './llm-rows.js';
import { type Project, PROJECT_OPTIONS, projectOf } from './project.js';
import { readReleases, RELEASE_ENDING } from '@openbrod/migace-migql';
import { releasesOf } from './released.js';
import { ACCEPT_UNSETTLED, atRelease, notAtRelease, signsOf, unsettledNote, unsettledStop } from './settled.js';
import { Proof } from './test-command.js';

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
            { name: 'rows', value: 'file', description: 'A file of rows for the tables whose rows cannot be generated: the key testdata with entries as a snippet has them.' },
            { name: 'release', value: 'release', description: 'Moves the baseline to a release: migrates the baseline that exists with the snippets as the release files have them, and saves the dump with the views and functions of the release.' },
            { name: 'at', value: 'revision', description: 'Moves the baseline: migrates the baseline that exists with the project as it was at this git revision, proves it, and saves the dump.' },
            { name: 'from', value: 'baseline', description: 'With --release or --at: the baseline to start from, where the project has several.' },
            { name: 'keep', description: 'With --release or --at: keeps the old baseline.' },
            { ...ACCEPT_UNSETTLED, description: `With --release or --at: ${ACCEPT_UNSETTLED.description.charAt(0).toLowerCase()}${ACCEPT_UNSETTLED.description.slice(1)}` },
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
            const paint = painter(project.color);
            const at = invocation.options.get('at') as string | undefined;
            const release = invocation.options.get('release') as string | undefined;
            if (at !== undefined && release !== undefined) {
                throw new UsageError('give one of --release and --at, not both: --release reads the release files, --at reads a revision of git.');
            }
            if (release !== undefined) {
                return await movedToRelease(name, release, project, databases, invocation, paint);
            }
            if (at !== undefined) {
                return await moved(name, at, project, databases, invocation, paint);
            }
            if (invocation.options.has('keep') || invocation.options.has('from') || invocation.options.has(ACCEPT_UNSETTLED.name)) {
                throw new UsageError(`--keep, --from and --${ACCEPT_UNSETTLED.name} belong to --release <release> or --at <revision>, which move the baseline.`);
            }
            const llm = languageModel(project, invocation);
            const rowsFile = invocation.options.get('rows') as string | undefined;
            if (rowsFile !== undefined && !fs.existsSync(path.resolve(invocation.environment.cwd, rowsFile))) {
                throw new UsageError(`the file of rows ${rowsFile} does not exist.`);
            }
            const plan = await planOf(project, invocation, paint);
            if (!plan) {
                return EXIT.problem;
            }
            // A baseline of the schema of now records every snippet of the project as run.
            notNewerThanHaBaseline(project, [...plan.snippets, ...(plan.archived ?? [])]);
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
                const install = await runOn(database, writeScript(plan), schema, prefix);
                if (install.failure) {
                    invocation.environment.stderr.write(`mig baseline: the install failed: ${install.failure.label}: ${install.failure.message}\n`);
                    return EXIT.problem;
                }
                await fixedTimes(database, schema, prefix);
                const model = await readModel(database, schema, prefix);
                // A name that no snippet can say: the project would stop at its first mig make, so it stops here.
                const unreadable = namesMigqlCannotRead(model);
                if (unreadable.length > 0) {
                    unreadable.forEach(each => invocation.environment.stderr.write(`mig baseline: ${each}\n`));
                    return EXIT.problem;
                }
                const generated = generatedRows(model);
                if ('ring' in generated) {
                    invocation.environment.stderr.write(`mig baseline: ${ringText(generated.ring)}.\n`);
                    return EXIT.problem;
                }
                const writer = rowWriter(database, schema);
                const computed = await computedColumns(database, schema);
                const summary: string[] = [];
                let llmFailure: string | undefined;
                const context = contextBuilder(project.settings.get<number>('llm.context-length'), text => invocation.environment.stderr.write(`warning: ${text}.\n`));
                // The rows of the author first: a generated row can refer to them.
                let given;
                try {
                    given = rowsFile === undefined ? [] : await rowsOfFile(path.resolve(invocation.environment.cwd, rowsFile), rowsFile);
                } catch (error) {
                    if (!(error instanceof RowsFileRefused)) {
                        throw error;
                    }
                    invocation.environment.stderr.write(`${error.lines.join('\n')}\n`);
                    return EXIT.problem;
                }
                let current = given[0];
                try {
                    for (const row of given) {
                        current = row;
                        await writer.insert(row);
                    }
                    await writer.complete();
                } catch (error) {
                    if (!(error instanceof RowRefused)) {
                        throw error;
                    }
                    const row = given.find(each => each === error.row) ?? current;
                    invocation.environment.stderr.write(`${row.file}:${row.line}: the row of ${row.table} cannot be inserted: ${error.message}\n`);
                    return EXIT.problem;
                }
                const made = await insertGeneratedRows(generated.rows, model, writer);
                let rows = given.length + made.inserted;
                const notMade = made.notMade.filter(each => !given.some(row => row.table === each.table));
                if (given.length > 0) {
                    summary.push(`  ${count(given.length, 'row')} of ${rowsFile}`);
                }
                for (const table of generated.tables) {
                    if (llm && !llmFailure && plainColumns(table, computed).length > 0) {
                        const result = await llmRowsOf(table, computed, llm, writer, context(model, [table.name], { writing: [], earlier: earlierDescriptions(plan.snippets, [table.name]) }));
                        rows += result.inserted;
                        llmFailure = result.failure;
                        if (llmFailure) {
                            invocation.environment.stderr.write(`warning: ${llmFailure} The baseline is made with the generated rows only.\n`);
                        }
                        summary.push(...result.summary.map(line => `  ${line}`));
                    }
                }
                if (llmFailure) {
                    const left = generated.tables.filter(table => !summary.some(line => line.startsWith(`  ${table.name}:`)) && plainColumns(table, computed).length > 0).map(table => table.name)
                        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
                    summary.push(`  no rows of the LLM for ${left.join(', ')}: ${llmFailure}`);
                }
                const file = path.join(folder, `${name}.sql`);
                fs.rmSync(folder, { recursive: true, force: true });
                writeFile(file, await database.dump());
                const names = generated.tables.map(table => table.name).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
                invocation.environment.stderr.write(notMadeText(notMade, name).map(line => `${line}\n`).join(''));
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

/**
 * The ledger holds the times of its runs. A baseline gets one fixed time instead, so that it is the same every time
 * it is made.
 */
async function fixedTimes(database: Database, schema: string, prefix: string): Promise<void> {
    for (const column of await database.query("select table_name, column_name from information_schema.columns where table_schema = $1 " +
        "and left(table_name, length($2)) = $2 and data_type like 'timestamp%' order by table_name, column_name", [schema, prefix])) {
        const [table, name] = [quoted(String(column.table_name)), quoted(String(column.column_name))];
        await database.send(`update ${quoted(schema)}.${table} set ${name} = timestamptz '2000-01-01 00:00:00+00' where ${name} is not null`);
    }
    // The meta table says when the last run ended, as a text.
    await database.send(`update ${quoted(schema)}.${quoted(`${prefix}meta`)} set value = '2000-01-01T00:00:00Z' where key = 'migrated-at'`);
}

/** The baseline that a move starts from. */
const NONE_TO_MOVE = 'there is no baseline to move. Without --release and --at, mig baseline makes one of the schema of now.';

/**
 * `mig baseline <name> --release <release>`: moves the baseline to a release, from the release files alone. The
 * baseline that exists is migrated with the snippets as the releases shipped them, with their test data, and gets
 * the views, functions, procedures and triggers of the release. No `schema/` of the release exists, so its tables
 * are not compared; the tables are what the baseline and the released snippets give. No git and no LLM is asked.
 */
async function movedToRelease(name: string, release: string, project: Project, databases: DatabaseProvider, invocation: Invocation, paint: Painter): Promise<number> {
    const old = startOf(project, invocation.options.get('from') as string | undefined, NONE_TO_MOVE);
    const releases = releasesOf(project);
    const known = releases.files.map(file => file.release);
    if (!known.includes(release)) {
        throw new UsageError(`there is no release ${release}: ${path.basename(project.releases)}/${release}${RELEASE_ENDING} does not exist.${known.length > 0 ? ` The releases: ${known.join(', ')}.` : ''}`);
    }
    // A baseline at the release has run every snippet that the release has.
    notNewerThanHaBaseline(project, releases.at(release));
    const proof = new Proof(project, databases, invocation, paint, undefined);
    const database = await databases.create();
    try {
        const loaded = await proof.load(database, old);
        const before = loaded ? await ledgerNames(database, project) : [];
        const stepped = loaded ? await stepAtRelease(proof, database, project, releases, release, { step: 1, steps: 1 }) : undefined;
        return await saved({
            name, old, project, at: project, database, proof, stepped, before, invocation, paint,
            target: `the release ${release}`, how: `the release ${release} as the release files have it`, reached: releases.upTo(release), choose: 'release',
        });
    } finally {
        await database.close();
    }
}

/**
 * `mig baseline <name> --at <revision>`: moves the baseline. The baseline that exists is migrated with the script of
 * the project as it was at the revision, with the test data of the snippets that run, and compared with the
 * `schema/` of that revision. No LLM is asked: the rows are those of the old baseline and of the test data.
 */
async function moved(name: string, at: string, project: Project, databases: DatabaseProvider, invocation: Invocation, paint: Painter): Promise<number> {
    const old = startOf(project, invocation.options.get('from') as string | undefined, NONE_TO_MOVE);
    const proof = new Proof(project, databases, invocation, paint, undefined);
    return await withProjectsAt([at], project, invocation, databases, async ([then]) => {
        // In a project with releases a baseline stands at a release. A project without release files has no such rule.
        const released = readReleases(project.releases).files.length > 0 ? await atRelease(then.project) : undefined;
        const refused = released && notAtRelease(then.revision.name, released);
        if (refused) {
            invocation.environment.stderr.write(`mig baseline: ${refused}`);
            return EXIT.problem;
        }
        // A baseline at the revision has run every snippet that a release of the revision lists.
        const atRevision = readReleases(then.project.releases).set;
        notNewerThanHaBaseline(project, atRevision.uids().map(uid => ({ uid, name: atRevision.records(uid).at(-1)!.name })));
        const database = await databases.create();
        try {
            const loaded = await proof.load(database, old);
            const before = loaded ? await ledgerNames(database, then.project) : [];
            const stepped = loaded ? await stepAt(proof, database, then, paint, { step: 1, steps: 1 }) : undefined;
            return await saved({
                name, old, project, at: then.project, database, proof, stepped, before, invocation, paint,
                target: then.revision.name, how: `${then.revision.name} at ${then.revision.short}${released ? `, which is the release ${list(released.heads)}` : ''}`,
                reached: released?.reached, choose: 'revision',
            });
        } finally {
            await database.close();
        }
    });
}

/** The names of the snippets that the ledger of a database records. */
async function ledgerNames(database: Database, project: Project): Promise<string[]> {
    const [schema, prefix] = [project.settings.get<string>('postgresql.schema'), project.settings.get<string>('ledger.prefix')];
    return (await database.query(`select name from ${quoted(schema)}.${quoted(`${prefix}snippet`)} order by name`)).map(row => String(row.name));
}

/** What a move of the baseline has made, for its last steps. */
interface Move {
    name: string;
    old: ReturnType<typeof startOf>;
    /** The project of the working tree, and the project whose script ran: the same, or the project at a revision. */
    project: Project;
    at: Project;
    database: Database;
    proof: Proof;
    /** The step that brought the database to its new state; nothing when it failed. */
    stepped: Stepped | undefined;
    /** The snippets that the ledger had before the step. */
    before: string[];
    invocation: Invocation;
    paint: Painter;
    /** Where the baseline went: for a message that it could not go there, and for the line of what was written. */
    target: string;
    how: string;
    /** The releases that the baseline stands at now, where that is known. */
    reached: string[] | undefined;
    /** What the author chooses another one of, when the state is not settled. */
    choose: 'release' | 'revision';
}

/**
 * The end of a move: the script runs a second time and must do nothing, the new state must be a settled one, and
 * only then the dump is written and the old baseline goes, unless `--keep` is given.
 */
async function saved(move: Move): Promise<number> {
    const { name, old, project, database, proof, stepped, invocation, paint } = move;
    const { stdout } = invocation.environment;
    const schema = move.at.settings.get<string>('postgresql.schema');
    const prefix = move.at.settings.get<string>('ledger.prefix');
    const shown = (file: string) => slashes(path.relative(project.settings.folder, file));
    const proven = stepped !== undefined && await proof.again(database, stepped.label, stepped.script, stepped.model, move.at) && stepped.covered;
    proof.notes();
    if (!proven) {
        stdout.write(`\n${paint('error', 'Not written')}: the baseline ${old.name} could not be migrated to ${move.target}. It stays as it is.\n`);
        return EXIT.problem;
    }
    // Seen from the working tree: what came after the new state says whether the history has come to rest there.
    const signs = await signsOf(project, database, move.reached);
    if (signs.length > 0 && !invocation.options.has(ACCEPT_UNSETTLED.name)) {
        invocation.environment.stderr.write(`\n${unsettledStop(name, signs, move.choose)}`);
        stdout.write(`\n${paint('error', 'Not written')}: the baseline ${old.name} stays as it is.\n`);
        return EXIT.problem;
    }
    await fixedTimes(database, schema, prefix);
    const ran = (await ledgerNames(database, move.at)).filter(snippet => !move.before.includes(snippet));
    const rows: string[] = [];
    let total = 0;
    for (const table of [...stepped.model.tables].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
        const [{ rows: number }] = await database.query(`select count(*)::integer as rows from ${quoted(schema)}.${quoted(table.name)}`);
        rows.push(`${table.name} ${String(number)}`);
        total += Number(number);
    }
    const folder = path.join(project.settings.folder, project.settings.get<string>('baselines'), name);
    const file = path.join(folder, `${name}.sql`);
    const dump = await database.dump();
    fs.rmSync(folder, { recursive: true, force: true });
    writeFile(file, dump);
    const oldFolder = path.dirname(old.files[0]);
    const removed = !invocation.options.has('keep') && path.resolve(oldFolder) !== path.resolve(folder);
    if (removed) {
        fs.rmSync(oldFolder, { recursive: true });
    }
    stdout.write([
        '',
        ...unsettledNote(name, signs),
        `wrote ${shown(file)}`,
        `  the baseline ${old.name}, migrated to ${move.how}`,
        `  ${count(ran.length, 'snippet')} ran${ran.length > 0 ? `: ${ran.join(', ')}` : ''}`,
        `  ${count(rows.length, 'table')}, ${count(total, 'row')}: ${rows.join(', ')}`,
        ...(removed ? [`removed ${shown(oldFolder)}/`] : []),
        '',
    ].join('\n'));
    return EXIT.done;
}

function list(names: string[]): string {
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

function quoted(name: string): string {
    return `"${name.replace(/"/g, '""')}"`;
}

export { generatedRows };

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
