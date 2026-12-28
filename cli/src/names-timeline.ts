import type { PartToRun } from '@openbrod/migace-postgresql';
import type { SnippetPart } from '@openbrod/migace-migql';

/** A snippet of a project for the question what runs before what: its parts, and the release that has it. */
export interface SnippetOfTimeline {
    uid: string | undefined;
    name: string;
    /** The release file that lists the snippet. A snippet that is not released has none. */
    release?: string;
    parts: SnippetPart[];
}

export interface TimelineOptions {
    /** The project upgrades while the application runs: a run has the phases `start` and `finish`. */
    ha: boolean;
    /** Whether the baseline has a part of a snippet as done, under one of the names. */
    done: (uid: string, names: string[]) => boolean;
    /** Every release that a release builds on, directly or over others. */
    builtOn: (release: string) => ReadonlySet<string>;
}

/** A part in the order of a run, as a run for names takes it. `index` is its place in the snippet that is edited. */
export interface PartOfTimeline {
    run: PartToRun;
    snippet: string;
    part: string;
    index?: number;
}

type Mode = 'all' | 'start' | 'finish';

const NOTHING: PartToRun = { steps: [] };

/**
 * What a run does with a part. `start` and `finish` are the phases of a rolling upgrade: a part of the phase `finish`
 * waits for it, and a part of the phase `start` can have steps that wait too. A part that is retired, that only stops
 * a run, or that the baseline has as done changes nothing.
 */
function runOf(snippet: SnippetOfTimeline, part: SnippetPart, mode: Mode, options: TimelineOptions): PartToRun {
    const own = mode === 'all' || part.phase === mode;
    const compiled = part.compiled;
    if (!compiled) {
        return own ? { skipped: part.problem ?? 'the part has no statements' } : NOTHING;
    }
    if (compiled.retired !== undefined || compiled.stop !== undefined || options.done(snippet.uid ?? '', [compiled.name, ...(compiled.formerNames ?? [])])) {
        return NOTHING;
    }
    const waits = (step: { phase?: 'finish' }) => part.phase === 'finish' || step.phase === 'finish';
    const steps = compiled.steps.filter(step => mode === 'all' || (mode === 'finish') === waits(step));
    if (steps.length === 0) {
        return NOTHING;
    }
    // The ledger has a part as done after its last step.
    const complete = steps.at(-1) === compiled.steps.at(-1);
    return {
        steps: steps.map(step => ({ sql: step.sql, ...(step.columns ? { columns: step.columns } : {}), ...(step.strings ? { strings: step.strings } : {}) })),
        ...(compiled.when ? { when: compiled.when.sql } : {}),
        ...(complete && snippet.uid ? { ran: { uid: snippet.uid, part: compiled.name } } : {}),
        // A rename that says nothing about its new column: the table before its first step says what would be lost.
        ...(compiled.renameWithoutDescription && steps[0] === compiled.steps[0] ? { model: compiled.renameWithoutDescription.table } : {}),
    };
}

const runsSomething = (each: PartOfTimeline) => 'skipped' in each.run || each.run.steps.length > 0;

/** The parts of a snippet that do something in a mode, in their order. */
function partsOf(snippet: SnippetOfTimeline, mode: Mode, options: TimelineOptions): PartOfTimeline[] {
    return snippet.parts.map(part => ({ run: runOf(snippet, part, mode, options), snippet: snippet.name, part: part.name })).filter(runsSomething);
}

const byName = (a: SnippetOfTimeline, b: SnippetOfTimeline) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/**
 * The snippets around one snippet as a rolling upgrade sees them: those of the releases that the release of the
 * snippet builds on, which every database of the upgrade has run to their end, and those of its own release before
 * and behind it, which the upgrade runs in two phases.
 */
