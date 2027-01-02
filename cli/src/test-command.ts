import { beforeTheUpgrade, belowTheRows, fedKeys } from './sequence-behind-the-rows.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { compare, type Database, type DatabaseProvider, differencesText, type Plan, type SchemaModel } from '@openbrod/migace-core';
import { readText, statementsOf } from '@openbrod/migace-migql';
import { applied, copyLine, dryRunBefore, type DryRunBefore, type WrittenRow, hasLedger, loadStatements, mergeNotCompared, psqlCommand, readModel, readNotCompared, runOn, runWithTestData, secondRun, StatementFailed, withoutRestrict, writeScript, type NotCompared, type RunResult } from '@openbrod/migace-postgresql';
import { type Command, EXIT, type Invocation } from './command.js';
import { testRowsBehind } from './test-rows-behind.js';
import { REVISION } from './script-about.js';
import { type FixedInsert, fixedInserts, missingRowsText } from './rows-of-a-new-database.js';
import { count, expectedSchema, failureText, notComparedLines, OUTPUT, planOf, slashes, writeFile, writeScriptFiles } from './compile-command.js';
import { UsageError } from './errors.js';
import { haOf, rangeWarning } from './ha.js';
import { proveRollingUpgrades } from './ha-proof.js';
import { proveBrokenInstallations, proveFromReleases } from './release-proof.js';
import { type Painter, painter } from './paint.js';
import { dumpName, startOf, stepAt, stepAtRelease, stepWith, withProjectsAt } from './path.js';
import { type Project, PROJECT_OPTIONS, projectOf } from './project.js';
import { releasesOf } from './released.js';

type RunFailure = NonNullable<RunResult['failure']> & { hint?: string };

const DUMP_HINT = 'Write the dump with: pg_dump --inserts --no-owner --no-privileges';

/**
 * `mig test`: the proof loop. It builds the expected schema A, migrates every baseline and compares it with A,
 * runs the script a second time, and installs on an empty database. Every database is one of the provider.
 */
export function testCommand(databases: DatabaseProvider, plays: ProofPlays = PLAYS): Command {
    return {
        name: 'test',
        summary: 'Proves the migrations of the project: baselines, migration, comparison, install.',
        usage: 'mig test',
        options: [
            ...PROJECT_OPTIONS,
            { name: 'from', value: 'name', description: 'Proves this one baseline, besides the expected schema and the install.' },
            { ...OUTPUT, description: `The file to which the proven script is written, with its fingerprint file next to it. ${OUTPUT.description.split('. ')[1]}` },
            REVISION,
            { name: 'dump', value: 'folder', description: 'Writes every database of the proof, as it is at the end, as a dump into the folder.' },
            { name: 'path', value: 'releases', description: 'Replays one upgrade path: each release, from the release files, in the given order, then the working tree. Releases with commas between them; a name that is no release is a git revision.' },
        ],
        async run(invocation: Invocation) {
            const project = await projectOf(invocation, databases);
            const paint = painter(project.color);
            const dumps = invocation.options.get('dump') as string | undefined;
            const proof = new Proof(project, databases, invocation, paint, dumps ? path.resolve(invocation.environment.cwd, dumps) : undefined, plays);
            const revisions = invocation.options.get('path') as string | undefined;
            if (revisions !== undefined) {
                return await replay(revisions, project, proof, databases, invocation, paint) ? EXIT.done : EXIT.problem;
            }
            // The proof stops at an edit of a released snippet that gives no reason.
            const plan = await planOf(project, invocation, paint, true, 'error');
            if (!plan) {
                return EXIT.problem;
            }
            const ha = haOf(project);
            invocation.environment.stderr.write(rangeWarning(project, ha) ?? '');
            let baselines = findBaselines(project);
            if (plan.snippets.length > 0 && baselines.length === 0) {
                invocation.environment.stderr.write(`mig test: the migrations are not proven: there is no baseline. A baseline is a dump of a database of an earlier release, ` +
                    `with its ledger, in a folder of its own in ${project.settings.get<string>('baselines')}/: ${project.settings.get<string>('baselines')}/<name>/<file>.sql. ` +
                    'mig baseline will make one.\n');
                return EXIT.problem;
            }
            const from = invocation.options.get('from') as string | undefined;
            if (from !== undefined) {
                if (!baselines.some(baseline => baseline.name === from)) {
                    throw new UsageError(`there is no baseline "${from}". The baselines: ${baselines.map(baseline => baseline.name).join(', ')}.`);
                }
                baselines = baselines.filter(baseline => baseline.name === from);
            }
            proof.rowsOfParts = fixedInserts(plan);
            const expected = await proof.expected();
            if (!expected) {
                proof.end(baselines.length);
                return EXIT.problem;
            }
            const script = writeScript(plan);
            writeScriptFiles(script, project, invocation, plan);
            const proven: Baseline[] = [];
            for (const baseline of baselines) {
                if (await proof.baseline(baseline, script, plan, expected.model)) {
                    proven.push(baseline);
                }
            }
            // Only from a baseline whose own upgrade passed: what fails there would fail here again, and be reported twice.
            // A walk of a rolling upgrade starts at a release too, and goes through the phases: that release is proven there.
            await proveFromReleases({ proof, project, databases, baselines: proven, plan, script, expected: expected.model, covered: new Set(ha ? ha.range.map(file => file.release) : []) });
            await proveBrokenInstallations({ proof, project, databases, baselines: proven, plan, script, expected: expected.model });
            if (ha) {
                await proveRollingUpgrades({ proof, project, databases, ha, baselines, plan, script, expected: expected.model });
            }
            await proof.install(script, expected.model);
            // A project that starts with its schema alone has no baseline yet: then no release of the range gets a walk.
            if (ha && ha.range.length > 0 && baselines.length === 0) {
                proof.note('note: no walk of a rolling upgrade was made: the project has no baseline of the dumps, and every walk starts at one. mig baseline <name> makes it.');
            }
            return proof.end(baselines.length) ? EXIT.done : EXIT.problem;
        },
    };
}

