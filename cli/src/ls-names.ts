import * as fs from 'node:fs';
import * as path from 'node:path';
import { closeNames, type Database, type DatabaseProvider, type SchemaNames, type SchemaObjects } from '@openbrod/migace-core';
import { partsOfSnippet, placeInText, readReleases, RENAME_WITHOUT_DESCRIPTION, type SnippetPart, statementsOf } from '@openbrod/migace-migql';
import {
    copyLine, doneParts, type Failure, hasLedger, loadStatements, type MissingName, openForNames, type PartToRun, psqlCommand, runParts, StatementFailed, statesOfParts, withoutRestrict,
} from '@openbrod/migace-postgresql';
import { checkAgain, onAsked, onClosed, onEdited, onSaved, onTyped, openFiles, refreshColours, showProgress, type StartedServer, typedText, uriOfFile } from '@openbrod/migace-migql/server';
import { slashes } from './compile-command.js';
import { UsageError } from './errors.js';
import type { ProjectsOfAnEditor } from './ls-findings.js';
import { partsBefore, partsBehind, partsOfEdited, type SnippetOfTimeline, type TimelineOptions } from './names-timeline.js';
import { keyOf, SchemaStates } from './schema-states.js';
import { haOf, ranBeforeRolling } from './ha.js';
import { compileOptionsOf, type Project } from './project.js';
import { descriptionFor } from './rename-description.js';
import { findProject } from './settings.js';
import { type Baseline, findBaselines } from './test-command.js';

/** Where an editor keeps the states of the schema of a project, below the folder of the project. Nothing of it is committed. */
export const STATE_FOLDER = '.migace/state';

/** The form of a kept state. Another number, and no state of before is used. */
const STATE_FORMAT = 2;

type Range = { start: { line: number, character: number }, end: { line: number, character: number } };

/** A finding about names as an editor takes it. 1 is an error, 3 a note. `code` and `data` are for a quick fix. */
export interface NameFinding {
    range: Range;
    severity: 1 | 3;
    message: string;
    source: 'MIG-Ace names';
    code?: string;
    data?: unknown;
}

/**
 * Text whose names are not checked, for a reason that lasts: an editor shows it grey. In the protocol that is a
 * finding of the kind "hint", 4, with the tag "unnecessary", 1; it stands in no list of problems.
 */
export interface GreyText {
    range: Range;
    severity: 4;
    tags: [1];
    message: string;
    source: 'MIG-Ace names';
}

/**
 * What is grey in a snippet: each part that the run did not reach, and the whole text of a snippet whose names are
 * not checked at all. Names that are switched off leave the text as it is: the author, or a limit, decided that.
 */
export function greyOf(found: NamesOfASnippet, text: string | undefined): GreyText[] {
    const grey = (range: Range, message: string): GreyText => ({ range, severity: 4, tags: [1], message, source: 'MIG-Ace names' });
    if (found.off) {
        return [];
    }
    if (found.unchecked !== undefined) {
        const lines = (text ?? '').split('\n');
        return text === undefined ? []
            : [grey({ start: { line: 0, character: 0 }, end: { line: lines.length - 1, character: lines.at(-1)!.length } }, `The names of this snippet are not checked: ${sentence(found.unchecked)}`)];
    }
    return found.parts.flatMap((range, index) => (found.reached?.[index] === false ? [grey(range, 'The names of this part are not checked.')] : []));
}

/** What an editor knows about the names in a snippet. */
export interface NamesOfASnippet {
    /** The names that each part meets, by the index of the part. Empty when the names are not checked. */
    before: Array<SchemaNames | undefined>;
    /** The constraints, indexes and sequences that each part meets, by the index of the part. */
    objects?: Array<SchemaObjects | undefined>;
    /** Where each part stands, by its index: an editor finds the part of a place with it. */
    parts: Range[];
    /** The names behind each part that ran here, by the index of the part. */
    after?: Array<SchemaNames | undefined>;
    /** The names before the snippet and behind it, with what else the schema has there: the rows of test data meet these. Behind a run that stopped the end is not known. */
    start?: SchemaNames;
    end?: SchemaNames;
    startObjects?: SchemaObjects;
    endObjects?: SchemaObjects;
    /** Whether the run reached each part: the names of a part that it did not reach are not checked. */
    reached?: boolean[];
    findings: NameFinding[];
    /** Why the names of the snippet are not checked at all. */
    unchecked?: string;
    /** The names are switched off: by the setting, or by the language server for this run of the editor. */
    off?: true;
    /** Where the state before the snippet came from. */
    from?: 'memory' | 'disk' | 'built';
    /** Whether a part of another snippet runs behind this one: an edit here can break it. */
    followed?: boolean;
}

