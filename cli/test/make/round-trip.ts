import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { compare, type Database, differencesText, referringTables, ringsOf, ringText, type SchemaModel } from '@openbrod/migace-core';
import { compileProject, loadProject, PlanError } from '@openbrod/migace-migql';
import { PGLITE, readModel, rowWriter, runOn, runWithTestData, writeScript } from '@openbrod/migace-postgresql';
import { generatedRows } from '../../src/baseline-command.js';
import { changesBetween } from '../../src/make/changes.js';
import { fileName, snippetText, stampsFor, testEntries } from '../../src/make/files.js';
import { type GeneratedSnippet, snippetsOf } from '../../src/make/order.js';
import { type GeneratedPart, partsOf, type Questions } from '../../src/make/parts.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';

const SCHEMA = 'public';
const PREFIX = 'mig_';

/** Every question answered with yes; a value for rows is 1 or 'x' by the type of the column, a conversion is the one of PostgreSQL. */
export const YES: Questions = {
    valueForRows: async (_, column) => (/char|text/.test(column.type) ? "'x'" : '1'),
    isRename: async () => true,
    confirmRemoval: async () => true,
    conversion: async () => '',
    valueForCheck: async () => undefined,
    timeZone: async () => 'Europe/Berlin',
};

export interface RoundTrip {
    /** The parts as the report of mig make shows them: sign, name, and `(native)`. */
    parts: string[];
    snippets: GeneratedSnippet[];
    /** Why the snippets did not load, compile or run; nothing when they ran. */
    failure?: string;
    /** What is left between the schema that the snippets reach and the schema that was asked for. */
    differences: string[];
    /** The tables that the snippets changed and that their test data does not cover, as mig test reports them. */
    uncovered: string[];
}

/** A database for many round trips, one after the other. */
export interface RoundTripOptions {
    questions?: Questions;
    single?: boolean;
    /** False for a schema with a check that no generated value fulfils: the author writes those rows, so the script runs without test data. */
    testData?: boolean;
    /** The snippets are compiled for a project with rolling upgrades, and the script runs both phases in one go. */
    ha?: boolean;
    /** The author decided that no rows move: the todo that proposes a copy before a removal is taken away, as its text says. */
    nothingToCopy?: boolean;
}

export async function roundTrips(): Promise<{ run(before: string, after: string, options?: RoundTripOptions): Promise<RoundTrip>, close(): Promise<void> }> {
    const database = await PGLITE.create();
    const shared: Shared = { database, folders: [], expected: new Map(), before: new Map() };
    return {
        run: (before, after, options = {}) => roundTrip(shared, before, after, { questions: YES, single: false, testData: true, ha: false, nothingToCopy: false, ...options }),
        async close() {
            await database.close();
            shared.folders.forEach(folder => rmSync(folder, { recursive: true, force: true }));
        },
    };
}

/**
 * What the round trips of a test file share. Installing a schema by the script takes most of the time of a round trip,
 * and most cases start from the same schema and several reach the same one. So a schema is installed once:
 * the model of a schema *after* is kept, and a schema *before* is kept as a dump with its rows and its ledger,
 * which every case loads into the emptied database. A kept model is frozen, so that no case can change it for the next.
 */
interface Shared {
    database: Database;
    folders: string[];
    expected: Map<string, Promise<SchemaModel>>;
    before: Map<string, Promise<{ model: SchemaModel, dump: string }>>;
}

function frozen<T>(value: T): T {
    if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
        Object.freeze(value);
        Object.values(value).forEach(frozen);
    }
    return value;
}