/**
 * `mig test --path`: one upgrade path, replayed. The baseline is loaded once. For a release, the snippets run as the
 * release files have them, and the views, functions, procedures and triggers become those of the release; no git is
 * asked. A name that is no release is a git revision: the script of the project at the revision runs and is compared
 * with the `schema/` of the revision. Then comes the script of the working tree, which is also run a second time.
 * An install on an empty database is no part of a path.
 */
async function replay(written: string, project: Project, proof: Proof, databases: DatabaseProvider, invocation: Invocation, paint: Painter): Promise<boolean> {
    const names = written.split(',').map(name => name.trim());
    if (names.some(name => name === '')) {
        throw new UsageError('--path takes one release or several with commas between them: --path 1.2.0,1.3.0.');
    }
    const baseline = startOf(project, invocation.options.get('from') as string | undefined,
        'there is no baseline to start the path from. A baseline is a dump of a database of an earlier release; mig baseline makes one.');
    const steps = names.length + 1;
    const { stdout } = invocation.environment;
    const releases = releasesOf(project);
    const released = new Set(releases.files.map(file => file.release));
    // Only for a name that is no release is the history of git read.
    return await withProjectsAt(names.filter(name => !released.has(name)), project, invocation, databases, async projects => {
        // The working tree is no history: the guard of released snippets stops the proof there, before the first step.
        const plan = await planOf(project, invocation, paint, true, 'error');
        if (!plan) {
            return false;
        }
        const database = await databases.create();
        const failed = (step: number, name: string) => {
            proof.notes();
            stdout.write(`\n${paint('error', 'Not proven')}: the path failed at step ${step} of ${steps}, ${name}.\n`);
            return false;
        };
        try {
            if (!await proof.load(database, baseline)) {
                stdout.write(`\n${paint('error', 'Not proven')}: the baseline ${baseline.name} could not be loaded.\n`);
                return false;
            }
            for (const [index, name] of names.entries()) {
                const place = { step: index + 1, steps };
                const at = projects.find(each => each.revision.name === name);
                const stepped = at ? await stepAt(proof, database, at, paint, place) : await stepAtRelease(proof, database, project, releases, name, place);
                await proof.dump(database, dumpName(index + 1, name));
                if (!stepped?.covered) {
                    return failed(index + 1, name);
                }
            }
            const expected = await proof.expected(project, { label: 'tree', text: `step ${steps} of ${steps}: the working tree` });
            const last = expected && await stepWith(proof, database, 'tree', plan, expected, project,
                { expected: `${project.settings.get<string>('schema')}/`, step: steps, project: 'the working tree', newer: 'the working tree' });
            const proven = last && await proof.again(database, 'tree', last.script, last.model) && last.covered;
            await proof.dump(database, dumpName(steps, 'tree'));
            if (!proven) {
                return failed(steps, 'the working tree');
            }
            writeScriptFiles(last.script, project, invocation, plan);
            proof.notes();
            stdout.write(`\n${paint('ok', 'Proven')} on the path ${[baseline.name, ...names, 'working tree'].join(', ')}.\n`);
            return true;
        } finally {
            await database.close();
        }
    });
}