const unchecked = (reason: string): NamesOfASnippet => ({ before: [], parts: [], findings: [], unchecked: reason });

/**
 * The names of tables and columns for the snippets that an editor has open: for each part of a snippet the names
 * that exist when a run reaches it. The state before the snippet is built once in a PostgreSQL of the process, from
 * the baseline without its rows and the parts of every snippet before it, and kept; the parts of the snippet run on
 * it in a transaction that is taken back.
 */
export class NamesOfAnEditor {
    private readonly states = new Map<string, SchemaStates>();
    /** The projects whose names the language server switched off, with the reason. */
    private readonly switchedOff = new Map<string, string>();
    /** What the ledger of the state in memory has as done, by the folder of the project. */
    private readonly done = new Map<string, { key: string, done: Map<string, Set<string> | 'all'> }>();
    private readonly dumps = new Map<string, { mtimeMs: number, size: number, text: string, digest: string }>();
    private readonly timer: (seconds: number) => { expired: Promise<void>, stop: () => void };
    private readonly memory: () => number;

    /** `timer` and `memory` are for a test: a time limit that runs out, and the megabytes that the process uses. */
    constructor(private readonly databases: DatabaseProvider, private readonly projects: ProjectsOfAnEditor, options: { timer?: NamesOfAnEditor['timer'], memory?: () => number } = {}) {
        this.timer = options.timer ?? (seconds => {
            let stop = () => undefined as void;
            const expired = new Promise<void>(resolve => {
                const waiting = setTimeout(resolve, seconds * 1000);
                waiting.unref();
                stop = () => clearTimeout(waiting);
            });
            return { expired, stop };
        });
        this.memory = options.memory ?? (() => process.memoryUsage().rss / 1024 / 1024);
    }

    /**
     * The names in a snippet file of the project in a folder. `texts` gives the text of a file that is open in the
     * editor. `shown` takes the names when they are there, and is awaited: with the state in memory that is before
     * anybody else reads the project, so that showing them does not wait for the compile of the project either.
     */
    async of(folder: string, file: string, texts: (file: string) => string | undefined, shown: (names: NamesOfASnippet) => Promise<void> = () => Promise.resolve()): Promise<NamesOfASnippet> {
        const refused = (error: unknown): NamesOfASnippet => {
            if (error instanceof UsageError) {
                return unchecked(error.message);
            }
            throw error;
        };
        const andShown = async (names: NamesOfASnippet): Promise<NamesOfASnippet> => {
            await shown(names);
            return names;
        };
        // One reader of the project at a time. With the state in memory the names take a moment, so they are worked
        // out and shown at once, before the compile of the project for its findings gets its turn: an edit does not
        // wait for that. A state that has to be built or restored takes long, and the others go on meanwhile.
        const first = await this.projects.exclusive(async () => {
            try {
                const read = await this.read(folder, file, texts);
                if ('before' in read) {
                    return read;
                }
                const plan = this.planOf(read);
                return this.statesOf(read.project.settings.folder).inMemory(plan.key) ? await andShown(await this.worked(read, plan, file, texts)) : { read, plan };
            } catch (error) {
                return refused(error);
            }
        });
        if ('read' in first) {
            return andShown(await this.worked(first.read, first.plan, file, texts).catch(refused));
        }
        // What was worked out with the state in memory is shown already.
        return first.from === 'memory' ? first : andShown(first);
    }

    /**
     * What a snippet, as it is typed, does to the snippets behind it: an edit can take away what a later part needs.
     * The run goes on behind the parts of the snippet, through the parts of the snippets behind it, to the first part
     * that fails: a name that PostgreSQL misses there is an error at the name, another failure a note at the part,
     * each for the file of its snippet, open in the editor or not. `files` are the snippets behind the edited one:
     * what was found in them before holds no longer.
     *
     * Nothing is worked out without the state before the snippet in memory, where `of` leaves it: this builds no state.
     */
    async behind(folder: string, file: string, texts: (file: string) => string | undefined): Promise<{ files: string[], findings: Map<string, NameFinding[]> } | undefined> {
        return this.projects.exclusive(async () => {
            const read = await this.read(folder, file, texts).catch(error => {
                if (error instanceof UsageError) {
                    return undefined;
                }
                throw error;
            });
            if (!read || 'before' in read) {
                return undefined;
            }
            const { project, prefix, snippets, target, migrations } = read;
            const { schema, options, key } = this.planOf(read);
            const database = this.statesOf(project.settings.folder).memory(key);
            if (!database) {
                return undefined;
            }
            const done = await doneParts(database, schema, prefix);
            const edited = partsOfEdited(snippets, target, options(done));
            const behind = partsBehind(snippets, target, options(done));
            const fileOf = (name: string) => path.join(migrations, snippets.find(each => each.name === name)!.file);
            const findings = new Map<string, NameFinding[]>();
            const { stopped, before } = await statesOfParts(database, schema, prefix, [...edited, ...behind].map(each => each.run));
            const at = stopped && behind[stopped.part - edited.length];
            // A part that is not run here says why in its own file.
            if (stopped && at && !('skipped' in at.run)) {
                const part = snippets.find(each => each.name === at.snippet)!.parts.find(each => each.name === at.part)!;
                const absolute = fileOf(at.snippet);
                const text = texts(absolute) ?? fs.readFileSync(absolute, 'utf8');
                findings.set(absolute, [stopped.missing ? missing(part, stopped.missing, before[stopped.part], text) : failure(part, stopped, at.run, text)]);
            }
            return { files: [...new Set(behind.map(each => fileOf(each.snippet)))], findings };
        });
    }

