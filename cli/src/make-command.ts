import * as fs from 'node:fs';
import * as path from 'node:path';
import { compare, type DatabaseProvider, differencesText, type Plan, type SchemaModel } from '@migace/core';
import { RowRefused, rowWriter, writeScript } from '@migace/postgresql';
import { type Command, EXIT, type Invocation } from './command.js';
import { generatedRows, insertOrder } from './baseline-command.js';
import { count, expectedSchema, planOf, slashes } from './compile-command.js';
import { UsageError } from './errors.js';
import { type Change, changesBetween } from './make/changes.js';
import { fileName, newUid, snippetText, stampsFor, testEntries } from './make/files.js';
import { isSlug } from './make/sql.js';
import { NAMING_SYSTEM, namedSnippets, namingQuestion } from './make/llm-names.js';
import { askedEntries, entriesWithValues, TEST_DATA_SYSTEM, testDataQuestion } from './make/llm-testdata.js';
import { configuredModel, type LanguageModel, LlmFailed } from './llm.js';
import { contextBuilder, earlierDescriptions } from './llm-context.js';
import { type GeneratedSnippet, snippetsOf } from './make/order.js';
import { type GeneratedPart, partsOf } from './make/parts.js';
import { BATCH, terminalQuestions } from './make/questions.js';
import { painter } from './paint.js';
import { type Project, PROJECT_OPTIONS, projectOf } from './project.js';
import { type Baseline, findBaselines, Proof } from './test-command.js';

/** The clock and the source of uids. The tests give fixed ones. */
export interface MakeSources {
    now(): Date;
    uid(): string;
    /** Turns the changes into parts; the tests give a broken one to see the check after writing fail. */
    parts?: typeof partsOf;
}

/**
 * `mig make`: writes the snippets that bring the baseline, migrated with the snippets of now, to the schema that
 * `schema/` builds. It asks what it cannot know, or writes a `todo`.
 */
export function makeCommand(databases: DatabaseProvider, sources: MakeSources = { now: () => new Date(), uid: () => newUid() }): Command {
    return {
        name: 'make',
        summary: 'Writes the snippets for the difference between the schema files and the migrations.',
        usage: 'mig make [<name>]',
        options: [
            ...PROJECT_OPTIONS,
            { name: 'from', value: 'name', description: 'Starts from this baseline. Default: the last one.' },
            { name: 'single-snippet', description: 'Writes all changes into one snippet, named after the first table.' },
            { name: 'batch', description: 'Asks nothing: every open decision becomes a todo, and a removal is accepted with a note.' },
            { name: 'empty', description: 'Writes a snippet with the given name and no parts, only a todo, without comparing.' },
            { name: 'no-llm', description: 'Names the snippets and parts without an LLM, also when llm.endpoint is set.' },
        ],
        async run(invocation: Invocation) {
            const [name, ...more] = invocation.args;
            if (more.length > 0) {
                throw new UsageError(`one name at most; got ${invocation.args.join(', ')}.`);
            }
            if (name !== undefined && !isSlug(name)) {
                throw new UsageError(`"${name}" is not a slug. A name is made of lower-case letters and digits, with single dashes between words: order-status.`);
            }
            const project = await projectOf(invocation, databases);
            const taken = name === undefined ? undefined : takenSnippets(project).find(snippet => snippet.name === name);
            if (taken) {
                throw new UsageError(`a snippet is named ${name} already: ${taken.file}. Slugs are unique in a project; give another name.`);
            }
            if (invocation.options.has('empty')) {
                if (name === undefined) {
                    throw new UsageError('--empty needs a name: mig make <name> --empty.');
                }
                const written = write(project, [{ name, parts: [] }], sources);
                invocation.environment.stdout.write(`Wrote ${written[0].shown}\n`);
                return EXIT.done;
            }
            return new Make(project, databases, invocation, sources).run(name);
        },
    };
}

interface Written {
    snippet: GeneratedSnippet;
    /** The file, relative to the project folder, with `/`. */
    shown: string;
}

/** Writes the snippets after the latest one, a minute apart. An existing file is never overwritten. */
function write(project: Project, snippets: GeneratedSnippet[], sources: MakeSources): Written[] {
    const folder = project.folder('migrations');
    fs.mkdirSync(folder, { recursive: true });
    const existing = fs.readdirSync(folder, { recursive: true, encoding: 'utf8' }).map(file => /(\d{8}-\d{4})-[^/\\]*\.migql\.yaml$/.exec(file)?.[1]).filter(stamp => stamp !== undefined);
    const stamps = stampsFor(sources.now(), existing, snippets.length);
    return snippets.map((snippet, index) => {
        const file = path.join(folder, fileName(stamps[index], snippet.name));
        fs.writeFileSync(file, snippetText(snippet, `${stamps[index]}-${snippet.name}`, sources.uid()), { flag: 'wx' });
        return { snippet, shown: slashes(path.relative(project.settings.folder, file)) };
    });
}