/** The states of a snippet in a ledger that say: this database has run it, or was installed with it. */
export const RUN_STATES = ['done', 'included', 'skipped'];

/** The snippets that the ledger of a database records, with their state. */
export async function ledgerSnippets(database: Database, schema: string, prefix: string): Promise<Array<{ uid: string, name: string, state: string }>> {
    const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;
    return (await database.query(`select uid, name, state from ${quoted(schema)}.${quoted(`${prefix}snippet`)} order by name`))
        .map(row => ({ uid: String(row.uid), name: String(row.name), state: String(row.state) }));
}

export interface Baseline {
    name: string;
    /** The .sql files of the baseline, in the order of their names. */
    files: string[];
}

/** Every folder directly in the folder of baselines is a baseline, in the order of the names, by characters. */
export function findBaselines(project: Project): Baseline[] {
    const folder = path.join(project.settings.folder, project.settings.get<string>('baselines'));
    if (!fs.existsSync(folder)) {
        return [];
    }
    const shown = (name: string) => slashes(path.relative(project.settings.folder, path.join(folder, name)));
    return fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).map(entry => {
        if (!entry.isDirectory()) {
            throw new UsageError(`${shown(entry.name)} is not in a folder. Every baseline is a folder of its own in ${shown('')}/.`);
        }
        const files = fs.readdirSync(path.join(folder, entry.name)).filter(file => file.endsWith('.sql')).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        if (files.length === 0) {
            throw new UsageError(`${shown(entry.name)}/ has no .sql file.`);
        }
        return { name: entry.name, files: files.map(file => path.join(folder, entry.name, file)) };
    });
}

const walksText = (walks: number) => (walks === 1 ? '1 walk of a rolling upgrade' : `${walks} walks of rolling upgrades`);

/** The width of the text of a step in the report, so that the results stand in one column. */
const TEXT_WIDTH = 48;

/** What a proof plays besides the run itself. A test gives its own. */
export interface ProofPlays {
    /** The dry run of a script before the run of an upgrade. */
    dryRunBefore: typeof dryRunBefore;
}

const PLAYS: ProofPlays = { dryRunBefore };

/** The steps of one proof and its report: one line per step, the details of a failed step below its line. */
export class Proof {
    private failedBaselines = 0;
    /** The releases from which the upgrade to the working tree failed. */
    private readonly failedReleases: string[] = [];
    /** The parts at which a broken installation could not be upgraded to the working tree. */
    private readonly failedBroken: string[] = [];
    private installFailed = false;
    private walks = 0;
    private failedWalks = 0;
    /** The objects of every schema that was read, of a kind that the comparison does not see. */
    private notCompared: NotCompared[] = [];
    /** The tables that a part of the plan fills with rows of fixed values: the proof of the working tree asks whether a new database has rows there. */
    rowsOfParts: FixedInsert[] = [];
    /** The columns that each snippet had when an upgrade of this proof wrote its test rows, by the `uid` of the snippet. A walk reads them. */
    readonly columnsOfSnippets = new Map<string, Set<string>>();
    private readonly schema: string;
    private readonly prefix: string;

    constructor(private readonly project: Project, private readonly databases: DatabaseProvider, private readonly invocation: Invocation,
        private readonly paint: Painter, private readonly dumps: string | undefined, private readonly plays: ProofPlays = PLAYS) {
        this.schema = project.settings.get('postgresql.schema');
        this.prefix = project.settings.get('ledger.prefix');
    }

