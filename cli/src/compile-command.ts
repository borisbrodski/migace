import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Database, DatabaseProvider, Plan, PlanHa, SchemaModel } from '@openbrod/migace-core';
import { compileProject, guardSnippets, loadProject, type Message, PlanError, type Problem, type Project as LoadedProject, readReleases, readSchemaFolder, RELEASE_ENDING, type ReleaseFile, RELEASED_PART, releaseObjectsOf, toRelease } from '@openbrod/migace-migql';
import { CHANGED_WITHOUT_EFFECT } from '@openbrod/migace-migql';
import { buildSchema, describeScript, fingerprintOf, readModel, readNotCompared, StatementFailed, writeScript, type NotCompared } from '@openbrod/migace-postgresql';
import { type Command, EXIT, type Invocation, type Option } from './command.js';
import { atItsRelease, compatibleNamesOf, compatibleOf, haOf, ranBeforeRolling } from './ha.js';
import { type Painter, painter } from './paint.js';
import { compileOptionsOf, type Project, PROJECT_OPTIONS, projectOf } from './project.js';
import { ensureSchemas, FINGERPRINT_FILE_FORMAT, schemaReference } from './schemas.js';
import { nothingUncommitted } from './revision.js';
import { aboutOf, REVISION } from './script-about.js';
import { version } from './version.js';

export const DEFAULT_SCRIPT = 'build/migace/migration-script-pg.sql';

/** `mig compile`: the migration script from the snippets and the schema files. */
export function compileCommand(databases: DatabaseProvider): Command {
    return {
        name: 'compile',
        summary: 'Writes the migration script from the snippets and the schema files.',
        usage: 'mig compile',
        options: [...PROJECT_OPTIONS, OUTPUT, REVISION],
        async run(invocation: Invocation) {
            const project = await projectOf(invocation, databases);
            const paint = painter(project.color);
            const compiled = await compiledOf(project, invocation, paint);
            if (!compiled) {
                return EXIT.problem;
            }
            const { plan } = compiled;
            // Where the script holds something else than a part says: said once for the part, and by this command only.
            compiled.notes.forEach(note => invocation.environment.stderr.write(`${note}\n`));
            const output = invocation.options.get('output') as string | undefined;
            const script = writeScript(plan);
            // Asked before the command writes anything: its own files are no change of the project.
            const committed = nothingUncommitted(project.settings.folder, invocation.environment.env);
            const { file, fingerprint, release } = writeScriptFiles(script, project, invocation, plan);
            const other = release === undefined && committed ? releaseWithAnotherScript(project, compiled) : undefined;
            if (other !== undefined) {
                invocation.environment.stderr.write(`warning: the snippets, views, functions, procedures and triggers of this project are those of the release ${other.release}, and its script is `
                    + `another one: the fingerprint is ${fingerprint} here and ${other.fingerprint} in releases/${other.release}${RELEASE_ENDING}. Either a table in schema/ has changed since the `
                    + 'release, or this version of MIG-Ace writes another script than the one that wrote the release file. This command cannot tell the two apart.\n');
            }
            const parts = plan.snippets.reduce((sum, snippet) => sum + snippet.parts.length, 0);
            invocation.environment.stdout.write([
                `wrote ${shownPath(output ? invocation.environment.cwd : project.settings.folder, file)}`,
                `  ${count(plan.snippets.length, 'snippet')}, ${count(parts, 'part')}, ${count(plan.objects.length, 'replaceable object')}`,
                `  fingerprint ${fingerprint}`,
                // The script of a release is the one that this command writes at the commit of the release.
                ...(release === undefined ? [] : [`  This is the script of the release ${release}.`]),
                '',
            ].join('\n'));
            return EXIT.done;
        },
    };
}

/** The option that names the file of the script. A build tool keeps what a command writes in its own build folder with it. */
export const OUTPUT: Option = { name: 'output', value: 'file', description: `The file of the script. Default: ${DEFAULT_SCRIPT} in the project folder.` };

/**
 * Writes a script and, next to it, its fingerprint file: to the file of `--output`, or else into the build folder of
 * the project. `plan` is the plan that the script was written from.
 */
