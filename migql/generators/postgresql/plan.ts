import { conditionOnWhatGoesText, conditionsOnWhatGoes } from './condition-on-what-goes.js';
import type { Plan, PlanBatch, PlanPart, PlanSnippet } from '@openbrod/migace-core';
import { loadModule, parseSync } from 'libpg-query';
import { type AstNode, AstUtils, GrammarUtils } from 'langium';
import type { BatchEntry, ExpectRowsEntry, Part } from '../../src/generated/ast.js';
import {
    isActionEntry, isAlterColumn, isAlterTable, isBatchEntry, isDelete, isDoEntry, isDropColumn, isDropTable, isExpectRowsEntry, isFormerNamesEntry, isInsert, isInsertEntry, isSetType,
    isChangedEntry, isDocEntry, isNativeEntry, isRetiredEntry, isSnippet, isStopEntry, isTodoEntry, isUidEntry, isUpdate, isUpsertEntry,
} from '../../src/generated/ast.js';
import { ADMINISTRATOR_TEXTS, ADMINISTRATOR_TEXTS_IN_PHASES } from '../../src/constructs/administrator-texts.js';
import { constructOf } from '../../src/constructs/construct-of.js';
import { generatedInstead, generatedInsteadText } from '../../src/constructs/generated-instead.js';
import { actionName, asName, parameter } from '../../src/actions/parameters.js';
import { boundsOf } from '../../src/expect-rows.js';
import { nameEntry, partsOf, phaseOf, slugOf, SNIPPET_WITHOUT_UID } from '../../src/model/snippet.js';
import type { Problem, Project, ProjectSnippet } from '../../src/project.js';
import type { ReleaseSet } from '../../src/releases/guard.js';
import { conditionsOf } from './conditions.js';
import { newColumnOf } from './new-column.js';
import { uniqueOfColumn } from './unique-of-schema.js';
import { placeInText } from '../../src/place-in-text.js';
import { generateSteps } from './index.js';
import { name } from './names.js';
import { batched } from './statements.js';
import { BACKSLASH_PAGE, ordinaryTextsWithBackslash } from './native-strings.js';
import { testRowsOf, writesOf } from './testdata.js';
import { readSchemaFolder, type SchemaFolder, type SchemaObject, type SchemaStatement } from './schema-folder.js';
import { callProblems, DEFAULT_POSTGRESQL_VERSION } from './calls.js';
import { limits, objectsUsedBy, sqlOf, routinesGoneFor, viewsGoneFor } from './schema-uses.js';

/**
 * A problem or a finding of the build, with its place. `file` is relative to the folder of the snippets or, for `schema`,
 * to the schema folder. Line and column start at 1. `text` is the whole line as a message shows it.
 */
export interface Message {
    folder: 'migrations' | 'schema';
    file: string;
    line: number;
    column: number;
    message: string;
    text: string;
}

/** The snippets of a project cannot be compiled. `problems` says why, one line per problem; `messages` with the places. */
export class PlanError extends Error {
    readonly problems: string[];

    constructor(readonly messages: Message[]) {
        super(`The project cannot be compiled:\n${messages.map(each => each.text).join('\n')}`);
        this.problems = messages.map(each => each.text);
    }
}

/** A place in a file of the snippets, and how a message names it. */
interface Place {
    file: string;
    line: number;
    column: number;
    label: string;
}

const at = (place: Place, message: string): Message =>
    ({ folder: 'migrations', file: place.file, line: place.line, column: place.column, message, text: `${place.label}: ${message}` });

/** A message of the schema folder, written as `file:line: message`. */
function inSchema(written: string): Message {
    const [, file, line, message] = /^([^:]+):(\d+): ([\s\S]*)$/.exec(written)!;
    return { folder: 'schema', file, line: Number(line), column: 1, message, text: `schema/${written}` };
}

/** The place of a node: of its name, where it has one. */
function placeOf(source: ProjectSnippet, node: AstNode, label: string): Place {
    const { start } = (GrammarUtils.findNodeForProperty(node.$cstNode, 'name') ?? node.$cstNode)!.range;
    return { file: source.file, line: start.line + 1, column: start.character + 1, label };
}