    /**
     * The expected schema A: `schema/` of a project, built on an empty database. `step` is the label and the text of
     * its line, for a project at a revision; without it the line is that of the working tree.
     */
    async expected(project: Project = this.project, step?: { label: string, text: string }, dump = 'expected'): Promise<{ model: SchemaModel } | undefined> {
        const built = await expectedSchema(project, this.databases);
        const label = step?.label ?? 'schema A';
        const text = step?.text ?? `built from ${project.settings.get<string>('schema')}/`;
        try {
            if (built.failure) {
                this.passedExpected = false;
                this.line(label, text, false, failureText(built.failure, this.paint).trimEnd().split('\n'));
                return undefined;
            }
            this.line(label, text, true);
            this.notCompared = mergeNotCompared([this.notCompared, built.notCompared]);
            if (!step) {
                await this.dump(built.database, dump);
                // The comparison of A and B looks at no row: a table that a part fills and that schema/ leaves empty is said here.
                for (const insert of this.rowsOfParts) {
                    const table = `"${this.schema.replace(/"/g, '""')}"."${insert.table.replace(/"/g, '""')}"`;
                    const [there] = await built.database.query('select to_regclass($1) is not null as there', [table]);
                    if (there.there === true && (await built.database.query(`select 1 from ${table} limit 1`)).length === 0) {
                        this.invocation.environment.stderr.write(`${missingRowsText(insert, project.settings.get<string>('schema').replace(/\/$/, ''))}\n`);
                    }
                }
            }
            return built;
        } finally {
            await built.database.close();
        }
    }

    /** The proof of one baseline. The result is whether it passed. */
    async baseline(baseline: Baseline, script: string, plan: Plan, expected: SchemaModel): Promise<boolean> {
        const database = await this.databases.create();
        try {
            const proven = await this.load(database, baseline)
                && await this.archiveIsRun(database, baseline, plan)
                && await this.migrate(database, baseline.name, script, expected, 'migrated', 'B', `baseline ${baseline.name} after the migration`, plan);
            await this.dump(database, baseline.name);
            this.failedBaselines += proven ? 0 : 1;
            return proven;
        } finally {
            await database.close();
        }
    }

    async install(script: string, expected: SchemaModel): Promise<void> {
        const database = await this.databases.create();
        try {
            await database.send(`create schema if not exists "${this.schema.replace(/"/g, '""')}"`);
            this.installFailed = !await this.migrate(database, 'install', script, expected, 'installed', 'installed', 'the install on an empty database', undefined);
            await this.dump(database, 'install');
        } finally {
            await database.close();
        }
    }

    /**
     * The schema that a baseline reaches with the script, without test data: B of `mig make`. Nothing when a step
     * failed; its report is written. The objects of `schema/` come after the snippets and are not compared as tables
     * are: when they cannot be installed, because a snippet is still missing, B is read all the same, with a note.
     */
    async reached(baseline: Baseline, script: string, label = baseline.name): Promise<SchemaModel | undefined> {
        const database = await this.databases.create();
        try {
            if (!await this.load(database, baseline)) {
                return undefined;
            }
            const run = await runOn(database, script, this.schema, this.prefix);
            const objects = run.failure?.label.startsWith('objects, ') === true;
            if (run.failure && !objects) {
                this.stopped(label, 'migrated', run.failure, baseline.name);
                return undefined;
            }
            const done = await applied(database, this.schema, this.prefix);
            this.line(label, `migrated: ${count(done.snippets, 'snippet')}, ${count(done.parts, 'part')}`, true, [], objects
                ? [`note: the objects of schema/ could not be installed: ${run.failure!.label}: ${run.failure!.message}. They are left to schema/.`] : []);
            return await readModel(database, this.schema, this.prefix);
        } finally {
            await database.close();
        }
    }

    /** Writes the line of a step that passed or failed, for a command that reports its own steps. */
    step(label: string, text: string, passed: boolean, details: string[] = [], notes: string[] = []): boolean {
        return this.line(label, text, passed, details, notes);
    }

    /** A note of the report that belongs to no step. */
    note(text: string): void {
        this.invocation.environment.stdout.write(`${text}\n`);
    }

    /** Counts an upgrade from a release, which has reported its own steps. */
    released(release: string, passed: boolean): void {
        if (!passed && !this.failedReleases.includes(release)) {
            this.failedReleases.push(release);
        }
    }

    /** Counts the upgrade of an installation that is broken at a part, which has reported its own steps. */
    broken(where: string, passed: boolean): void {
        if (!passed && !this.failedBroken.includes(where)) {
            this.failedBroken.push(where);
        }
    }

    /** Counts a walk of the proof of a rolling upgrade, which has reported its own steps. */
    walked(passed: boolean): void {
        this.walks += 1;
        this.failedWalks += passed ? 0 : 1;
    }