    /** Ends every database. The kept states stay on the disk. */
    async close(): Promise<void> {
        await Promise.all([...this.states.values()].map(each => each.close()));
        this.states.clear();
    }

    /**
     * What the project says about a file, read while nobody else reads the project: its settings, its baseline, and
     * its snippets with their parts compiled. Or why the names of the file are not checked.
     */
    private async read(folder: string, file: string, texts: (file: string) => string | undefined) {
        const open = await this.projects.opened(folder, texts);
        if (!open) {
            return unchecked('the folder is no project');
        }
        const { project, loaded, migrations } = open;
        const relative = slashes(path.relative(migrations, file));
        if (!loaded.snippets.some(each => each.file === relative && !each.archived)) {
            // An archived snippet and a snippet file that lies elsewhere get everything that needs no names of the database.
            // No state is built for them: the reason is what the editor shows.
            const inside = (folder: string | undefined) => folder !== undefined && !path.relative(folder, file).startsWith('..') && !path.isAbsolute(path.relative(folder, file));
            if (file.endsWith('.migql.yaml') && inside(project.archive)) {
                return unchecked('the snippet is archived');
            }
            if (file.endsWith('.migql.yaml')) {
                return unchecked(`the file is outside ${slashes(path.relative(project.settings.folder, migrations))}/, the folder of the snippets of the project`);
            }
            return unchecked('the file is no snippet of the project');
        }
        if (project.settings.get<string>('editor.schema-state') === 'off') {
            return { ...unchecked('the setting editor.schema-state is off'), off: true as const };
        }
        if (this.switchedOff.has(project.settings.folder)) {
            return { ...unchecked(this.switchedOff.get(project.settings.folder)!), off: true as const };
        }
        const baseline = findBaselines(project).at(-1);
        if (!baseline) {
            return unchecked('the project has no baseline');
        }
        const prefix = project.settings.get<string>('ledger.prefix');
        const ha = project.settings.get<boolean>('ha.enabled');
        const releases = readReleases(project.releases).set.files;
        // The snippets that no rolling upgrade runs: the HA baseline has them. Where the project cannot say, every snippet counts as one that may run.
        const noRollingUpgrade = snippetsBeforeRolling(project);
        const snippets: Array<SnippetOfTimeline & { file: string }> = [];
        for (const source of loaded.snippets.filter(each => !each.archived)) {
            const compiled = await partsOfSnippet(source, loaded.problems, { ...compileOptionsOf(project), ranBeforeRolling: noRollingUpgrade });
            snippets.push({ ...compiled, file: source.file, release: releases.find(release => release.snippets.has(compiled.uid ?? ''))?.release });
        }
        return { project, baseline, prefix, ha, releases, snippets, migrations, target: snippets.find(each => each.file === relative)! };
    }

    /** The text of a file of a baseline with its digest, read again only when the file changed: a dump can be large. */
    private dumpOf(file: string): { text: string, digest: string } {
        const { mtimeMs, size } = fs.statSync(file);
        const known = this.dumps.get(file);
        if (known?.mtimeMs === mtimeMs && known.size === size) {
            return known;
        }
        const text = fs.readFileSync(file, 'utf8');
        const read = { mtimeMs, size, text, digest: keyOf(text) };
        this.dumps.set(file, read);
        return read;
    }