export interface CompileOptions {
    /** The prefix of the names of the ledger tables. Default: `mig_`. */
    ledgerPrefix?: string;
    /** The folder with the schema that the application expects: `schema/` of the project. Without it, a plan installs nothing and has no objects. */
    schemaFolder?: string;
    /** The schema that the application expects, where it was read already and comes from no folder: the objects that a release file keeps. */
    schema?: SchemaFolder;
    /** The release files of the project, for a plan with archived snippets: its message for a database that is too old names the release to install first. */
    releases?: ReleaseSet;
    /**
     * With `ha`: the plan is run in one go, with the application stopped, as the way to a release is. Every part then
     * has the form of a project without rolling upgrades: a rename is the one statement that keeps what the column has.
     */
    stopped?: boolean;
    /** The lowest major version of PostgreSQL that the project runs on. A part may call only its functions. Default: the version of PGlite. */
    postgresqlVersion?: number;
    /**
     * How the native SQL of the project reads a backslash in an ordinary text: `on` is the standard, `off` the way of
     * PostgreSQL before 9.1 (the setting `standard_conforming_strings`). Everything else of a run is read the standard way. Default: `on`.
     */
    nativeStrings?: 'on' | 'off';
    /** The time zone of a run, where the project names one. Default: UTC. */
    timeZone?: string;
    /** The project upgrades while older instances of the application run (`ha.enabled`): its parts have phases. Default: no. */
    ha?: boolean;
    /** With `ha`: the fingerprints of the releases from which the phase `start` of the script may run. Default: none. */
    compatible?: string[];
    /** With `ha`: the release behind each of these fingerprints, for the message of a refused phase `start`. Default: the message names no release. */
    compatibleNames?: Record<string, string>;
    /**
     * With `ha`: the `uid` of every snippet that the HA baseline has. Every database of a rolling upgrade has run them,
     * so no rolling upgrade runs them, and what holds while the application runs does not hold for them. Default: none.
     */
    ranBeforeRolling?: ReadonlySet<string>;
    /**
     * With `ha`: how the triggers of `schema/` are looked at. No comparison shows that a trigger is right for the old
     * and the new instances of a rolling upgrade, so every trigger that the project has not accepted is reported.
     * Default: none is.
     */
    triggers?: {
        /** Whether the triggers are looked at. */
        track: boolean;
        /** The names of the triggers that the project has looked at and accepts. */
        allowed: string[];
        /** How a trigger that is not on the list is reported. */
        unknown: 'ignore' | 'warning' | 'error';
    };
}

/** Where the documentation says why a trigger can break a rolling upgrade. */
export const TRIGGERS_PAGE = 'https://migace.openbrod.org/docs/zero-downtime#triggers';

/**
 * Compiles the snippets of a project to the plan for PostgreSQL: the snippets in the order of their names,
 * their parts in the order of the file, and for every part its statements, conditions and checks.
 * A project with a problem gives no plan.
 */
export async function compilePlan(project: Project, options: CompileOptions = {}): Promise<Plan> {
    return (await compileProject(project, options)).plan;
}

/**
 * The plan, and its findings with their places. The notes are no findings: they say where a project with rolling
 * upgrades gets something else than a part says.
 */
export async function compileProject(project: Project, options: CompileOptions = {}): Promise<{ plan: Plan, findings: Message[], notes: Message[] }> {
    await loadModule();
    const problems = project.problems.filter(problem => problem.severity === 'error').map((problem): Message => ({
        folder: 'migrations', file: problem.file, line: problem.line, column: problem.column, message: problem.message,
        text: `${problem.file}:${problem.line}:${problem.column}: ${problem.message}`,
    }));
    if (problems.length > 0) {
        throw new PlanError(problems);
    }
    const schema = options.schema ?? (options.schemaFolder ? readSchemaFolder(options.schemaFolder) : { install: [], objects: [], extensions: [], problems: [] });
    problems.push(...schema.problems.map(inSchema));
    const findings = limits(schema).map(finding => inSchema(finding.slice('schema/'.length)));
    const triggers = options.ha ? options.triggers : undefined;
    if (triggers?.track && triggers.unknown !== 'ignore') {
        (triggers.unknown === 'error' ? problems : findings).push(...schema.objects
            .filter(object => object.kind === 'trigger' && !triggers.allowed.includes(object.name))
            .map(object => inSchema(`${object.file}:${object.line}: the trigger ${object.name} on ${object.table!} is not on the list ha.triggers.allowed. `
                + 'A trigger exists once and fires for the writes of the old and of the new instances alike, so no proof shows that it is right for both during a rolling upgrade. '
                + `See ${TRIGGERS_PAGE}`)));
    }
    const byName = (a: ProjectSnippet, b: ProjectSnippet) => compareNames(nameEntry(a.snippet)?.name ?? '', nameEntry(b.snippet)?.name ?? '');
    // An archived snippet is read and checked, and is no part of the script.
    const archived = project.snippets.filter(each => each.archived).sort(byName).flatMap(each => {
        const uid = each.snippet.entries.find(isUidEntry)?.value;
        return uid ? [{ uid, name: nameEntry(each.snippet)!.name }] : [];
    });
    const phases: Phases = {
        ha: options.ha ?? false, prefix: options.ledgerPrefix ?? 'mig_', ranBefore: options.ranBeforeRolling, releases: options.releases, unused: [], notes: [], places: new Map(), renames: [],
        install: schema.install, stopped: options.stopped ?? false, oldStrings: options.nativeStrings === 'off',
    };
    const active = project.snippets.filter(each => !each.archived).sort(byName);
    const snippets = active
        .map(each => compileSnippet(each, problems, schema.objects, findings, options.postgresqlVersion ?? DEFAULT_POSTGRESQL_VERSION, phases));
    problems.push(...chainsOf(phases.renames!).map(chain => at(chain.second.place, chainText(chain, options.releases))));
    const notes = phases.notes;
    // A condition of a released part that asks for what a later part takes away: it can never be asked again where that part ran.
    const releases = options.releases;
    notes.push(...(releases === undefined ? [] : conditionsOnWhatGoes(snippets.filter(snippet => snippet !== undefined), uid => releases.oldestWith([uid]).length > 0))
        .map(found => at(phases.places!.get(`${found.uid}/${found.part}`)!, conditionOnWhatGoesText(found))));
    // A project that switched rolling upgrades off keeps its snippets as they are. One finding for all their phases.
    if (phases.unused.length > 0) {
        const [first] = phases.unused;
        const nothing = 'which means nothing here: the project has no ha.enabled, and a run does every part in the order of the snippets.';
        findings.push({ ...at(first.place, phases.unused.length === 1
            ? `The part "${first.part}" has "phase: finish", ${nothing}`
            : `${phases.unused.length} parts have "phase: finish", ${nothing} The first is the part "${first.part}".`) });
    }
    if (problems.length > 0) {
        throw new PlanError(problems);
    }
    // The place among all statements served the order of reading; the plan keeps the order itself.
    const plain = <T extends SchemaStatement>(statement: T): Omit<T, 'order'> => {
        const copy: Partial<T> = { ...statement };
        delete copy.order;
        return copy as Omit<T, 'order'>;
    };
    const plan: Plan = {
        ledgerPrefix: options.ledgerPrefix ?? 'mig_',
        snippets: snippets.filter((snippet): snippet is PlanSnippet => snippet !== undefined),
        ...(archived.length > 0 ? { archived } : {}),
        ...(archived.length > 0 && options.releases ? { oldestReleases: options.releases.oldestWith(archived.map(each => each.uid)) } : {}),
        ...(options.releases?.shippedObjects() ? { shippedObjects: true as const } : {}),
        install: schema.install.map(plain),
        objects: schema.objects.map(plain),
        extensions: schema.extensions,
        findings: findings.map(finding => finding.text),
        ...(options.ha ? { ha: { compatible: options.compatible ?? [], ...(options.compatibleNames ? { names: options.compatibleNames } : {}) } } : {}),
        ...(options.nativeStrings === 'off' ? { nativeStrings: 'off' as const } : {}),
        ...(options.timeZone !== undefined && options.timeZone !== 'UTC' ? { timeZone: options.timeZone } : {}),
    };
    return { plan, findings, notes };
}