    /** The last line. True when every step passed. */
    end(baselines: number): boolean {
        const { stdout } = this.invocation.environment;
        const reasons = [
            ...(this.failedBaselines > 0 ? [`${this.failedBaselines} of ${count(baselines, 'baseline')} failed`] : []),
            ...(this.failedReleases.length === 1 ? [`the upgrade from the release ${this.failedReleases[0]} failed`] : []),
            ...(this.failedReleases.length > 1 ? [`the upgrades from the releases ${this.failedReleases.join(', ')} failed`] : []),
            ...(this.failedBroken.length > 0 ? [`the upgrade${this.failedBroken.length === 1 ? '' : 's'} of a database that is broken at ${this.failedBroken.join(' and at ')} failed`] : []),
            ...(this.failedWalks > 0 ? [`${this.failedWalks} of ${walksText(this.walks)} failed`] : []),
            ...(this.installFailed ? ['the install failed'] : []),
        ];
        this.notes();
        if (reasons.length === 0 && this.passedExpected) {
            stdout.write(`\n${this.paint('ok', 'Proven')} with ${count(baselines, 'baseline')}${this.walks > 0 ? ` and ${walksText(this.walks)}` : ''}.\n`);
            return true;
        }
        stdout.write(`\n${this.paint('error', 'Not proven')}: ${reasons.length > 0 ? reasons.join(', and ') : 'the expected schema could not be built'}.\n`);
        return false;
    }

    /** The notes of what the comparison did not read, before the last line of a report. */
    notes(): void {
        if (this.notCompared.length > 0) {
            this.invocation.environment.stdout.write(`\n${notComparedLines(this.notCompared).join('\n')}\n`);
        }
    }

    private passedExpected = true;

    /**
     * An archived snippet is no longer in the script, so the proof cannot run it: the baseline must record it as run.
     * A snippet in the archive that the baseline has not run is a failure, with the two ways out.
     */
    private async archiveIsRun(database: Database, baseline: Baseline, plan: Plan): Promise<boolean> {
        const ran = new Set((await ledgerSnippets(database, this.schema, this.prefix)).filter(each => RUN_STATES.includes(each.state)).map(each => each.uid));
        const missing = (plan.archived ?? []).filter(each => !ran.has(each.uid));
        return missing.length === 0 || this.line(baseline.name, `archive: ${count(missing.length, 'snippet')} that the baseline has not run`, false, missing.flatMap(each => [
            `✗ the archived snippet ${each.name} is not recorded as run by the baseline ${baseline.name}.`,
            `  The proof cannot run it, and no database is known to have it. Move it back to ${this.project.settings.get<string>('migrations')}/, or move the baseline.`,
        ]));
    }

    /** Loads the files of a baseline into a database, and reports it. With a label of its own, a load that passed has no line: it is a step of something larger. */
    async load(database: Database, baseline: Baseline, label?: string): Promise<boolean> {
        const folder = `${slashes(path.relative(this.project.settings.folder, path.dirname(baseline.files[0])))}/`;
        const report = (text: string, passed: boolean, details: string[] = []) => (passed && label !== undefined) || this.line(label ?? baseline.name, text, passed, details);
        for (const file of baseline.files) {
            const shown = slashes(path.relative(this.project.settings.folder, file));
            const text = withoutRestrict(readText(file, shown));
            const copy = copyLine(text);
            if (copy !== undefined) {
                return report(`loaded from ${folder}`, false, [`${shown}:${copy}: COPY … FROM stdin cannot be loaded. ${DUMP_HINT}`]);
            }
            const command = psqlCommand(text);
            if (command) {
                return report(`loaded from ${folder}`, false, [`${shown}:${command.line}: ${command.command} is a command of psql, which cannot be loaded. ${DUMP_HINT}`]);
            }
            try {
                await loadStatements(database, statementsOf(text).map(statement => ({ ...statement, file: shown })));
            } catch (error) {
                if (error instanceof StatementFailed) {
                    const role = /role ".*" does not exist/.test(error.message) ? [`  ${DUMP_HINT}`] : [];
                    return report(`loaded from ${folder}`, false, [`${shown}:${error.statement.line}: ${error.message}`, ...role]);
                }
                return report(`loaded from ${folder}`, false, [`${shown}:${(error as Error).message.replace(/^(\d+): /, '$1: PostgreSQL cannot read this file: ')}`]);
            }
        }
        if (!await hasLedger(database, this.schema, this.prefix)) {
            return report(`loaded from ${folder}`, false,
                [`baseline ${baseline.name} has no ledger in the schema ${this.schema} with the prefix ${this.prefix}. A baseline must have its ledger; mig baseline makes one.`]);
        }
        return report(`loaded from ${folder}`, true);
    }