    /** What decides the state before the snippet, and its key. */
    private planOf(read: Exclude<Awaited<ReturnType<NamesOfAnEditor['read']>>, NamesOfASnippet>) {
        const { project, baseline, prefix, ha, releases, snippets, target } = read;
        const schema = project.settings.get<string>('postgresql.schema');
        const builtOn = (release: string): Set<string> => {
            const found = new Set<string>();
            const look = (name: string) => releases.find(each => each.release === name)?.basedOn.filter(each => !found.has(each)).forEach(each => {
                found.add(each);
                look(each);
            });
            look(release);
            return found;
        };
        const options = (done: Map<string, Set<string> | 'all'>): TimelineOptions => ({
            ha, builtOn, done: (uid, names) => {
                const parts = done.get(uid);
                return parts === 'all' || names.some(name => parts?.has(name));
            },
        });
        const dumps = baseline.files.map(each => this.dumpOf(each));
        // The states on the way to the one before the snippet: the baseline alone, and one behind each part before the
        // snippet. A state that is there is the start for a later one, and each key says everything that leads to its state.
        const before = partsBefore(snippets, target, options(new Map()));
        const chain = [keyOf([STATE_FORMAT, project.engine.text, schema, prefix, ha, baseline.name, dumps.map(each => each.digest)])];
        before.forEach(each => chain.push(keyOf([chain.at(-1), each.run])));
        return { schema, options, builtOn, dumps: dumps.map(each => each.text), key: chain.at(-1)!, chain, before };
    }