export function writeScriptFiles(script: string, project: Project, invocation: Invocation, plan: Plan): { file: string, fingerprint: string, release?: string } {
    const ha = plan.ha;
    const output = invocation.options.get(OUTPUT.name) as string | undefined;
    const file = output ? path.resolve(invocation.environment.cwd, output) : path.join(project.settings.folder, DEFAULT_SCRIPT);
    const fingerprint = fingerprintOf(script)!;
    // What the script is: its release, the revision and the time of its build. The fingerprint leaves this block out.
    const about = aboutOf(project, invocation, fingerprint);
    const release = releaseWith(project, fingerprint);
    writeFile(file, describeScript(script, about));
    const schema = schemaReference(project.settings.folder, path.dirname(file), 'fingerprint');
    if (schema !== undefined) {
        ensureSchemas(project.settings.folder, version());
    }
    writeFile(fingerprintFileOf(file),
        fingerprintFile(fingerprint, path.basename(file), project.settings.get<string>('ledger.prefix'), ha && compatibleReleases(ha), project.settings.get<string | undefined>('name'), schema,
            release, { revision: about.revision, built: about.built }));
    return { file, fingerprint, ...(release === undefined ? {} : { release }) };
}

/** The file that gives the fingerprint of a script to an application: the name of the script with `.json` in place of `.sql`. */
export function fingerprintFileOf(script: string): string {
    return `${script.endsWith('.sql') ? script.slice(0, -'.sql'.length) : script}.json`;
}

/** A release from which the phase `start` of a script may run: the fingerprint of its script, and its name where the plan knows it. */
export interface CompatibleRelease {
    release?: string;
    fingerprint: string;
}

/** The compatible list of a plan with phases, as the fingerprint file has it: the oldest release first. */
export function compatibleReleases(ha: PlanHa): CompatibleRelease[] {
    return ha.compatible.map(fingerprint => ({ ...(ha.names?.[fingerprint] === undefined ? {} : { release: ha.names[fingerprint] }), fingerprint }));
}

/** The release whose file holds this fingerprint, the newest of them; nothing for a script that was built between two releases. */
function releaseWith(project: Project, fingerprint: string): string | undefined {
    const same = readReleases(project.releases).set.files.filter(file => file.fingerprint === fingerprint);
    // A release without a change of the schema has the script of the release before it: the one that no other is built on is the newest.
    const below = new Set(same.flatMap(file => file.basedOn));
    return same.filter(file => !below.has(file.release)).at(-1)?.release;
}

/**
 * The newest release, where the project has its snippets and its views, functions, procedures and triggers and nothing
 * more: the script of the project should be the script of that release. Nothing where two releases are the newest.
 */
function releaseWithAnotherScript(project: Project, compiled: { plan: Plan, loaded: LoadedProject }): ReleaseFile | undefined {
    const { set } = readReleases(project.releases);
    const heads = set.heads();
    const newest = set.files.find(file => heads.length === 1 && file.release === heads[0]);
    if (newest === undefined) {
        return undefined;
    }
    const snippets = guardSnippets(compiled.loaded.snippets);
    const listed = toRelease(snippets, set);
    const known = new Set(snippets.map(snippet => snippet.uid));
    const sameSnippets = listed.snippets.size === 0 && listed.changed.size === 0 && set.uids().every(uid => known.has(uid));
    const sameObjects = JSON.stringify(releaseObjectsOf(compiled.plan.objects)) === JSON.stringify(newest.objects ?? []);
    return sameSnippets && sameObjects ? newest : undefined;
}

/**
 * The text of the fingerprint file: its keys in a fixed order, as `fingerprintFileSchema` says. With the prefix of the
 * ledger, a reader finds the meta table that holds the fingerprint of the database. `schema` is where an editor finds
 * the schema of the file, relative to it. `release` is the release of the script, where the build knows one.
 */
export function fingerprintFile(fingerprint: string, script: string, ledgerPrefix: string, compatible?: CompatibleRelease[], name?: string, schema?: string, release?: string,
    build: { revision?: string, built?: string } = {}): string {
    // A script with phases names the releases from which its phase start may run. A script without phases has no such list.
    const file = {
        ...(schema === undefined ? {} : { $schema: schema }), fingerprint, ...(release === undefined ? {} : { release }), script, 'ledger-prefix': ledgerPrefix,
        ...(name === undefined ? {} : { name }), ...(compatible ? { compatible } : {}), format: FINGERPRINT_FILE_FORMAT,
    };
    // Which build this is, for a message that names it: before the format, which ends the file. Nothing of it is part of the fingerprint.
    const { format, ...keys } = file;
    const ofTheBuild = { ...(build.revision === undefined ? {} : { revision: build.revision }), ...(build.built === undefined ? {} : { built: build.built }) };
    return `${JSON.stringify({ ...keys, ...ofTheBuild, format }, undefined, 2)}\n`;
}