    /** Runs the script, with the test data of the plan on a baseline, compares the result with A, and runs the script a second time. */
    private async migrate(database: Database, label: string, script: string, expected: SchemaModel, verb: string, side: string, actual: string,
        plan: Plan | undefined): Promise<boolean> {
        const advanced = await this.advance(database, label, script, expected, plan, { verb, side, actual });
        return advanced !== undefined && await this.again(database, label, script, advanced.model) && advanced.covered;
    }

    /**
     * Runs the script on a database, with the test data of the plan where one is given, and compares the result with A,
     * where there is an A: the state of a release has no `schema/` to compare with.
     * Nothing when the run or the comparison failed. `covered` is false when a test row is missing: that fails the proof,
     * and the steps after it are still reported.
     */
    async advance(database: Database, label: string, script: string, expected: SchemaModel | undefined, plan: Plan | undefined,
        texts: { verb: string, side: string, actual: string, expected?: string, where?: string, coverage?: 'asked before' }, project: Project = this.project):
        Promise<{ model: SchemaModel, covered: boolean } | undefined> {
        const schema = project.settings.get<string>('postgresql.schema');
        const prefix = project.settings.get<string>('ledger.prefix');
        // An upgrade is what a host sees a dry run of first. An install on an empty database has none: its dry run is refused.
        const dry = await hasLedger(database, schema, prefix) ? await this.plays.dryRunBefore(database, script, schema, prefix) : undefined;
        // An install has no rows from before. Elsewhere the keys of the tables that a sequence of schema/ feeds are asked now, for the comparison at the end.
        const fed = expected && dry ? fedKeys(expected) : [];
        const before = fed.length > 0 ? await beforeTheUpgrade(database, schema, fed) : undefined;
        const run = plan ? await runWithTestData(database, script, plan, schema, prefix) : { ...await runOn(database, script, schema, prefix), tables: [], notes: [], coverage: [], columns: new Map<string, Set<string>>(), written: [] };
        // The first upgrade that wrote the rows of a snippet says which columns the snippet had.
        run.columns.forEach((columns, uid) => this.columnsOfSnippets.has(uid) || this.columnsOfSnippets.set(uid, columns));
        const notes = run.notices.filter(notice => /^Left alone, not installed by MIG-Ace|It is not in schema\/ and does not come back/.test(notice)).map(notice => `  note: ${notice}`);
        if (run.failure) {
            // The rows that this upgrade wrote on its way: a part that fails at one of them says nothing of that by itself.
            return this.stopped(label, texts.verb, run.failure, label, texts.where, 'written' in run ? run.written : []) || undefined;
        }
        if (!await this.agrees(label, dry, plan !== undefined)) {
            return undefined;
        }
        const done = await applied(database, schema, prefix);
        this.line(label, label === 'install' ? 'installed on an empty database' : `${texts.verb}: ${count(done.snippets, 'snippet')}, ${count(done.parts, 'part')}`, true, [], notes);
        // A missing test row fails the baseline; the comparison and the second run are still reported.
        // The coverage rule was asked where every snippet ran whole. A database on which a snippet ran in part lacks the rows of that snippet.
        const uncovered = texts.coverage === 'asked before' ? [] : run.coverage;
        const covered = !plan || this.line(label, `test data: ${run.tables.length > 0 ? run.tables.join(', ') : 'no rows'}`, uncovered.length === 0,
            uncovered.flatMap(problem => problem.split('\n').map((line, index) => (index === 0 ? `✗ ${line}` : line))), run.notes.map(note => `  note: ${note}`));
        const model = await readModel(database, schema, prefix);
        if (!expected) {
            return { model, covered };
        }
        this.notCompared = mergeNotCompared([this.notCompared, await readNotCompared(database, schema, prefix)]);
        const differences = compare(expected, model);
        if (differences.length > 0) {
            this.line(label, `compared: ${count(differences.length, 'difference')}`, false, [
                `A and ${texts.side} differ`,
                `  expected: ${texts.expected ?? `${project.settings.get<string>('schema')}/`}; actual: ${texts.actual}`,
                ...differencesText(differences).trimEnd().split('\n').map(line => `  ${line}`),
            ]);
            return undefined;
        }
        this.line(label, `compared: A = ${texts.side}`, true);
        const below = before ? await belowTheRows(database, schema, fed, before) : [];
        if (below.length > 0) {
            this.line(label, `sequences: ${count(below.length, 'sequence')} below the rows`, false, below.flat());
            return undefined;
        }
        return { model, covered };
    }