    private async worked(read: Exclude<Awaited<ReturnType<NamesOfAnEditor['read']>>, NamesOfASnippet>, plan: ReturnType<NamesOfAnEditor['planOf']>, file: string,
        texts: (file: string) => string | undefined): Promise<NamesOfASnippet> {
        const { project, baseline, prefix, snippets, target } = read;
        const { schema, options, dumps, key, chain } = plan;
        const root = project.settings.folder;
        // A baseline stands at a release. Where that release has its file, the file says what the baseline has run, and
        // no state is built to learn it. Without the file the ledger of the baseline says it, below.
        if (target.release !== undefined && read.releases.some(each => each.release === baseline.name)
            && (target.release === baseline.name || plan.builtOn(baseline.name).has(target.release))) {
            return unchecked(`the baseline ${baseline.name} has run this snippet`);
        }
        const off = (reason: string): NamesOfASnippet => {
            this.switchedOff.set(root, `${reason} Names are not checked until the editor is started again.`);
            return { ...unchecked(this.switchedOff.get(root)!), off: true };
        };
        const states = this.statesOf(root);
        const building = states.at(chain, async (database, from, keep) => {
            if (from < 0) {
                const refused = await loadWithoutRows(database, baseline, dumps, prefix);
                if (refused !== undefined) {
                    return refused;
                }
                if (!await hasLedger(database, schema, prefix)) {
                    return `the baseline ${baseline.name} has no ledger`;
                }
                // The baseline alone is a state of its own: whatever changes in the snippets, nobody loads the dump again.
                await keep(0);
            }
            await openForNames(database, schema, prefix);
            // What the baseline has done runs nothing; the parts behind the state that is there are the rest of the way.
            const runs = new Map(partsBefore(snippets, target, options(await doneParts(database, schema, prefix))).map(each => [`${each.snippet}\n${each.part}`, each]));
            const rest = plan.before.slice(Math.max(from, 0)).flatMap(each => runs.get(`${each.snippet}\n${each.part}`) ?? []);
            const { stopped } = await runParts(database, schema, prefix, rest.map(each => each.run));
            if (!stopped) {
                return undefined;
            }
            const at = rest[stopped.part];
            return `${at.snippet}, part ${at.part} ${'skipped' in at.run ? 'is not run' : 'fails'} in the database of the editor: ${stopped.message}`;
        });
        const seconds = project.settings.get<number>('editor.schema-state-seconds');
        const limit = this.timer(seconds);
        const state = await Promise.race([building, limit.expired.then(() => 'late' as const)]);
        limit.stop();
        if (state === 'late') {
            // What is being built is not needed any more: its database goes when it is there.
            void building.catch(() => undefined).then(() => states.close());
            return off(`building the schema took longer than ${seconds} seconds, the limit of editor.schema-state-seconds.`);
        }
        if ('failed' in state) {
            return unchecked(state.failed);
        }
        if (state.from === 'disk') {
            await openForNames(state.database, schema, prefix);
        }
        // The ledger of a state does not change: it is asked once for the state, not for every edit.
        const known = this.done.get(root);
        const done = known?.key === key && state.from === 'memory' ? known.done : await doneParts(state.database, schema, prefix);
        this.done.set(root, { key, done });
        const compiled = target.parts.filter(part => part.compiled !== undefined);
        if (compiled.length > 0 && compiled.every(part => options(done).done(target.uid ?? '', [part.name, ...(part.compiled!.formerNames ?? [])]))) {
            return unchecked(`the baseline ${baseline.name} has run this snippet`);
        }
        const edited = partsOfEdited(snippets, target, options(done));
        const run = await statesOfParts(state.database, schema, prefix, edited.map(each => each.run));
        const megabytes = project.settings.get<number>('editor.schema-state-memory');
        if (this.memory() > megabytes) {
            await states.close();
            return off(`the language server uses more than ${megabytes} MB of memory, the limit of editor.schema-state-memory.`);
        }
        const before: Array<SchemaNames | undefined> = target.parts.map(() => undefined);
        const objects: Array<SchemaObjects | undefined> = target.parts.map(() => undefined);
        const after: Array<SchemaNames | undefined> = target.parts.map(() => undefined);
        const reached = target.parts.map(() => true);
        const last = run.stopped?.part ?? edited.length;
        edited.forEach((each, place) => {
            if (each.index !== undefined) {
                // A part whose condition asks for rows was run and taken back: it is checked, and it leaves nothing behind.
                const tried = place < last && run.undecided.includes(place);
                const ran = place < last && !tried && !run.leftOut.includes(place);
                before[each.index] = run.before[place];
                objects[each.index] = run.objects[place];
                after[each.index] = ran ? run.before[place + 1] ?? run.after : undefined;
                reached[each.index] &&= ran || tried || place === last;
            }
        });
        const text = texts(file) ?? fs.readFileSync(file, 'utf8');
        // One sentence at every part of this snippet with a condition: what the editor took, and why.
        const findings: NameFinding[] = edited.flatMap((each, place): NameFinding[] => {
            if (each.index === undefined || place >= last || 'skipped' in each.run || each.run.when === undefined) {
                return [];
            }
            const part = target.parts[each.index];
            if (run.leftOut.includes(place)) {
                return [note(part, 'The condition of this part does not hold in the state before it: the part is left out here, and its names are not checked.')];
            }
            if (!run.undecided.includes(place)) {
                return [note(part, 'The condition of this part holds in the state before it: the part runs here.')];
            }
            const failed = run.failed.find(each => each.part === place);
            return [
                note(part, 'The condition of this part asks for rows, and the database of the editor has none: the part is checked as one that runs, and what it changes is not there for the parts behind it.'),
                ...(failed?.missing ? [missing(part, failed.missing, run.before[place], text, run.objects[place])] : failed ? [failure(part, failed, each.run, text)] : []),
            ];
        });
        // M7.21: a rename in two phases builds its column from what its part says. What the column has before the part, and the part does not say, would be lost.
        for (const { part: place, table } of run.models) {
            const each = edited[place];
            const part = each.index === undefined ? undefined : target.parts[each.index];
            const rename = part?.compiled?.renameWithoutDescription;
            const missing = rename && table ? await descriptionFor(table, rename) : undefined;
            if (part && missing) {
                findings.push({ range: actionOf(part, text), severity: 1, message: missing.message, source: 'MIG-Ace names', code: RENAME_WITHOUT_DESCRIPTION,
                    ...(missing.newColumn ? { data: { newColumn: missing.newColumn } } : {}) });
            }
        }
        if (run.stopped) {
            const at = edited[run.stopped.part];
            const behind = edited.slice(run.stopped.part + 1).find(each => each.index !== undefined);
            const fails = 'fails in the database of the editor';
            if (at.index !== undefined) {
                const part = target.parts[at.index];
                if (run.stopped.missing) {
                    findings.push(missing(part, run.stopped.missing, run.before[run.stopped.part], text, run.objects[run.stopped.part]));
                } else if (!('skipped' in at.run) && !run.stopped.transaction) {
                    findings.push(failure(part, run.stopped, at.run, text));
                }
                if (behind) {
                    const why = 'skipped' in at.run ? sentence(at.run.skipped) : `this part ${fails}${run.stopped.transaction ? `: ${run.stopped.message}` : '.'}`;
                    findings.push(note(part, `The names in the parts behind this part are not checked: ${why}`));
                }
            } else if (behind) {
                // A part of another snippet, or a step that waited for the phase finish, stands between the two phases of this snippet.
                findings.push(note(target.parts[behind.index!], `The names of this part and of the parts behind it are not checked: ${at.snippet}, part ${at.part} ${fails}${run.stopped.missing ? '.' : `: ${run.stopped.message}`}`));
            }
        }
        return { before, objects, after, reached, start: run.before[0], startObjects: run.objects[0], end: run.after, endObjects: run.objectsAfter,
            parts: target.parts.map(part => part.range), findings, from: state.from, followed: partsBehind(snippets, target, options(done)).length > 0 };
    }