/**
 * How a command takes the findings of the guard of released snippets: as warnings while the author works, as errors
 * where the project is proven or released. A project at a git revision is history: there the guard is off.
 */
export type GuardLevel = 'warning' | 'error' | 'off';

/**
 * The plan of a project, or nothing when the project has a problem. Problems and findings
 * are printed to standard error as `file:line:column: error: message`, in the order of the files and places.
 */
export async function planOf(project: Project, invocation: Invocation, paint: Painter, warnings = true, guard: GuardLevel = 'warning', revision?: string): Promise<Plan | undefined> {
    return (await compiledOf(project, invocation, paint, warnings, guard, revision))?.plan;
}

/** The plan of a project as `planOf` gives it, with the snippets it was compiled from. */
export async function compiledOf(project: Project, invocation: Invocation, paint: Painter, warnings = true, guard: GuardLevel = 'warning', revision?: string):
    Promise<{ plan: Plan, loaded: LoadedProject, notes: string[] } | undefined> {
    const { stderr } = invocation.environment;
    const gathered = await gather(project, guard);
    const print = (kind: 'error' | 'warning', message: Message) =>
        stderr.write(`${revision === undefined ? '' : `${revision}:`}${gathered.relative(message)}:${message.line}:${message.column}: ${paint(kind, kind)}: ${message.message}\n`);
    if (warnings) {
        if (gathered.triggersGone) {
            stderr.write(`${gathered.triggersGone.where}: ${paint('warning', 'warning')}: ${gathered.triggersGone.message}\n`);
        }
        gathered.warnings.forEach(message => print('warning', message));
    }
    gathered.errors.forEach(message => print('error', message));
    return gathered.compiled && { ...gathered.compiled, notes: gathered.notes.map(note => `${gathered.relative(note)}:${note.line}:${note.column}: note: ${note.message}`) };
}

/** What a project has to say before its script is written: the plan when there is one, and the findings in the order of the files and places. */
export interface Gathered {
    /** The plan and the snippets, when no error stands in the way. */
    compiled?: { plan: Plan, loaded: LoadedProject };
    loaded: LoadedProject;
    errors: Message[];
    warnings: Message[];
    /** Where the script holds something else than a part says, in a project with rolling upgrades. No findings: a command that builds the script may say them. */
    notes: Message[];
    /** A name on the list of accepted triggers that no trigger has: perhaps the trigger was renamed, and the new one is not looked at. */
    triggersGone?: { where: string, message: string };
    /** The file of a finding, relative to the project folder, with `/`. */
    relative(message: Message): string;
    /** The file of a finding as a path of this computer. */
    absolute(message: Message): string;
}

/**
 * Reads and compiles a project and gives its findings without printing them: a command prints them, an editor shows
 * them. `loaded` is the project when the caller has read it already.
 */
export async function gather(project: Project, guard: GuardLevel, loaded?: LoadedProject): Promise<Gathered> {
    const migrations = project.folder('migrations');
    const schemaFolder = project.folder('schema');
    const absolute = (message: Message) => path.join(message.folder === 'schema' ? schemaFolder : migrations, message.file);
    const relative = (message: Message) => slashes(path.relative(project.settings.folder, absolute(message)));
    // Without the guard no release file is read: the folder that is named does not exist.
    loaded ??= await loadProject(migrations, { releases: guard === 'off' ? path.join(migrations, '.no-releases') : project.releases, archive: project.archive });
    const inSnippets = (problem: Problem): Message => ({ folder: 'migrations', ...problem, text: problem.message });
    const ha = haOf(project, guard === 'off');
    // The guard stops the proof and the release: there its findings are errors.
    const guarded = guard === 'error' ? loaded.problems.filter(problem => problem.code === RELEASED_PART).map(inSnippets) : [];
    let compiled;
    let errors: Message[] = [];
    try {
        compiled = await compileProject(loaded, {
            schemaFolder, ...compileOptionsOf(project),
            compatible: ha && compatibleOf(ha),
            compatibleNames: ha && compatibleNamesOf(ha),
            ranBeforeRolling: ha && ranBeforeRolling(ha),
            // A project at a revision is history: its script is run by the proof on a database that is not too old.
            ...(guard === 'off' ? {} : { releases: readReleases(project.releases).set }),
            triggers: { track: project.settings.get('ha.triggers.track'), allowed: project.settings.get('ha.triggers.allowed'), unknown: project.settings.get('ha.triggers.unknown') },
        });
        if (ha) {
            compiled = { ...compiled, plan: atItsRelease(compiled.plan, ha) };
        }
    } catch (error) {
        if (!(error instanceof PlanError)) {
            throw error;
        }
        errors = error.messages;
    }
    let triggersGone;
    if (ha && compiled) {
        const triggers = new Set(compiled.plan.objects.filter(object => object.kind === 'trigger').map(object => object.name));
        const gone = project.settings.get<string[]>('ha.triggers.allowed').filter(name => !triggers.has(name));
        if (gone.length > 0) {
            triggersGone = {
                where: project.settings.where('ha.triggers.allowed'),
                message: `ha.triggers.allowed names the trigger${gone.length === 1 ? '' : 's'} ${gone.join(', ')}, and schema/ has no trigger of ${gone.length === 1 ? 'this name' : 'these names'}.`,
            };
        }
    }
    const ofSnippets = loaded.problems.filter(problem => problem.severity === 'warning' && !(guard === 'error' && problem.code === RELEASED_PART)
        && !(guard === 'off' && problem.code === CHANGED_WITHOUT_EFFECT)).map(inSnippets);
    return {
        ...(compiled && guarded.length === 0 ? { compiled: { plan: compiled.plan, loaded } } : {}),
        loaded,
        errors: sorted([...errors, ...guarded], relative),
        warnings: sorted([...ofSnippets, ...(compiled?.findings ?? [])], relative),
        notes: sorted(compiled?.notes ?? [], relative),
        ...(triggersGone ? { triggersGone } : {}),
        relative,
        absolute,
    };
}