    /**
     * Holds the dry run that was played before a run against that run. Nothing is said where the two agree. With
     * `rowsOnTheWay` the run inserted test rows between its parts, so a condition can have got another answer.
     */
    async agrees(label: string, dry: DryRunBefore | undefined, rowsOnTheWay: boolean): Promise<boolean> {
        const problems = dry ? await dry.problems({ rowsOnTheWay }) : [];
        return problems.length === 0 || this.line(label, 'dry run: differs from the run', false, [
            ...problems.map((problem, index) => (index === 0 ? problem : `✗ ${problem}`)),
            '  A host sees the dry run before every upgrade, as `status` and as --dry-run. This is a defect of MIG-Ace. Please report it.',
        ]);
    }

    /** The dry run of a script before a phase of a walk, to hold against the phase with `agrees`. */
    dryRun(database: Database, script: string, phase: 'start' | 'finish', project: Project = this.project): Promise<DryRunBefore> {
        return this.plays.dryRunBefore(database, script, project.settings.get<string>('postgresql.schema'), project.settings.get<string>('ledger.prefix'), { phase });
    }

    /** Runs the script a second time, which must do nothing. */
    async again(database: Database, label: string, script: string, model: SchemaModel, project: Project = this.project): Promise<boolean> {
        const schema = project.settings.get<string>('postgresql.schema');
        const prefix = project.settings.get<string>('ledger.prefix');
        const second = await secondRun(database, script, schema, prefix);
        const changed = compare(model, await readModel(database, schema, prefix));
        if (second.failure || second.steps.length > 0 || second.objects.length > 0 || changed.length > 0) {
            return this.line(label, 'run again: did something', false, [
                'the second run did something; a script must be repeatable',
                ...second.steps.map(step => `  ${step}`),
                ...second.objects.map(object => `  ${object}`),
                ...(second.failure ? [`  ${second.failure.label}: ${second.failure.message}`] : []),
                ...differencesText(changed).trimEnd().split('\n').filter(line => line.length > 0).map(line => `  ${line}`),
            ]);
        }
        return this.line(label, 'run again: nothing left to do', true);
    }

    /** The report of a part that failed: the part, its statement, and the error of PostgreSQL. */
    stopped(label: string, verb: string, failure: RunFailure, baseline = label, place?: string, written: WrittenRow[] = []): false {
        const where = place ?? (label === 'install' ? 'on an empty database' : `on baseline ${baseline}`);
        return this.line(label, `${verb}: stopped`, false, [
            `${failure.label} failed ${where}`,
            ...(failure.statement ?? '').split('\n').filter(line => line.length > 0).map(line => `  ${line}`),
            `  ERROR: ${failure.message}`,
            ...('hint' in failure && failure.hint ? [`  ${failure.hint}`] : []),
            // A walk writes test rows before its phases: a statement that fails at one of them says nothing of that by itself.
            ...testRowsBehind(failure, written).map(line => `  ${line}`),
        ]) as false;
    }

    /** Writes the database as a dump into the folder of the dumps, where one was asked for. */
    async dump(database: Database, name: string): Promise<void> {
        if (this.dumps) {
            writeFile(path.join(this.dumps, `${name}.sql`), await database.dump());
        }
    }

    /** Writes the line of a step and the details below it. The result is whether the step passed. */
    private line(label: string, text: string, passed: boolean, details: string[] = [], notes: string[] = []): boolean {
        const status = passed ? this.paint('ok', 'ok') : this.paint('error', 'FAILED');
        // The result stays in its column: a longer text is cut there and written in full below.
        const cut = text.length > TEXT_WIDTH;
        this.invocation.environment.stdout.write([
            `${label.padEnd(10)} ${(cut ? `${text.slice(0, TEXT_WIDTH - 1)}…` : text).padEnd(TEXT_WIDTH)} ${status}`,
            ...(cut ? [`  ${text}`] : []),
            ...details.map((detail, index) => (index === 0 && !passed && !detail.startsWith('✗') ? `  ✗ ${detail}` : `  ${detail}`)),
            ...notes.map(note => `  ${note}`),
            '',
        ].join('\n'));
        return passed;
    }
}