/** A statement that gives a column a type with `using`, as MigQL writes it and as a person may: the table, the column. */
const USING_A_TYPE = /^\s*alter\s+table\s+(?:only\s+)?(\S+)\s+alter\s+(?:column\s+)?(\S+)\s+(?:set\s+data\s+)?type\s[^;]*?\susing\s/i;
/** The way to change the values of a column that holds no lock on the table. */
const IN_PORTIONS = 'Change the values with update … batch, which works in portions and holds no such lock.';

/** Why a view or a function that goes for a time is an error with rolling upgrades, and what the author can do. */
export const GONE_IN_A_ROLLING_UPGRADE = 'In a rolling upgrade the application runs during the run and would miss them. '
    + 'Change the column in a way that leaves them, such as a new column next to the old one, or take them out of schema/ a release earlier.';

/** Snippets run in the order of their names. The order depends on the characters only, never on a locale. */
function compareNames(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

function compileSnippet(source: ProjectSnippet, problems: Message[], objects: SchemaObject[], findings: Message[], version: number, phases: Phases): PlanSnippet | undefined {
    const snippet = source.snippet;
    const uid = snippet.entries.find(isUidEntry)?.value;
    if (!uid) {
        problems.push(at(placeOf(source, nameEntry(snippet)!, source.file), SNIPPET_WITHOUT_UID));
    }
    const retired = snippet.entries.find(isRetiredEntry)?.reason;
    // The reason of an edit that no release has yet stands in the snippet; a release takes it into its file, and the
    // script takes it from there, so that the script of a release is the same before and after `mig release`.
    const changed = snippet.entries.find(isChangedEntry)?.reason?.trim() || phases.releases?.reasonOf(uid ?? '');
    const doc = snippet.entries.find(isDocEntry)?.text.trimEnd();
    const testRows = testRowsOf(snippet, source.file);
    const partPlace = (part: Part) => placeOf(source, part, `${source.file}, part "${part.name}"`);
    const parts = partsOf(snippet).map(part => attempt(() => inPhase(compilePart(part, source.checksums.get(part.name) ?? '', phases), part, phases.ha), problems, partPlace(part), part));
    partsOf(snippet).forEach((part, index) => {
        const compiled = parts[index];
        if (!compiled) {
            return;
        }
        const place = partPlace(part);
        phases.places?.set(`${uid}/${part.name}`, place);
        if (!phases.ha && phaseOf(part) === 'finish') {
            phases.unused.push({ place, part: part.name });
        }
        problems.push(...problemsOfCompiled(writtenByTheAuthor(part, compiled), objects, version).map(problem => at(place, problem)));
        findings.push(...(isRename(part) && compiled.steps.some(step => step.phase !== undefined) ? lostOptionsOf(part) : []).map(lost => at(place, lost)));
        // A project that reads a backslash the old way: every ordinary text of its native SQL that has one is read
        // another way than SQL says. The author is told at each, with the way of writing that both ways read the same.
        findings.push(...compiled.steps.filter(step => step.strings === 'off').flatMap(step => ordinaryTextsWithBackslash(step.sql)).map(text => at(place,
            `the text ${text} has a backslash, which the native SQL of this project reads as an escape: postgresql.native-sql.standard-conforming-strings is off. `
            + 'Written with an E before it, with every backslash as the old way reads it, a text means the same with both values; '
            + `when every such text is written so, the project can leave the setting alone. See ${BACKSLASH_PAGE}`)));

        // A time without a zone becomes one with a zone, or the other way round, by the zone of the session. A part of MigQL
        // that gives a column such a type and says no conversion is told which zone that is; native SQL is the author's own.
        if (part.entries.some(isDoEntry)) {
            for (const step of compiled.steps) {
                const found = /^alter table (.+) alter column (.+) type (timestamptz|timestamp)(?:\(\d+\))?$/.exec(step.sql);
                if (found) {
                    const [, table, column, type] = found;
                    findings.push(at(place, `the column ${table}.${column} becomes a ${type === 'timestamptz' ? 'timestamp with time zone' : 'timestamp without time zone'}, and the part says no conversion. `
                        + 'Where the column changes between a time without a zone and a time with one, PostgreSQL converts with the time zone of the run: UTC, or the one of postgresql.time-zone. '
                        + `If the times were written in another zone, say so in a native part: alter table ${table} alter column ${column} type … using ${column} at time zone '<zone>'.`));
                }
            }
        }
        const columns = compiled.steps.flatMap(step => step.columns ?? []);
        // Without rolling upgrades the application is stopped or bears the gap: a warning. With them it runs during the
        // run, in both phases, and would miss what goes: an error, unless no rolling upgrade ever runs this snippet.
        const rolling = phases.ha && !phases.ranBefore?.has(uid ?? '');
        // A change of a type with using keeps the type where the author says so, and no comparison of two schemas sees it:
        // PostgreSQL writes the table again under a lock, in either phase. MigQL is refused; native SQL is the author's own
        // and gets a warning where the older version runs beside it.
        if (rolling) {
            const written = compiled.steps.map(step => USING_A_TYPE.exec(step.sql)).find(found => found !== null);
            if (written && part.entries.some(isDoEntry)) {
                problems.push(at(place, `the statement changes the type of ${written[1]}.${written[2]} with using, which counts as a change of the type whatever the type is afterwards: `
                    + `PostgreSQL writes the whole table again and lets nobody read or write it for that time. In a rolling upgrade the application runs during both phases. ${IN_PORTIONS}`));
            } else if (written && phaseOf(part) !== 'finish') {
                findings.push(at(place, `the statement changes the type of a column with using: PostgreSQL writes the whole table again and lets nobody read or write it for that time, while the application runs. ${IN_PORTIONS}`));
            }
        }
        if (rolling && isRename(part) && compiled.steps.some(step => step.phase !== undefined)) {
            const action = part.entries.filter(isActionEntry).find(entry => actionName(entry) === 'column-rename')!;
            const [table, from, to] = ['table', 'from', 'to'].map(each => asName(parameter(action, each))!);
            phases.renames?.push({ table, from, to, uid: uid ?? '', snippet: nameEntry(snippet)!.name, part: part.name, place });
        }
        // A snippet that a release has runs in no rolling upgrade that starts at that release or later: the other way out.
        const has = phases.releases?.oldestWith([uid ?? '']) ?? [];
        // Where the build makes something else than the part says, the author of a new part is told. A released part is not new.
        const instead = phases.ha && !phases.stopped && has.length === 0 ? generatedInstead(part) : undefined;
        if (instead) {
            phases.notes.push(at(place, generatedInsteadText(instead.kind)));
        }
        const movedBaseline = has.length === 0 ? ''
            : ` If no instance of a release before ${has.join(' or ')} runs any more, move the HA baseline there: mig ha-baseline ${has[0]}.`;
        const goes = (what: string, names: string[], use: string) => {
            if (names.length > 0) {
                (rolling ? problems : findings).push(at(place, `the ${what} ${names.join(', ')} go for a time: a run drops them before this part and creates them again at its end. ` +
                    (rolling ? GONE_IN_A_ROLLING_UPGRADE + movedBaseline : `An application that ${use} them meanwhile gets an error.`)));
            }
        };
        goes('views', viewsGoneFor(columns, objects), 'reads');
        goes('functions and procedures', routinesGoneFor(columns, objects).map(routine => routine.substring(routine.indexOf(' ') + 1)), 'calls');
    });
    return {
        uid: uid ?? '',
        name: nameEntry(snippet)!.name,
        slug: slugOf(snippet)!,
        ...(doc ? { doc } : {}),
        ...(retired ? { retired } : {}),
        ...(changed ? { changed } : {}),
        parts: parts.filter((part): part is PlanPart => part !== undefined),
        ...(testRows.length > 0 ? { testData: testRows } : {}),
        writes: writesOf(snippet),
    };
}

/**
 * What a rename in two phases does not keep of a unique index that its description gives the new column: the index
 * is built while the column is empty, where rows without a value are many.
 */
function lostOptionsOf(part: Part): string[] {
    const rename = part.entries.filter(isActionEntry).find(entry => actionName(entry) === 'column-rename')!;
    const described = newColumnOf(part, asName(parameter(rename, 'table'))!, asName(parameter(rename, 'to'))!);
    return (described?.objects ?? []).flatMap(each => each.kind === 'index' && each.lost ? [
        `the unique index ${each.name} of "new-column" is ${each.lost.join(' and ')}. `
        + 'The rename builds it for the new column while that column is empty, as a plain unique index: the option is lost. '
        + 'A part of the phase finish behind the rename can make the index again with it.',
    ] : []);
}

/** A part of a snippet as an editor needs it: compiled, or the reason why it is not, with its place in the file. */
export interface SnippetPart {
    name: string;
    /** Where the part stands, as an editor counts: lines and characters from 0. */
    range: { start: { line: number, character: number }, end: { line: number, character: number } };
    /** The phase in which a rolling upgrade runs the part. Without rolling upgrades every part is of the phase `start`. */
    phase: 'start' | 'finish';
    compiled?: PlanPart;
    /** Why the part has no statements for PostgreSQL. */
    problem?: string;
}

/**
 * The parts of one snippet, each compiled on its own: a part that cannot be compiled says why, and the parts around
 * it are compiled all the same. For an editor, which goes on behind a part that is not finished. `problems` are the
 * problems of the project: a part with an error of the checks is not compiled, because what a broken text would give
 * says nothing about what the author means.
 */
export async function partsOfSnippet(source: ProjectSnippet, problems: Problem[] = [], options: { ha?: boolean, ledgerPrefix?: string, nativeStrings?: 'on' | 'off', ranBeforeRolling?: ReadonlySet<string>, plainRenames?: boolean } = {}):
    Promise<{ uid: string | undefined, name: string, parts: SnippetPart[] }> {
    await loadModule();
    const phases: Phases = { ha: options.ha ?? false, prefix: options.ledgerPrefix ?? 'mig_', ranBefore: options.ranBeforeRolling, unused: [], notes: [], oldStrings: options.nativeStrings === 'off' };
    const errors = problems.filter(problem => problem.file === source.file && problem.severity === 'error').map(problem => problem.line - 1);
    return {
        uid: source.snippet.entries.find(isUidEntry)?.value,
        name: nameEntry(source.snippet)?.name ?? '',
        parts: partsOf(source.snippet).map((part): SnippetPart => {
            const range = part.$cstNode!.range;
            const place = { name: part.name, range: { start: { ...range.start }, end: { ...range.end } }, phase: phases.ha ? phaseOf(part) : 'start' as const };
            if (errors.some(line => line >= range.start.line && line <= range.end.line)) {
                return { ...place, problem: 'the part has an error' };
            }
            try {
                // For the names of an editor a rename has its plain form, which leaves the same columns: the form in two phases
                // commits after each portion of its copy, and an editor runs a part in a transaction that it takes back.
                // What the form in two phases says about a rename without a description stays: the editor reports it.
                const checksum = source.checksums.get(part.name) ?? '';
                const inTwoPhases = compilePart(part, checksum, phases);
                const compiled = options.plainRenames && isRename(part)
                    ? { ...compilePart(part, checksum, { ...phases, stopped: true }), ...(inTwoPhases.renameWithoutDescription ? { renameWithoutDescription: inTwoPhases.renameWithoutDescription } : {}) }
                    : inTwoPhases;
                return { ...place, compiled: inPhase(compiled, part, phases.ha) };
            } catch (error) {
                return { ...place, problem: (error as Error).message };
            }
        }),
    };
}

/**
 * The problems of one part that the build of a project reports, without the place, for a check of a single part such as
 * an example. A part that cannot be compiled has none here.
 */
export function partProblemsOf(part: Part, objects: SchemaObject[], version = DEFAULT_POSTGRESQL_VERSION): string[] {
    try {
        return problemsOfCompiled(writtenByTheAuthor(part, compilePart(part, '')), objects, version);
    } catch {
        return [];
    }
}

/**
 * What the rules for the statements of an author are held against. The steps of a rename in two phases, and of one
 * with a description, are code of MIG-Ace, which asks the catalog and builds its statements there: of such a part only
 * what the author wrote under `new-column` counts, as the statements that it would be for a column that is new.
 */
function writtenByTheAuthor(part: Part, compiled: PlanPart): PlanPart {
    const rename = part.entries.filter(isActionEntry).find(entry => actionName(entry) === 'column-rename');
    if (!rename || compiled.steps.length === 1) {
        return compiled;
    }
    const [table, to] = [asName(parameter(rename, 'table'))!, asName(parameter(rename, 'to'))!];
    const described = newColumnOf(part, table, to);
    const written = [
        ...(described?.default !== undefined ? [`select ${described.default}`] : []),
        ...(described?.objects ?? []).flatMap(each => each.kind === 'index' ? [`create index ${each.definition}`]
            : each.kind === 'check' ? [`select 1 from ${name(table)} where ${each.condition}`] : []),
    ];
    return { ...compiled, steps: written.map(sql => ({ sql, outsideTransaction: false })) };
}

/** The views of the schema folder that a part uses, and what its statements may not do or call. */
function problemsOfCompiled(part: PlanPart, objects: SchemaObject[], version: number): string[] {
    const routines = new Set(objects.filter(object => object.kind === 'function' || object.kind === 'procedure').map(object => object.name));
    return [
        ...objectsUsedBy(part, objects).map(object => `uses the ${object} of schema/. Views of schema/ are installed after the snippets, so a snippet cannot use them.`),
        ...callProblems(sqlOf(part), routines, version),
    ];
}

/**
 * Collects the problem of one snippet or part, so that all problems of a project are reported together. What the
 * parser of PostgreSQL says about the native SQL of a part stands at the place in the file that the parser names.
 */
function attempt<T>(compile: () => T, problems: Message[], place: Place, part?: Part): T | undefined {
    try {
        return compile();
    } catch (error) {
        const node = part?.$cstNode;
        const found = node && error instanceof UnreadableNative && error.offset !== undefined
            ? placeInText(node.root.fullText.split('\n'), node.range.start.line, node.range.end.line, error.sql, error.offset) : undefined;
        problems.push(at(found ? { ...place, line: found.line + 1, column: found.character + 1 } : place, error instanceof Error ? error.message : String(error)));
        return undefined;
    }
}

/** Native SQL that the parser of PostgreSQL cannot read, with the character at which it stopped, counted from 0, where it says one. */
class UnreadableNative extends Error {
    constructor(message: string, readonly sql: string, readonly offset: number | undefined) {
        super(message);
    }
}

const isRename = (part: Part) => part.entries.some(entry => isActionEntry(entry) && actionName(entry) === 'column-rename');

/** Whether the project upgrades while older instances of the application run, and the prefix of what MIG-Ace creates for the time between its phases. */
interface Phases {
    ha: boolean;
    prefix: string;
    /** The snippets that no rolling upgrade runs. */
    ranBefore?: ReadonlySet<string>;
    /** The release files, where the project has them: a message names the release that has a snippet. */
    releases?: ReleaseSet;
    /** Collected while the parts are compiled: the parts with `phase: finish` in a project without rolling upgrades. */
    unused: Array<{ place: Place, part: string }>;
    /** The statements of `schema/` that an install runs: they give the unique constraint of a new column its name. */
    install?: SchemaStatement[];
    /** The plan runs with the application stopped: no part is generated in its form for two phases. */
    stopped?: boolean;
    /** The native SQL of the project reads a backslash in an ordinary text as an escape. */
    oldStrings?: boolean;
    /** Collected while the parts are compiled: where a part is generated in another form than it says. */
    notes: Message[];
    /** Collected while the parts are compiled: where each part stands, by the uid of its snippet and its name. */
    places?: Map<string, Place>;
    /** Collected while the parts are compiled: the renames in two phases that a rolling upgrade can run, in the order of the run. */
    renames?: RenameInPhases[];
}

/** A rename of a column that is generated in two phases, in a snippet that a rolling upgrade can run. */
interface RenameInPhases {
    table: string;
    from: string;
    to: string;
    uid: string;
    snippet: string;
    part: string;
    place: Place;
}

/**
 * The renames that take the column of an earlier rename on, each with that earlier one. One rolling upgrade would
 * run both, and then two triggers keep three columns the same, each pair on its own: PostgreSQL fires the triggers of
 * a table in the order of their names, each once, and for a chain no order carries a value in both directions.
 */
function chainsOf(renames: RenameInPhases[]): Array<{ first: RenameInPhases, second: RenameInPhases }> {
    return renames.flatMap((second, index) => {
        const first = renames.slice(0, index).reverse().find(each => each.table === second.table && each.to === second.from);
        return first ? [{ first, second }] : [];
    });
}

function chainText({ first, second }: { first: RenameInPhases, second: RenameInPhases }, releases?: ReleaseSet): string {
    const has = releases?.oldestWith([first.uid]) ?? [];
    return `the column ${second.table}.${second.from} that this part renames got its name in the snippet ${first.snippet}, part ${first.part}, `
        + `${has.length === 0 ? 'which no release has yet' : `of the release ${has.join(' or ')}`}, as a rename of ${first.from}. `
        + 'An installation that takes both renames in one rolling upgrade loses what the older version of the application writes: each rename keeps its two columns the same with a '
        + `trigger of its own, and no order of the two triggers carries a value from ${first.from} to ${second.to} and back. `
        + (has.length === 0 ? `Rename ${first.from} to ${second.to} in one part.`
            : `If no instance of a release before ${has.join(' or ')} runs any more, move the HA baseline there: mig ha-baseline ${has[0]}.`);
}

/** The compiled part with its phase. Only a project that upgrades while the application runs has a phase `finish`. */
function inPhase(compiled: PlanPart, part: Part, ha: boolean): PlanPart {
    if (phaseOf(part) === 'start') {
        return compiled;
    }
    // Without rolling upgrades the phase is read and means nothing: a project can switch them off and keep its snippets.
    if (!ha) {
        return compiled;
    }
    if (isRename(part)) {
        throw new Error('column-rename carries both phases: at start it adds the new column and keeps the two the same, at finish it drops the old one. Leave "phase: finish" out. '
            + 'A plain rename in one phase would break the older or the new version of the application.');
    }
    return { ...compiled, phase: 'finish' };
}

function compilePart(part: Part, checksum: string, phases: Phases = { ha: false, prefix: 'mig_', unused: [], notes: [] }): PlanPart {
    const todo = part.entries.find(isTodoEntry);
    if (todo) {
        throw new Error(`a todo is left: ${todo.text}`);
    }
    const batchEntry = part.entries.find(isBatchEntry);
    const batch = batchEntry ? batchOf(batchEntry, part) : undefined;
    const expectRows = part.entries.find(isExpectRowsEntry);
    const retired = part.entries.find(isRetiredEntry)?.reason;
    const formerNames = part.entries.filter(isFormerNamesEntry).flatMap(entry => entry.names);
    const stop = part.entries.find(isStopEntry);
    const doc = part.entries.find(isDocEntry)?.text.trimEnd();
    const construct = retired === undefined && stop === undefined ? constructOf(part) : undefined;
    const steps = stop ? [] : stepsOf(part, phases);
    // An operation that is generated in another form with rolling upgrades does something else than its plain form, and says so.
    const inPhases = phases.ha && !phases.stopped && generatedInstead(part) !== undefined;
    const administratorText = construct === undefined ? undefined : (inPhases ? ADMINISTRATOR_TEXTS_IN_PHASES[construct] : undefined) ?? ADMINISTRATOR_TEXTS[construct];
    const renameWithoutDescription = steps.some(step => step.phase !== undefined) ? undescribedRename(part, phases) : undefined;
    return {
        name: part.name,
        checksum,
        ...(renameWithoutDescription ? { renameWithoutDescription } : {}),
        ...(doc ? { doc } : {}),
        ...(administratorText ? { administratorText } : {}),
        ...(formerNames.length > 0 ? { formerNames } : {}),
        ...(retired ? { retired } : {}),
        ...conditionsOf(part),
        ...(stop ? { stop: stop.message.trimEnd() } : {}),
        ...(expectRows ? { expectRows: rangeOf(expectRows, part) } : {}),
        ...(batch ? { batch } : {}),
        steps: steps.map(step => (batch ? { ...step, outsideTransaction: true } : step)),
    };
}

/**
 * The rename of a column that is generated in two phases and says nothing about its new column, in a snippet that a
 * rolling upgrade can run: the three names, for those who know the column before the part.
 */
function undescribedRename(part: Part, phases: Phases): PlanPart['renameWithoutDescription'] {
    const rename = part.entries.filter(isActionEntry).find(entry => actionName(entry) === 'column-rename');
    const uid = AstUtils.getContainerOfType(part, isSnippet)?.entries.find(isUidEntry)?.value;
    if (!rename || phases.ranBefore?.has(uid ?? '')) {
        return undefined;
    }
    const [table, from, to] = ['table', 'from', 'to'].map(each => asName(parameter(rename, each))!);
    return newColumnOf(part, table, to) === undefined ? { table, from, to } : undefined;
}

/** A part that runs in portions: only an update or a delete of MigQL, to whose condition the script adds the range of a portion. */
function batchOf(entry: BatchEntry, part: Part): PlanBatch {
    if (entry.size < 1) {
        throw new Error(`"batch: ${entry.size} by ${entry.column}" has no rows in a portion. Write a number above 0.`);
    }
    const statement = part.entries.find(isDoEntry)?.statement;
    if (!isUpdate(statement) && !isDelete(statement)) {
        throw new Error('"batch" belongs to a part with one update or delete of MigQL. ' +
            'The script adds the range of each portion to its condition, so native SQL, insert, upsert and actions cannot run in portions.');
    }
    const column = name(entry.column);
    return { size: entry.size, table: name(statement.table), column, key: `${name(statement.alias ?? statement.table)}.${column}`, ...batched(statement) };
}

/** The bounds of `expect-rows`, which the check of the snippet found valid, on a part that changes rows. */
function rangeOf(entry: ExpectRowsEntry, part: Part): NonNullable<PlanPart['expectRows']> {
    if (!changesRows(part)) {
        throw new Error('"expect-rows" belongs to a part that changes rows: insert, update, delete, upsert or native SQL.');
    }
    return boundsOf(entry);
}

/** A part whose statement changes rows: a data statement of MigQL, or native SQL, of which only the database knows. */
function changesRows(part: Part): boolean {
    const statement = part.entries.find(isDoEntry)?.statement;
    return part.entries.some(entry => isNativeEntry(entry) || isInsertEntry(entry) || isUpsertEntry(entry))
        || isInsert(statement) || isUpdate(statement) || isDelete(statement);
}

function stepsOf(part: Part, phases: Phases): PlanPart['steps'] {
    // A part that the author put into the phase finish is generated plain: all of it runs there.
    const steps = generateSteps(part, {
        phases: phases.ha && !phases.stopped && phaseOf(part) === 'start', prefix: phases.prefix,
        uniqueOf: (table, column) => uniqueOfColumn(phases.install ?? [], table, column),
    });
    const inPhases = steps.some(step => step.phase !== undefined);
    const native = part.entries.some(isNativeEntry);
    if (native) {
        checkIsOneStatement(steps[0].sql, phases.oldStrings ?? false);
    }
    const columns = [...new Set([...columnsChangedBy(part), ...(steps.length === 1 ? columnsChangedByNative(steps[0].sql) : []), ...(inPhases ? columnsRenamedBy(part) : [])])];
    const dropped = tablesDroppedBy(part);
    const creates = steps.length === 1 ? tablesCreatedBy(steps[0].sql) : [];
    // A materialized view that goes is named like a table that goes: what is built on it is in the way of the step.
    const tables = [...dropped, ...(steps.length === 1 ? materializedViewsDroppedBy(steps[0].sql) : [])];
    return steps.map(step => ({
        sql: step.sql, outsideTransaction: step.outsideTransaction ?? false,
        ...(step.cleanup ? { cleanup: step.cleanup } : {}),
        ...(step.undo ? { undo: step.undo } : {}),
        // The views that use a column go right before the step that takes it away, which is the last one of an action in two phases.
        ...(columns.length > 0 && (!inPhases || step.phase === 'finish') ? { columns } : {}),
        ...(tables.length > 0 ? { tables } : {}),
        ...(creates.length > 0 ? { creates } : {}),
        ...(step.renamed ? { renamed: step.renamed } : {}),
        ...(step.phase ? { phase: step.phase } : {}),
        ...(native && phases.oldStrings ? { strings: 'off' as const } : {}),
    }));
}

/** The column that a statement under do drops or gives another type, as `table.column`. PostgreSQL refuses both while a view uses it. */
function columnsChangedBy(part: Part): string[] {
    const statement = part.entries.find(isDoEntry)?.statement;
    if (!isAlterTable(statement)) {
        return [];
    }
    const action = statement.action;
    const changed = isDropColumn(action) || (isAlterColumn(action) && isSetType(action.change));
    return changed ? [`${statement.table}.${action.column}`] : [];
}

/**
 * The columns that one statement of SQL drops or gives another type, as `table.column`: what a native part says in the
 * clear, with `alter table`. A block of code says nothing that the build reads, and a view stays in its way.
 */
function columnsChangedByNative(sql: string): string[] {
    interface Alter { relation?: { relname?: string }, cmds?: Array<{ AlterTableCmd?: { subtype?: string, name?: string } }> }
    try {
        const alter = (parseSync(sql).stmts?.[0]?.stmt as { AlterTableStmt?: Alter } | undefined)?.AlterTableStmt;
        const table = alter?.relation?.relname;
        return table === undefined ? [] : (alter?.cmds ?? []).flatMap(({ AlterTableCmd: command }) =>
            command?.name !== undefined && (command.subtype === 'AT_AlterColumnType' || command.subtype === 'AT_DropColumn') ? [`${table}.${command.name}`] : []);
    } catch {
        return [];
    }
}

/**
 * The table that a statement creates, of MigQL or native: `create table`. A view of that name that `schema/` no longer
 * has is in its way, and views go after the snippets. A text that the parser does not read creates nothing here.
 */
function tablesCreatedBy(sql: string): string[] {
    try {
        const created = (parseSync(sql).stmts?.[0]?.stmt as { CreateStmt?: { relation?: { relname?: string } } } | undefined)?.CreateStmt?.relation?.relname;
        return created === undefined ? [] : [created];
    } catch {
        return [];
    }
}

/**
 * The materialized views that a native statement drops. PostgreSQL refuses that while a view is built on one, and a
 * view is of `schema/`: the run takes it away before the step, as it does for a table that goes.
 */
function materializedViewsDroppedBy(sql: string): string[] {
    try {
        const drop = (parseSync(sql).stmts?.[0]?.stmt as { DropStmt?: { removeType?: string, objects?: Array<{ List?: { items?: Array<{ String?: { sval?: string } }> } }> } } | undefined)?.DropStmt;
        return drop?.removeType === 'OBJECT_MATVIEW' ? (drop.objects ?? []).flatMap(object => object.List?.items?.at(-1)?.String?.sval ?? []) : [];
    } catch {
        return [];
    }
}

/** The table that a statement under do drops. PostgreSQL refuses that while a view reads the table. */
function tablesDroppedBy(part: Part): string[] {
    const statement = part.entries.find(isDoEntry)?.statement;
    return isDropTable(statement) ? [statement.name] : [];
}

/** The column that a rename in two phases drops at its end, as `table.column`: a view that still uses it goes before that step. */
function columnsRenamedBy(part: Part): string[] {
    const rename = part.entries.filter(isActionEntry).find(entry => actionName(entry) === 'column-rename');
    return rename ? [`${asName(parameter(rename, 'table'))}.${asName(parameter(rename, 'from'))}`] : [];
}

/** Native SQL is sent as one statement. Whether it is one is asked of PostgreSQL's own parser. */
function checkIsOneStatement(sql: string, oldStrings: boolean): void {
    let statements: number;
    try {
        statements = parseSync(sql).stmts?.length ?? 0;
    } catch (error) {
        // The reader of the build knows the standard way alone. A text that only the old way can read, such as one
        // with a quote behind a backslash, stops it; with an E before it both ways read it.
        const old = oldStrings && sql.includes('\\') ? '. The build reads a backslash in an ordinary text the standard way, also in a project with '
            + `postgresql.native-sql.standard-conforming-strings: off. Write a text with a backslash with an E before it, which both ways read the same. See ${BACKSLASH_PAGE}` : '';
        const position = (error as { sqlDetails?: { cursorPosition?: number } }).sqlDetails?.cursorPosition;
        throw new UnreadableNative(`PostgreSQL cannot read the native SQL: ${error instanceof Error ? error.message : String(error)}${old}`, sql, position);
    }
    if (statements !== 1) {
        throw new Error(`the native SQL has ${statements} statements. A part is one statement or one block; write two parts.`);
    }
}