class Make {
    private readonly paint;
    private readonly proof: Proof;
    /** The context of a question to the LLM. */
    private readonly context;

    constructor(private readonly project: Project, private readonly databases: DatabaseProvider, private readonly invocation: Invocation, private readonly sources: MakeSources) {
        this.paint = painter(project.color);
        this.proof = new Proof(project, databases, invocation, this.paint, undefined);
        this.context = contextBuilder(project.settings.get<number>('llm.context-length'), text => invocation.environment.stderr.write(`warning: ${text}.\n`));
    }

    async run(name: string | undefined): Promise<number> {
        const { stdout, stderr, stdin } = this.invocation.environment;
        const plan = await planOf(this.project, this.invocation, this.paint);
        if (!plan) {
            return EXIT.problem;
        }
        const baseline = this.baseline();
        if (!baseline) {
            stderr.write(`mig make: there is no baseline. mig make starts from a baseline migrated with the snippets of now; mig baseline will make one.\n`);
            return EXIT.problem;
        }
        const expected = await this.proof.expected();
        if (!expected) {
            return EXIT.problem;
        }
        const reached = await this.proof.reached(baseline, writeScript({ ...plan, fingerprint: expected.fingerprint }));
        if (!reached) {
            return EXIT.problem;
        }
        const asked = !this.invocation.options.has('batch') && stdin?.isTTY === true && stdout.isTTY;
        const questions = asked ? terminalQuestions({ ask: question => stdin.ask(question), print: line => stdout.write(`${line}\n`) }) : BATCH;
        const changes = await changesBetween(expected.model, reached, questions.isRename);
        const generated = changes.filter(change => change.kind !== 'left-to-schema' && change.kind !== 'extension');
        const others = otherLines(changes);
        if (generated.length === 0) {
            stdout.write(`\n${others.map(line => `${line}\n`).join('')}Nothing to generate: the snippets reach schema/.\n`);
            return EXIT.done;
        }
        const parts = await (this.sources.parts ?? partsOf)(generated, questions, expected.model);
        const single = this.invocation.options.has('single-snippet');
        const options = { single, ...(name !== undefined ? { name } : {}) };
        const llm = configuredModel(this.project, this.invocation);
        const named = llm ? await this.named(llm, parts, options, expected.model, plan) : undefined;
        const snippets = named === 'unreachable' || named === undefined ? snippetsOf(parts, { ...options, taken: takenNames(this.project) }) : named;
        // Values cannot be tried while a todo is left, and a server that did not answer is not asked again.
        const asksValues = llm !== undefined && named !== 'unreachable' && !snippets.some(snippet => snippet.parts.some(part => part.todo !== undefined));
        const valued = asksValues ? await this.withValues(llm, snippets, expected.model, plan) : { snippets, lines: [] };
        const written = write(this.project, valued.snippets, this.sources);
        stdout.write(`\n${this.report(written, [...others, ...valued.lines], typeof named !== 'object' && !single && name === undefined)}`);
        const todos = written.flatMap(each => each.snippet.parts.filter(part => part.todo !== undefined).map(part => ({ file: each.shown, part })));
        if (todos.length > 0) {
            stdout.write(`\n${count(todos.length, 'todo part')}:\n${todos.map(({ file, part }) => `  ${file}, part ${part.name}: ${part.todo}\n`).join('')}` +
                '  The migration script cannot be built until every todo is resolved.\n');
            return EXIT.problem;
        }
        const checked = await this.check(baseline, expected.model);
        if (checked === 'failed') {
            stdout.write('\nThe new snippets fail on the baseline. Correct them, then run mig test.\n');
            return EXIT.problem;
        }
        if (checked === 'different') {
            return EXIT.tool;
        }
        stdout.write('\nRun "mig test" to prove the new snippets with data.\n');
        return EXIT.done;
    }

    /**
     * The snippets as an LLM groups, names and describes them, or nothing when it answers wrong. Then the snippets of
     * M6.1 are written, with a warning. The same when the LLM itself fails, which is told apart.
     */
    private async named(llm: LanguageModel, parts: GeneratedPart[], options: { single: boolean, name?: string }, expected: SchemaModel, plan: Plan):
        Promise<GeneratedSnippet[] | 'unreachable' | undefined> {
        const { stderr } = this.invocation.environment;
        const tables = [...new Set(parts.map(part => part.owner))];
        const naming = { ...options, taken: takenNames(this.project), context: this.context(expected, tables, { writing: [], earlier: earlierDescriptions(plan.snippets, tables) }) };
        let answer: string;
        try {
            answer = await llm.ask(NAMING_SYSTEM, namingQuestion(parts, naming));
        } catch (error) {
            if (!(error instanceof LlmFailed)) {
                throw error;
            }
            stderr.write(`warning: the LLM did not help: ${error.message.replace(/\.$/, '')}. The snippets are named by MIG-Ace.\n`);
            return 'unreachable';
        }
        const result = namedSnippets(answer, parts, naming);
        if ('wrong' in result) {
            stderr.write(`warning: the answer of the LLM is not used: ${result.wrong}. The snippets are named by MIG-Ace.\n`);
            return undefined;
        }
        result.warnings.forEach(warning => stderr.write(`warning: ${warning}.\n`));
        return result.snippets;
    }

