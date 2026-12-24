import * as fs from 'node:fs';
import * as path from 'node:path';
import { closeNames, type Database, type DatabaseProvider, type SchemaNames } from '@openbrod/migace-core';
import { partsOfSnippet, readReleases, type SnippetPart, statementsOf } from '@openbrod/migace-migql';
import {
    copyLine, doneParts, hasLedger, loadStatements, type MissingName, openForNames, psqlCommand, runParts, StatementFailed, statesOfParts, withoutRestrict,
} from '@openbrod/migace-postgresql';
import { checkAgain, onAsked, onClosed, onEdited, onSaved, onTyped, openFiles, refreshColours, showProgress, type StartedServer, typedText, uriOfFile } from '@openbrod/migace-migql/server';
import { slashes } from './compile-command.js';
import { UsageError } from './errors.js';
import type { ProjectsOfAnEditor } from './ls-findings.js';
import { partsBefore, partsOfEdited, type SnippetOfTimeline, type TimelineOptions } from './names-timeline.js';
import { keyOf, SchemaStates } from './schema-states.js';
import { findProject } from './settings.js';
import { type Baseline, findBaselines } from './test-command.js';

/** Where an editor keeps the states of the schema of a project, below the folder of the project. Nothing of it is committed. */
export const STATE_FOLDER = '.migace/state';

/** The form of a kept state. Another number, and no state of before is used. */
const STATE_FORMAT = 1;

type Range = { start: { line: number, character: number }, end: { line: number, character: number } };