function around(snippets: SnippetOfTimeline[], target: SnippetOfTimeline, options: TimelineOptions) {
    const others = snippets.filter(each => each !== target).sort(byName);
    const earlier = target.release === undefined ? undefined : options.builtOn(target.release);
    const released = others.filter(each => each.release !== undefined && each.release !== target.release && (earlier === undefined || earlier.has(each.release)));
    const own = others.filter(each => each.release === target.release);
    return { released, before: own.filter(each => byName(each, target) < 0), behind: own.filter(each => byName(each, target) > 0) };
}

/**
 * The parts that have run when the first part of a snippet runs, in their order. Without rolling upgrades: every
 * part of the snippets before it. With them: every part of the releases before, and of its own release what the
 * phase `start` runs of the snippets before it.
 */
export function partsBefore(snippets: SnippetOfTimeline[], target: SnippetOfTimeline, options: TimelineOptions): PartOfTimeline[] {
    if (!options.ha) {
        return snippets.filter(each => each !== target && byName(each, target) < 0).sort(byName).flatMap(each => partsOf(each, 'all', options));
    }
    const { released, before } = around(snippets, target, options);
    return [...released.flatMap(each => partsOf(each, 'all', options)), ...before.flatMap(each => partsOf(each, 'start', options))];
}

/**
 * The parts of the snippet that is edited, in the order in which a run reaches them, on a database that has run
 * `partsBefore`. Every part has its index, also one that runs nothing. With rolling upgrades the parts of the phase
 * `start` come first, then what else runs before the phase `finish` reaches the snippet: the phase `start` of the
 * snippets behind it and the phase `finish` of those before it. Then its parts of the phase `finish`, and between
 * them the steps that a part of the phase `start` leaves for the phase `finish`, which have no index.
 */
export function partsOfEdited(snippets: SnippetOfTimeline[], target: SnippetOfTimeline, options: TimelineOptions): PartOfTimeline[] {
    if (!options.ha) {
        return ownParts(target, 'all', options);
    }
    const finish = ownParts(target, 'finish', options);
    // Without a part or a step of the phase finish, nothing of the snippets around it is asked.
    return [...ownParts(target, 'start', options), ...(finish.length === 0 ? [] : betweenThePhases(snippets, target, options)), ...finish];
}

/** The parts of the edited snippet that a mode reaches, each with its index; a step that a part of another phase leaves for this one has none. */
function ownParts(target: SnippetOfTimeline, mode: Mode, options: TimelineOptions): PartOfTimeline[] {
    return target.parts.flatMap((part, index): PartOfTimeline[] => {
        const run = runOf(target, part, mode, options);
        const place = { run, snippet: target.name, part: part.name };
        if (mode === 'all' || part.phase === mode) {
            return [{ ...place, index }];
        }
        return runsSomething(place) ? [place] : [];
    });
}

/** What runs between the two phases of a snippet: the phase `start` of the snippets behind it, and the phase `finish` of those before it. */
function betweenThePhases(snippets: SnippetOfTimeline[], target: SnippetOfTimeline, options: TimelineOptions): PartOfTimeline[] {
    const { before, behind } = around(snippets, target, options);
    return [...behind.flatMap(each => partsOf(each, 'start', options)), ...before.flatMap(each => partsOf(each, 'finish', options))];
}

/**
 * The parts that run behind the snippet that is edited, in their order, on a database that has run `partsOfEdited`:
 * an edit can break them. Without rolling upgrades: every part of the snippets behind it. With them: what is left of
 * the upgrade of its release, which is the rest of the phase `start` when the snippet has nothing for the phase
 * `finish`, and the phase `finish` of the snippets behind it.
 */
export function partsBehind(snippets: SnippetOfTimeline[], target: SnippetOfTimeline, options: TimelineOptions): PartOfTimeline[] {
    if (!options.ha) {
        return snippets.filter(each => byName(each, target) > 0).sort(byName).flatMap(each => partsOf(each, 'all', options));
    }
    const between = ownParts(target, 'finish', options).length === 0 ? betweenThePhases(snippets, target, options) : [];
    return [...between, ...around(snippets, target, options).behind.flatMap(each => partsOf(each, 'finish', options))];
}