function kept<T>(cache: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> {
    let found = cache.get(key);
    if (found === undefined) {
        found = make();
        cache.set(key, found);
    }
    return found;
}

/** A project folder with this schema and these snippet files. */
function projectFolder(folders: string[], schema: string, files: Record<string, string> = {}): string {
    const folder = temporaryFolder('migace-round-trip-');
    folders.push(folder);
    mkdirSync(path.join(folder, 'migrations'));
    mkdirSync(path.join(folder, 'schema'));
    writeFileSync(path.join(folder, 'schema', '100-schema.sql'), schema);
    Object.entries(files).forEach(([name, text]) => writeFileSync(path.join(folder, 'migrations', name), text));
    return folder;
}

const compiled = async (folder: string, ha = false) => (await compileProject(await loadProject(path.join(folder, 'migrations')),
    { schemaFolder: path.join(folder, 'schema'), ledgerPrefix: PREFIX, ...(ha ? { ha: true } : {}) })).plan;

/**
 * A schema with the tables and objects of the SQL, installed by the script, so that it has a ledger. With `rows`,
 * every table has the rows of a new baseline: one with a value in every column, and one with only the mandatory ones.
 */
async function installed(database: Database, folders: string[], sql: string, rows = false) {
    await database.send(`drop schema if exists ${SCHEMA} cascade; create schema ${SCHEMA}`);
    const install = await runOn(database, writeScript(await compiled(projectFolder(folders, sql))), SCHEMA, PREFIX);
    if (install.failure) {
        throw new Error(`The schema of the test cannot be installed: ${install.failure.message}`);
    }
    const model = await readModel(database, SCHEMA, PREFIX);
    if (rows) {
        const generated = generatedRows(model);
        if ('ring' in generated) {
            throw new Error(`The test cannot have rows: ${ringText(generated.ring)}.`);
        }
        const writer = rowWriter(database, SCHEMA);
        for (const row of generated.rows) {
            await writer.insert(row);
        }
        await writer.complete();
    }
    return model;
}

/**
 * What mig make and mig test do, on real schemas: reads A, the schema of `after`, and B, the schema of `before` with the
 * rows of a baseline, as PostgreSQL has them; writes the snippets for the changes, compiles them, runs their script on
 * B with their test data, and compares the result with A.
 */
async function roundTrip({ database, folders, expected: expectedModels, before: befores }: Shared, before: string, after: string, { questions, single, testData, ha, nothingToCopy }: Required<RoundTripOptions>): Promise<RoundTrip> {
    const expected = await kept(expectedModels, after, async () => frozen(await installed(database, folders, after)));
    const start = await kept(befores, before, async () => {
        const model = frozen(await installed(database, folders, before, true));
        const dump = await database.dump();
        return { model, dump };
    });
    await database.send(`drop schema if exists ${SCHEMA} cascade; create schema ${SCHEMA}`);
    await database.load(start.dump);
    // A loaded dump leaves its settings in the session, an empty search path among them.
    await database.send('reset all');
    const reached = start.model;
    const written = await partsOf(await changesBetween(expected, reached, questions.isRename), questions, expected, 'short', new Map(), reached);
    const decided = written.map(({ todo, ...part }) => (nothingToCopy && part.copiesTo !== undefined ? { ...part, doc: part.summary } : { ...part, ...(todo !== undefined ? { todo } : {}) }));
    const snippets = snippetsOf(decided, { single, rings: [expected, reached].flatMap(model => ringsOf(referringTables(model))) });
    const shown = (part: GeneratedPart) => `${part.sign} ${part.name}${'native' in part.body ? ' (native)' : ''}${part.todo !== undefined ? ' (todo)' : ''}`;
    const result = { parts: snippets.flatMap(snippet => snippet.parts.map(shown)), snippets };

    const stamps = stampsFor(new Date(2026, 11, 6, 9, 0), [], snippets.length);
    const folder = projectFolder(folders, after, Object.fromEntries(snippets.map((snippet, index) =>
        // The test rows as mig make writes them: with the schema that the snippets reach.
        [fileName(stamps[index], snippet.name), snippetText({ ...snippet, entries: testEntries(snippet, expected) }, `${stamps[index]}-${snippet.name}`, `UID${index}`)])));
    let plan;
    try {
        plan = await compiled(folder, ha);
    } catch (error) {
        if (!(error instanceof PlanError)) {
            throw error;
        }
        return { ...result, failure: error.messages.map(message => message.text.replace(/^\S*[\\/]/, '')).join('\n'), differences: [], uncovered: [] };
    }
    const script = writeScript(plan);
    const run = testData ? await runWithTestData(database, script, plan, SCHEMA, PREFIX) : { ...await runOn(database, script, SCHEMA, PREFIX), coverage: [] };
    if (run.failure) {
        return { ...result, failure: `${run.failure.label}: ${run.failure.message}${run.failure.statement ? `\n${run.failure.statement}` : ''}`, differences: [], uncovered: [] };
    }
    const differences = compare(expected, await readModel(database, SCHEMA, PREFIX));
    return { ...result, differences: differences.length === 0 ? [] : differencesText(differences).trimEnd().split('\n').map(line => line.trim()), uncovered: run.coverage };
}