    /**
     * The snippets with the values of an LLM in their test data entries: one question for each snippet, and every row
     * with values tried in a database before it is kept. Without an answer, the entries stay as M6.1 writes them.
     */
    private async withValues(llm: LanguageModel, snippets: GeneratedSnippet[], expected: SchemaModel, plan: Plan): Promise<{ snippets: GeneratedSnippet[], lines: string[] }> {
        const { stderr } = this.invocation.environment;
        // Only a doc of the LLM: a doc of MIG-Ace may hold a value that the author gave.
        const writing = snippets.flatMap(snippet => (snippet.doc !== undefined ? [snippet.doc] : []));
        let leftOut = 0;
        let wanted = 0;
        const answered: GeneratedSnippet[] = [];
        for (const snippet of snippets) {
            const asked = askedEntries(testEntries(snippet), expected);
            const tables = [...new Set(asked.filter(each => each.columns.length > 0).map(each => each.entry.table))];
            const question = testDataQuestion(asked, this.context(expected, tables, { writing, earlier: earlierDescriptions(plan.snippets, tables) }));
            if (question === undefined) {
                answered.push(snippet);
                continue;
            }
            wanted += asked.reduce((sum, each) => sum + each.columns.length, 0);
            let answer: string;
            try {
                answer = await llm.ask(TEST_DATA_SYSTEM, question);
            } catch (error) {
                if (!(error instanceof LlmFailed)) {
                    throw error;
                }
                stderr.write(`warning: the LLM did not help: ${error.message.replace(/\.$/, '')}. The test data is written without values.\n`);
                return { snippets, lines: [] };
            }
            const result = entriesWithValues(answer, asked);
            if ('wrong' in result) {
                stderr.write(`warning: the answer of the LLM for the test data of ${snippet.name} is not used: ${result.wrong}.\n`);
                answered.push(snippet);
                continue;
            }
            leftOut += result.leftOut;
            answered.push({ ...snippet, entries: result.entries });
        }
        const tried = await this.tried(answered);
        const rows = tried.flatMap(snippet => snippet.entries ?? []).flatMap(entry => (entry.row ? [entry.row] : []));
        const all = tried.reduce((sum, snippet) => sum + testEntries(snippet).length, 0);
        const kept = rows.reduce((sum, row) => sum + row.length, 0);
        return { snippets: tried, lines: [`Test data: values of the LLM in ${rows.length} of ${count(all, 'row')}, ${kept} of ${count(wanted, 'value')}${leftOut > 0 ? `; ${count(leftOut, 'value')} of its answer left out` : ''}.`] };
    }

    /**
     * Inserts every row that has values into the schema A with generated rows in every table, as the proof inserts a
     * test row. A row that PostgreSQL refuses loses its values, with a warning.
     */
    private async tried(snippets: GeneratedSnippet[]): Promise<GeneratedSnippet[]> {
        if (!snippets.some(snippet => snippet.entries?.some(entry => entry.row !== undefined))) {
            return snippets;
        }
        const { stderr } = this.invocation.environment;
        const built = await expectedSchema(this.project, this.databases);
        try {
            const writer = rowWriter(built.database, this.project.settings.get<string>('postgresql.schema'));
            const refused = async (insert: () => Promise<unknown>): Promise<string | undefined> => {
                try {
                    await insert();
                    return undefined;
                } catch (error) {
                    if (!(error instanceof RowRefused)) {
                        throw error;
                    }
                    return error.message;
                }
            };
            const order = insertOrder(built.model!);
            const tables = 'ring' in order ? [] : order.tables;
            // The rows that a foreign key of a tried row can point to. One that is refused is missed by the rows that need it.
            for (const table of tables) {
                for (const row of generatedRows(table, tables)) {
                    await refused(() => writer.insert(row));
                }
            }
            const result: GeneratedSnippet[] = [];
            for (const snippet of snippets) {
                const entries = [];
                for (const entry of snippet.entries ?? []) {
                    const message = entry.row === undefined ? undefined
                        : await refused(() => writer.insert({ table: entry.table, fill: entry.fill, values: Object.fromEntries(entry.row!.map(([column, literal]) => [column, { sql: literal }])) }));
                    if (message !== undefined) {
                        stderr.write(`warning: the values of the LLM for a row of ${entry.table} (fill: ${entry.fill}) in ${snippet.name} are not used: ${message.replace(/\.$/, '')}.\n`);
                    }
                    entries.push(message === undefined ? entry : { table: entry.table, fill: entry.fill });
                }
                result.push(snippet.entries ? { ...snippet, entries } : snippet);
            }
            return result;
        } finally {
            await built.database.close();
        }
    }