/** A finding about names as an editor takes it. 1 is an error, 3 a note. */
export interface NameFinding {
    range: Range;
    severity: 1 | 3;
    message: string;
    source: 'MIG-Ace names';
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
    /** Where each part stands, by its index: an editor finds the part of a place with it. */
    parts: Range[];
    /** The names behind each part that ran here, by the index of the part. */
    after?: Array<SchemaNames | undefined>;
    /** Whether the run reached each part: the names of a part that it did not reach are not checked. */
    reached?: boolean[];
    findings: NameFinding[];
    /** Why the names of the snippet are not checked at all. */
    unchecked?: string;
    /** The names are switched off: by the setting, or by the language server for this run of the editor. */
    off?: true;
    /** Where the state before the snippet came from. */
    from?: 'memory' | 'disk' | 'built';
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
        const snippets: Array<SnippetOfTimeline & { file: string }> = [];
        for (const source of loaded.snippets.filter(each => !each.archived)) {
            const compiled = await partsOfSnippet(source, loaded.problems, { ha, ledgerPrefix: prefix });
            snippets.push({ ...compiled, file: source.file, release: releases.find(release => release.snippets.has(compiled.uid ?? ''))?.release });
        }
        return { project, baseline, prefix, ha, releases, snippets, target: snippets.find(each => each.file === relative)! };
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
        const key = keyOf([STATE_FORMAT, project.engine.text, schema, prefix, ha, baseline.name, dumps.map(each => each.digest),
            partsBefore(snippets, target, options(new Map())).map(each => each.run)]);
        return { schema, options, dumps: dumps.map(each => each.text), key };
    }

    private async worked(read: Exclude<Awaited<ReturnType<NamesOfAnEditor['read']>>, NamesOfASnippet>, plan: ReturnType<NamesOfAnEditor['planOf']>, file: string,
        texts: (file: string) => string | undefined): Promise<NamesOfASnippet> {
        const { project, baseline, prefix, snippets, target } = read;
        const { schema, options, dumps, key } = plan;
        const root = project.settings.folder;
        const off = (reason: string): NamesOfASnippet => {
            this.switchedOff.set(root, `${reason} Names are not checked until the editor is started again.`);
            return { ...unchecked(this.switchedOff.get(root)!), off: true };
        };
        const states = this.statesOf(root);
        const building = states.at(key, async database => {
            const refused = await loadWithoutRows(database, baseline, dumps, prefix);
            if (refused !== undefined) {
                return refused;
            }
            if (!await hasLedger(database, schema, prefix)) {
                return `the baseline ${baseline.name} has no ledger`;
            }
            await openForNames(database, schema, prefix);
            const before = partsBefore(snippets, target, options(await doneParts(database, schema, prefix)));
            const { stopped } = await runParts(database, schema, prefix, before.map(each => each.run));
            if (!stopped) {
                return undefined;
            }
            const at = before[stopped.part];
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
        const after: Array<SchemaNames | undefined> = target.parts.map(() => undefined);
        const reached = target.parts.map(() => true);
        const last = run.stopped?.part ?? edited.length;
        edited.forEach((each, place) => {
            if (each.index !== undefined) {
                const ran = place < last && !run.undecided.includes(place);
                before[each.index] = run.before[place];
                after[each.index] = ran ? run.before[place + 1] ?? run.after : undefined;
                reached[each.index] &&= ran || place === last;
            }
        });
        const text = texts(file) ?? fs.readFileSync(file, 'utf8');
        const findings: NameFinding[] = run.undecided.flatMap(place => {
            const index = edited[place].index;
            return index === undefined ? [] : [note(target.parts[index], 'Whether this part runs depends on rows, and the database of the editor has none: its names are not checked.')];
        });
        if (run.stopped) {
            const at = edited[run.stopped.part];
            const behind = edited.slice(run.stopped.part + 1).find(each => each.index !== undefined);
            const fails = `fails in the database of the editor${run.stopped.missing ? '.' : `: ${run.stopped.message}`}`;
            if (at.index !== undefined) {
                const part = target.parts[at.index];
                if (run.stopped.missing) {
                    findings.push(missing(part, run.stopped.missing, run.before[run.stopped.part], text));
                }
                if (behind) {
                    findings.push(note(part, `The names in the parts behind this part are not checked: ${'skipped' in at.run ? sentence(at.run.skipped) : `this part ${fails}`}`));
                }
            } else if (behind) {
                // A part of another snippet, or a step that waited for the phase finish, stands between the two phases of this snippet.
                findings.push(note(target.parts[behind.index!], `The names of this part and of the parts behind it are not checked: ${at.snippet}, part ${at.part} ${fails}`));
            }
        }
        return { before, after, reached, parts: target.parts.map(part => part.range), findings, from: state.from };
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

const note = (part: SnippetPart, message: string): NameFinding => ({ range: nameOf(part), severity: 3, message, source: 'MIG-Ace names' });

const wordOf = (name: string) => new RegExp(`(?<![A-Za-z0-9_])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`, 'i');

/** The error for a name that PostgreSQL did not find in a part: at the name in the text of the part, with the names that are close. */
function missing(part: SnippetPart, name: MissingName, names: SchemaNames, text: string): NameFinding {
    const lines = text.split('\n');
    const body = lines.slice(part.range.start.line + 1, part.range.end.line + 1);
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
        : [...new Set((name.table !== undefined && names.has(name.table) ? [name.table] : used.length > 0 ? used : [...names.keys()]).flatMap(table => [...names.get(table)!.keys()]))];
    const close = closeNames(name.name, candidates);
    const meant = close.length === 0 ? '' : ` Did you mean ${close.length === 1 ? close[0] : `${close.slice(0, -1).join(', ')} or ${close.at(-1)!}`}?`;
    const says = name.kind === 'table' ? `The table ${name.name} does not exist when this part runs.`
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
 * A snippet that is only opened costs nothing: an author who opens ten files to find one gets ten plain files. The
 * names of a file start with its first edit, or when the author has looked at it for the time `look`: the file that
 * is looked at is the one about which the editor asked last.
 */
export function showNames(server: StartedServer, names: NamesOfAnEditor, pause = 150, look = 5000): void {
    const findings = server.migql.validation.NameFindings;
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
    const check = async (file: string): Promise<void> => {
        const folder = findProject(path.dirname(file));
        if (folder === undefined) {
            return;
        }
        const uri = uriOfFile(file);
        let done = (): void => undefined;
        if ((told.get(uri)?.state ?? 'waiting') === 'waiting') {
            tell({ uri, state: 'building' });
            done = showProgress(server, 'MIG-Ace: reading the names of the schema');
        }
        try {
            await names.of(folder, file, each => typedText(server, each), async found => {
                known.set(uri, found.unchecked === undefined ? { parts: found.parts, before: found.before, after: found.after, reached: found.reached } : undefined);
                tell({ uri, state: found.off ? 'off' : found.unchecked === undefined ? 'checked' : 'unchecked', ...(found.unchecked === undefined ? {} : { reason: found.unchecked }) });
                if (found.off && !said.has(found.unchecked!)) {
                    said.add(found.unchecked!);
                    // A message that asks nothing: 3 is the kind "information" of the protocol.
                    void connection?.sendNotification('window/showMessage', { type: 3, message: `MIG-Ace does not check the names of tables and columns: ${found.unchecked!}` });
                }
                const shown = [...found.findings, ...greyOf(found, typedText(server, file))];
                await checkAgain(server, findings.set([uri], new Map(shown.length > 0 ? [[uri, shown]] : [])));
                // A name that is checked has a colour: the editor asks for the colours again.
                refreshColours(server);
            });
        } catch (error) {
            // A defect here must not end the server: the checks of the file itself go on.
            connection?.console.error(`MIG-Ace could not work out the names of ${file}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
        } finally {
            done();
        }
    };
    const schedule = (file: string, after = pause): void => {
        clearTimeout(waiting.get(file));
        waiting.set(file, setTimeout(() => {
            waiting.delete(file);
            working = working.then(() => check(file));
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
        started.delete(file);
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
    });
}