    private statesOf(folder: string): SchemaStates {
        const states = this.states.get(folder) ?? new SchemaStates(this.databases, path.join(folder, STATE_FOLDER));
        this.states.set(folder, states);
        return states;
    }
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** The statements of a baseline without the rows of the application: the names need the structure only, and the ledger. */
async function loadWithoutRows(database: Database, baseline: Baseline, texts: string[], prefix: string): Promise<string | undefined> {
    for (const [index, raw] of texts.entries()) {
        const shown = `${baseline.name}/${path.basename(baseline.files[index])}`;
        const text = withoutRestrict(raw);
        if (copyLine(text) !== undefined || psqlCommand(text)) {
            return `the baseline ${shown} cannot be loaded: mig test says why`;
        }
        const ofTheLedger = new RegExp(`^insert\\s+into\\s+(?:(?:"[^"]+"|[^\\s."]+)\\.)?"?${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
        try {
            const statements = statementsOf(text).filter(statement => !/^insert\s/i.test(statement.sql) || ofTheLedger.test(statement.sql));
            await loadStatements(database, statements.map(statement => ({ ...statement, file: shown })));
        } catch (error) {
            const line = error instanceof StatementFailed ? `:${error.statement.line}` : '';
            return `the baseline ${shown}${line} cannot be loaded: ${(error as Error).message}`;
        }
    }
    return undefined;
}

/** The name of a part: behind the dash of its list entry. */
function nameOf(part: SnippetPart): Range {
    const { line, character } = part.range.start;
    return { start: { line, character: character + 2 }, end: { line, character: character + 2 + part.name.length } };
}

/** The key of the action of a part, `column-rename`, in the text of its file: the place of a finding about the action. */
function actionOf(part: SnippetPart, text: string): Range {
    const lines = text.split(/\r?\n/);
    for (let line = part.range.start.line; line <= part.range.end.line && line < lines.length; line++) {
        const found = /^(\s*)column-rename:/.exec(lines[line]);
        if (found) {
            return { start: { line, character: found[1].length }, end: { line, character: found[1].length + 'column-rename'.length } };
        }
    }
    return nameOf(part);
}

/** The snippets that the HA baseline of the project has. Nothing where the project has no rolling upgrades, or cannot say. */
function snippetsBeforeRolling(project: Project): ReadonlySet<string> | undefined {
    try {
        const ha = haOf(project);
        return ha && ranBeforeRolling(ha);
    } catch {
        return undefined;
    }
}

const note = (part: SnippetPart, message: string): NameFinding => ({ range: nameOf(part), severity: 3, message, source: 'MIG-Ace names' });

/**
 * The error for a part that PostgreSQL refuses for another reason than a name, with what PostgreSQL said. It stands at
 * the place that PostgreSQL names, where the statement is in the text of the part as it was sent, and else at the part.
 */
function failure(part: SnippetPart, failed: Failure, run: PartToRun, text: string): NameFinding {
    // The database of the editor runs a part inside a transaction, and a run of the script does not: this failure is of the editor alone.
    if (failed.transaction) {
        return note(part, `This part fails in the database of the editor: ${failed.message}`);
    }
    const sent = failed.at && 'steps' in run ? run.steps[failed.at.step].sql : undefined;
    const place = sent === undefined ? undefined : placeInText(text.split('\n'), part.range.start.line, part.range.end.line, sent, failed.at!.position - 1);
    const range = place ? { start: { line: place.line, character: place.character }, end: { line: place.line, character: place.character + place.length } } : nameOf(part);
    return { range, severity: 1, message: `This part fails in the database of the editor: ${failed.message}`, source: 'MIG-Ace names' };
}

const wordOf = (name: string) => new RegExp(`(?<![A-Za-z0-9_])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`, 'i');

/** The error for a name that PostgreSQL did not find in a part: at the name in the text of the part, with the names that are close. */
function missing(part: SnippetPart, found: MissingName, names: SchemaNames, text: string, objects?: SchemaObjects): NameFinding {
    const lines = text.split('\n');
    const body = lines.slice(part.range.start.line + 1, part.range.end.line + 1);
    // PostgreSQL calls a sequence that it does not find a relation, as it calls a table. The words before the name say which it is.
    const isSequence = found.kind === 'table' && new RegExp(`next\\s+value\\s+for\\s+"?${found.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"?(?![A-Za-z0-9_])`, 'i').test(body.join('\n'));
    const name: MissingName = isSequence ? { kind: 'sequence', name: found.name } : found;
    let range = nameOf(part);
    for (const [offset, line] of body.entries()) {
        const found = wordOf(name.name).exec(line);
        if (found) {
            const at = part.range.start.line + 1 + offset;
            range = { start: { line: at, character: found.index }, end: { line: at, character: found.index + name.name.length } };
            break;
        }
    }
    const used = [...names.keys()].filter(table => wordOf(table).test(body.join('\n')));
    const candidates = name.kind === 'table' ? [...names.keys()]
        : name.kind === 'index' ? [...objects?.indexes.keys() ?? []]
        : name.kind === 'sequence' ? [...objects?.sequences ?? []]
        : name.kind === 'constraint' ? [...(name.table !== undefined ? objects?.constraints.get(name.table) ?? [] : [...objects?.constraints.values() ?? []].flat())]
        : [...new Set((name.table !== undefined && names.has(name.table) ? [name.table] : used.length > 0 ? used : [...names.keys()]).flatMap(table => [...names.get(table)!.keys()]))];
    const close = closeNames(name.name, candidates);
    const meant = close.length === 0 ? '' : ` Did you mean ${close.length === 1 ? close[0] : `${close.slice(0, -1).join(', ')} or ${close.at(-1)!}`}?`;
    const says = name.kind === 'table' ? `The table ${name.name} does not exist when this part runs.`
        : name.kind === 'index' ? `The index ${name.name} does not exist when this part runs.`
        : name.kind === 'sequence' ? `The sequence ${name.name} does not exist when this part runs.`
        : name.kind === 'constraint' ? `The table ${name.table ?? ''} has no constraint ${name.name} when this part runs.`
        : name.table !== undefined ? `The table ${name.table} has no column ${name.name} when this part runs.`
            : `The column ${name.name} does not exist when this part runs.`;
    return { range, severity: 1, message: says + meant, source: 'MIG-Ace names' };
}

const SNIPPET_ENDING = '.migql.yaml';

/** What an editor is told about the names of a file, with the notification `migace/names`. */
export interface StateOfNames {
    uri: string;
    /**
     * `waiting`: the file is open, and its names start with its first edit or when the author has looked at it for a time.
     * `building`: not checked yet. `checked`. `unchecked`: not checked, for the reason. `off`: switched off, for the reason.
     */
    state: 'waiting' | 'building' | 'checked' | 'unchecked' | 'off';
    reason?: string;
}

/**
 * Lets a language server check and complete the names of tables and columns: when the author has typed in a snippet,
 * and has paused for a moment, the names that its parts meet are worked out, the findings about them are shown with
 * the other findings of the file, and completion gets the names. One file is worked on at a time, because a project
 * has one database. The editor is told with `migace/names` how far the names of a file are.
 *
 * An edit can break a snippet behind the edited one: when the author has paused for the time `pauseBehind`, the run
 * goes on through the snippets behind the file, and what fails there is shown in its own file, open or not.
 *
 * A snippet that is only opened costs nothing: an author who opens ten files to find one gets ten plain files. The
 * names of a file start with its first edit, or when the author has looked at it for the time `look`: the file that
 * is looked at is the one about which the editor asked last.
 */
export function showNames(server: StartedServer, names: NamesOfAnEditor, pause = 150, look = 5000, pauseBehind = 1000): void {
    const findings = server.migql.validation.NameFindings;
    const left = server.migql.validation.BehindFindings;
    const known = server.migql.lsp.NamesOfParts;
    const connection = server.shared.lsp.Connection;
    const waiting = new Map<string, ReturnType<typeof setTimeout>>();
    const told = new Map<string, StateOfNames>();
    const said = new Set<string>();
    let working: Promise<void> = Promise.resolve();

    const tell = (state: StateOfNames): void => {
        if (JSON.stringify(told.get(state.uri)) !== JSON.stringify(state)) {
            told.set(state.uri, state);
            void connection?.sendNotification('migace/names', state);
        }
    };
    /** Works out the names of a file and shows them. Says whether another snippet stands behind the file. */
    const check = async (file: string): Promise<boolean> => {
        const folder = findProject(path.dirname(file));
        if (folder === undefined) {
            return false;
        }
        let followed = false;
        const uri = uriOfFile(file);
        let done = (): void => undefined;
        if ((told.get(uri)?.state ?? 'waiting') === 'waiting') {
            tell({ uri, state: 'building' });
            done = showProgress(server, 'MIG-Ace: reading the names of the schema');
        }
        try {
            await names.of(folder, file, each => typedText(server, each), async found => {
                followed = found.followed === true;
                known.set(uri, found.unchecked === undefined ? { parts: found.parts, before: found.before, objects: found.objects, after: found.after, reached: found.reached, start: found.start, end: found.end, startObjects: found.startObjects, endObjects: found.endObjects } : undefined);
                tell({ uri, state: found.off ? 'off' : found.unchecked === undefined ? 'checked' : 'unchecked', ...(found.unchecked === undefined ? {} : { reason: found.unchecked }) });
                if (found.off && !said.has(found.unchecked!)) {
                    said.add(found.unchecked!);
                    // A message that asks nothing: 3 is the kind "information" of the protocol.
                    void connection?.sendNotification('window/showMessage', { type: 3, message: `MIG-Ace does not check the names of tables and columns: ${found.unchecked!}` });
                }
                const shown = [...found.findings, ...greyOf(found, typedText(server, file))];
                // What the names of the file itself give is newer than what an edit of an earlier snippet left in it.
                await checkAgain(server, [...new Set([...findings.set([uri], new Map(shown.length > 0 ? [[uri, shown]] : [])), ...left.set([uri], new Map())])]);
                // A name that is checked has a colour: the editor asks for the colours again.
                refreshColours(server);
            });
        } catch (error) {
            // A defect here must not end the server: the checks of the file itself go on.
            connection?.console.error(`MIG-Ace could not work out the names of ${file}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
        } finally {
            done();
        }
        return followed;
    };
    // An edit can break a snippet behind the edited one. When the author pauses, the run goes on through the snippets
    // behind it, and the first part that fails there is shown in its file, open or not.
    const behind = new Map<string, ReturnType<typeof setTimeout>>();
    const walk = async (file: string): Promise<void> => {
        const folder = findProject(path.dirname(file));
        try {
            // Behind a snippet of no project nothing stands.
            const found = folder === undefined ? undefined : await names.behind(folder, file, each => typedText(server, each));
            if (found) {
                await checkAgain(server, left.set(found.files.map(uriOfFile), new Map([...found.findings].map(([each, of]) => [uriOfFile(each), of]))));
            }
        } catch (error) {
            connection?.console.error(`MIG-Ace could not work out what the edit of ${file} does to the snippets behind it: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
        }
    };
    const scheduleWalk = (file: string): void => {
        clearTimeout(behind.get(file));
        behind.set(file, setTimeout(() => {
            behind.delete(file);
            working = working.then(() => walk(file));
        }, pauseBehind));
    };
    const schedule = (file: string, after = pause): void => {
        clearTimeout(waiting.get(file));
        // A walk that waits would hold this text back, and it is for the text before: it goes.
        clearTimeout(behind.get(file));
        waiting.set(file, setTimeout(() => {
            waiting.delete(file);
            // Behind the newest snippet nothing stands, and nobody walks: an edit there costs what it cost.
            working = working.then(() => check(file)).then(followed => (followed ? scheduleWalk(file) : undefined));
        }, after));
    };
    const isSnippetOfAProject = (file: string): boolean => file.endsWith(SNIPPET_ENDING) && findProject(path.dirname(file)) !== undefined;
    // Opening a snippet costs nothing: its names start with its first edit, or when the author has looked at it for a time.
    const started = new Set<string>();
    let looking: { file: string, timer?: ReturnType<typeof setTimeout> } | undefined;
    const start = (file: string, after = pause): void => {
        if (file.endsWith(SNIPPET_ENDING)) {
            started.add(file);
            schedule(file, after);
            // The look at this file has nothing left to start.
            clearTimeout(looking?.file === file ? looking.timer : undefined);
        }
    };
    const lookAt = (file: string | undefined): void => {
        if (looking?.file === file) {
            return;
        }
        clearTimeout(looking?.timer);
        looking = file === undefined ? undefined
            : { file, ...(started.has(file) || !isSnippetOfAProject(file) ? {} : { timer: setTimeout(() => start(file, 0), look) }) };
    };
    onEdited(server, file => start(file));
    onTyped(server, file => {
        if (!started.has(file) && isSnippetOfAProject(file)) {
            tell({ uri: uriOfFile(file), state: 'waiting' });
        }
    });
    onAsked(server, lookAt);
    onClosed(server, file => {
        // What was typed and not saved is gone: the snippets behind the file meet the file of the disk again.
        if (started.delete(file)) {
            scheduleWalk(file);
        }
        clearTimeout(waiting.get(file));
        waiting.delete(file);
        if (looking?.file === file) {
            lookAt(undefined);
        }
    });
    openFiles(server).filter(isSnippetOfAProject).forEach(file => tell({ uri: uriOfFile(file), state: 'waiting' }));
    onSaved(server, file => {
        // A snippet that is gone takes what was known about its names with it: a new file of its name starts without.
        if (file.endsWith(SNIPPET_ENDING) && !fs.existsSync(file)) {
            const uri = uriOfFile(file);
            known.set(uri, undefined);
            findings.set([uri], new Map());
            told.delete(uri);
        }
        // The project file, a file of schema/, a release file and a baseline decide the names of every snippet that is open.
        if (/\.(yaml|sql)$/.test(file)) {
            openFiles(server).filter(file => started.has(file)).forEach(file => schedule(file));
        }
        // A snippet that changed on the disk: what it does to the snippets behind it may be another thing now.
        // With the state before it in memory that costs a moment; without, nothing is done.
        if (file.endsWith(SNIPPET_ENDING)) {
            scheduleWalk(file);
        }
    });
}