/** A statement of `schema/` that PostgreSQL refused, with its file relative to the project folder. */
export interface SchemaFailure {
    file: string;
    line: number;
    sql: string;
    message: string;
}

/**
 * The schema that the application expects: the files of `schema/` run on an empty database, each object with its
 * comments and grants. The caller closes the database.
 */
export async function expectedSchema(project: Project, databases: DatabaseProvider):
    Promise<{ database: Database, model: SchemaModel, notCompared: NotCompared[], failure?: undefined }
        | { database: Database, failure: SchemaFailure, model?: undefined, notCompared?: undefined }> {
    const schema = project.settings.get<string>('postgresql.schema');
    const schemaFolder = project.folder('schema');
    const folder = readSchemaFolder(schemaFolder);
    const statements = [...folder.install, ...folder.objects].sort((a, b) => a.order - b.order)
        .flatMap(statement => [statement, ...('extras' in statement ? statement.extras as string[] : []).map((sql: string) => ({ ...statement, sql }))])
        .map(statement => ({ file: slashes(path.relative(project.settings.folder, path.join(schemaFolder, statement.file))), line: statement.line, sql: statement.sql }));
    const database = await databases.create();
    try {
        await buildSchema(database, schema, statements);
    } catch (error) {
        if (!(error instanceof StatementFailed)) {
            throw error;
        }
        return { database, failure: { ...error.statement, message: error.message } };
    }
    const prefix = project.settings.get<string>('ledger.prefix');
    const model = await readModel(database, schema, prefix);
    return { database, model, notCompared: await readNotCompared(database, schema, prefix) };
}

/** The message of a statement of `schema/` that failed. */
export function failureText(failure: SchemaFailure, paint: Painter): string {
    return [
        `${failure.file}:${failure.line}: ${paint('error', 'error')}: PostgreSQL refused this statement: ${failure.message}`,
        ...failure.sql.split('\n').map(line => `  ${line}`),
        '',
    ].join('\n');
}

export function writeFile(file: string, text: string): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
}

function sorted(messages: Message[], relative: (message: Message) => string): Message[] {
    return [...messages].sort((a, b) => (relative(a) < relative(b) ? -1 : relative(a) > relative(b) ? 1 : a.line - b.line || a.column - b.column));
}

/** A note for every kind of object that the proof does not compare: `not compared: composite types address_type, money_pair`. */
export function notComparedLines(notCompared: NotCompared[]): string[] {
    const plural = (kind: string) => (kind.endsWith('ss') ? `${kind}es` : kind.endsWith('y') ? `${kind.slice(0, -1)}ies` : `${kind}s`);
    return notCompared.map(each => `not compared: ${each.names.length === 1 ? each.kind : plural(each.kind)} ${each.names.join(', ')}`);
}

export function count(number: number, thing: string): string {
    return `${number} ${thing}${number === 1 ? '' : 's'}`;
}

/** A path as output shows it: relative to a folder, with `/` between folders on every system. */
export function shownPath(folder: string, file: string): string {
    return slashes(path.relative(folder, file));
}

export function slashes(file: string): string {
    return file.split(path.sep).join('/');
}