    /** The baseline of `--from`, or the last one in the order of `mig test`. */
    private baseline(): Baseline | undefined {
        const baselines = findBaselines(this.project);
        const from = this.invocation.options.get('from') as string | undefined;
        if (from === undefined) {
            return baselines.at(-1);
        }
        const chosen = baselines.find(baseline => baseline.name === from);
        if (!chosen) {
            throw new UsageError(`there is no baseline "${from}". The baselines: ${baselines.map(baseline => baseline.name).join(', ')}.`);
        }
        return chosen;
    }

    private report(written: Written[], others: string[], perTable: boolean): string {
        const removed = written.flatMap(each => each.snippet.parts.flatMap(part => (part.unconfirmed ? [part.unconfirmed] : [])));
        return [
            `Wrote ${count(written.length, 'snippet')}${perTable ? ', one per table' : ''}:`,
            ...written.flatMap(each => [
                `  ${each.shown}`,
                ...(each.snippet.doc !== undefined ? [`    "${each.snippet.doc}"`] : []),
                ...each.snippet.parts.flatMap(part => [
                    `    ${part.sign} ${part.name}${'native' in part.body ? ' (native)' : ''}${part.todo !== undefined ? ' (todo)' : ''}`,
                    ...(part.dropsData ? ['      ! drops data'] : []),
                ]),
            ]),
            ...(others.length > 0 ? ['', ...others] : []),
            ...(perTable ? ['', 'Tip: "mig make --single-snippet" writes all changes into one snippet.'] : []),
            ...(removed.length > 0 ? ['', `Removed without confirmation: ${removed.join(', ')}.`] : []),
            '',
        ].join('\n');
    }

    /**
     * Migrates the baseline again, now with the new snippets, and compares with A. A difference is a defect of MIG-Ace.
     * A part that fails is not: the value that the author gave, or rows that only the author can add, may be missing.
     */
    private async check(baseline: Baseline, expected: SchemaModel): Promise<'reached' | 'failed' | 'different'> {
        this.invocation.environment.stdout.write('\n');
        const plan = await planOf(this.project, this.invocation, this.paint, false);
        if (!plan) {
            this.proof.step('check', 'the new snippets compile', false, ['the written snippets do not compile; this is a defect of MIG-Ace. Please report it.']);
            return 'different';
        }
        const reached = await this.proof.reached(baseline, writeScript({ ...plan, fingerprint: '' }), 'check');
        if (!reached) {
            return 'failed';
        }
        const differences = compare(expected, reached);
        return this.proof.step('check', 'the new snippets reach schema/', differences.length === 0, differences.length === 0 ? [] : [
            `the new snippets leave ${count(differences.length, 'difference')}; this is a defect of MIG-Ace. Please report it. The files stay.`,
            ...differencesText(differences).trimEnd().split('\n').map(line => `  ${line}`),
        ]) ? 'reached' : 'different';
    }
}

/** The snippets that exist: their names without date and time, and their files, relative to the project folder, with `/`. */
function takenSnippets(project: Project): Array<{ name: string, file: string }> {
    const folder = project.folder('migrations');
    return fs.readdirSync(folder, { recursive: true, encoding: 'utf8' }).flatMap(file => {
        const name = /\d{8}-\d{4}-([^/\\]*)\.migql\.yaml$/.exec(file)?.[1];
        return name === undefined ? [] : [{ name, file: slashes(path.relative(project.settings.folder, path.join(folder, file))) }];
    }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

const takenNames = (project: Project) => takenSnippets(project).map(snippet => snippet.name);

/** The differences that are no snippet: objects that come from schema/, and extensions that an administrator creates. */
export function otherLines(changes: Change[]): string[] {
    const left = changes.flatMap(change => (change.kind === 'left-to-schema' ? [change.what] : []));
    const extensions = changes.flatMap(change => (change.kind === 'extension' ? [change.name] : []));
    return [
        ...(left.length > 0 ? [`Left to schema/: ${left.join(', ')}.`] : []),
        ...(extensions.length > 0 ? [`An administrator creates it: extension ${extensions.join(', extension ')}.`] : []),
    ];
}
