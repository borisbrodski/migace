import { type AstNode, AstUtils } from 'langium';
import { isFormerNamesEntry, isLetDefinition, isNameRef, isRanCondition, isSnippet, isUidEntry, isWhenEntry, type Part, type Snippet } from './generated/ast.js';
import { nameEntry, partsOf } from './model/snippet.js';
import type { ProjectSnippet } from './project.js';
import type { ReleaseFile } from './releases/release-file.js';

/** What the ledger of a baseline records: its snippets, and for every part the last record. */
export interface Ledger {
    snippets: Array<{ uid: string, name: string, state: string }>;
    parts: Array<{ uid: string, snippet: string, part: string, state: string, step: number, steps: number }>;
}

/**
 * A sign that the state of a baseline is not settled. A baseline stands where the history has come to rest, not in
 * the middle of a series of corrections.
 */
export type UnsettledSign =
    /** A part that the baseline skipped because its `when` was false, other than a condition `ran …`. */
    | { kind: 'skipped', snippet: string, part: string }
    /** A snippet that the baseline has not run and that asks whether a part ran that the baseline has run. */
    | { kind: 'repair-after', snippet: string, repairs: string }
    /** A snippet that the baseline has run and that a release changes which the baseline has not reached. */
    | { kind: 'changed-later', snippet: string, release: string }
    /** A part that failed or is not finished in the ledger of the baseline. */
    | { kind: 'unfinished', snippet: string, part: string, state: string };

/** The states of a snippet in a ledger that say: this database has run it, or was installed with it. */
const RUN_STATES = new Set(['done', 'included', 'skipped']);

/**
 * The signs for a baseline with this ledger, in a project with these snippets and release files. `reached` names the
 * releases that the baseline has reached, where that is known: a baseline that was moved to a revision stands at the
 * releases of that revision. Without it, a baseline has reached a release when it has run every snippet that is new in it.
 */
export function unsettledSigns(snippets: ProjectSnippet[], releases: ReleaseFile[], ledger: Ledger, reached?: string[]): UnsettledSign[] {
    const ran = new Set(ledger.snippets.filter(each => RUN_STATES.has(each.state)).map(each => each.uid));
    const included = new Set(ledger.snippets.filter(each => each.state === 'included').map(each => each.uid));
    const byUid = new Map(snippets.flatMap((each): Array<[string, Snippet]> => {
        const uid = uidOf(each.snippet);
        return uid === undefined ? [] : [[uid, each.snippet]];
    }));
    const nameOf = (uid: string) => {
        const snippet = byUid.get(uid);
        return (snippet ? nameEntry(snippet)?.name : undefined) ?? ledger.snippets.find(each => each.uid === uid)?.name ?? uid;
    };
    // An installed snippet has no record of its parts: the install had them all.
    const ranPart = (uid: string, part: Part) => included.has(uid)
        || ledger.parts.some(each => each.uid === uid && namesOf(part).includes(each.part) && each.state === 'done' && each.step === each.steps);

    const skipped = ledger.parts.filter(each => each.state === 'skipped').flatMap((each): UnsettledSign[] => {
        const snippet = byUid.get(each.uid);
        const part = snippet ? partsOf(snippet).find(part => namesOf(part).includes(each.part)) : undefined;
        const asksForHistory = part?.entries.filter(isWhenEntry).some(entry => mentionsRan(entry.condition));
        return part && !asksForHistory ? [{ kind: 'skipped', snippet: each.snippet, part: part.name }] : [];
    });

    const repairs = [...byUid].filter(([uid]) => !ran.has(uid)).flatMap(([uid, snippet]): UnsettledSign[] => {
        const repaired = AstUtils.streamAllContents(snippet).filter(isRanCondition).toArray().flatMap(condition => {
            const part = condition.part.ref;
            const owner = part ? uidOf(AstUtils.getContainerOfType(part, isSnippet)) : undefined;
            return part && owner !== undefined && ranPart(owner, part) ? [`${nameOf(owner)}, part ${part.name}`] : [];
        });
        return [...new Set(repaired)].map(each => ({ kind: 'repair-after', snippet: nameOf(uid), repairs: each }));
    });

    const isReached = reached === undefined ? reachedBy(releases, ran) : (release: string) => reached.includes(release);
    const changed = releases.filter(release => !isReached(release.release)).flatMap(release =>
        [...release.changed.keys()].filter(uid => ran.has(uid)).map((uid): UnsettledSign => ({ kind: 'changed-later', snippet: nameOf(uid), release: release.release })));

    const unfinished = ledger.parts.flatMap((each): UnsettledSign[] => {
        const state = each.state === 'done' && each.step < each.steps ? `stopped at step ${each.step} of ${each.steps}` : each.state === 'failed' || each.state === 'running' ? each.state : undefined;
        return state === undefined ? [] : [{ kind: 'unfinished', snippet: each.snippet, part: each.part, state }];
    });
    return [...skipped, ...repairs, ...changed, ...unfinished];
}

/** What a sign says, for the author who chooses where the baseline stands. */
export function signText(sign: UnsettledSign): string {
    switch (sign.kind) {
        case 'skipped': return `${sign.snippet}, part ${sign.part}: the baseline skipped it, because its "when" was false. It runs on a database where the condition becomes true.`;
        case 'repair-after': return `${sign.snippet}: it comes after the baseline and asks whether ${sign.repairs} ran, which the baseline has run. A repair is still to come.`;
        case 'changed-later': return `${sign.snippet}: the baseline has run it, and release ${sign.release}, which the baseline has not reached, changes it.`;
        case 'unfinished': return `${sign.snippet}, part ${sign.part}: ${sign.state} in the ledger of the baseline.`;
    }
}

/**
 * Whether a baseline has reached a release: it has run every snippet that is new in the release. A release without
 * a new snippet is reached when a release that builds on it is reached.
 */
function reachedBy(releases: ReleaseFile[], ran: Set<string>): (release: string) => boolean {
    const byName = new Map(releases.map(each => [each.release, each]));
    const known = new Map<string, boolean>();
    const reached = (name: string): boolean => {
        if (!known.has(name)) {
            // Release files that build on each other in a ring are a problem of their own; here the ring is not followed.
            known.set(name, false);
            const news = [...byName.get(name)!.snippets.keys()];
            known.set(name, news.length > 0 ? news.every(uid => ran.has(uid)) : releases.some(each => each.basedOn.includes(name) && reached(each.release)));
        }
        return known.get(name)!;
    };
    return reached;
}

/** Whether a condition asks whether a part ran, itself or through a name of `let`. */
function mentionsRan(condition: AstNode): boolean {
    return AstUtils.streamAst(condition).some(node => isRanCondition(node) || (isNameRef(node) && isLetDefinition(node.target.ref) && mentionsRan(node.target.ref.condition)));
}

function namesOf(part: Part): string[] {
    return [part.name, ...part.entries.filter(isFormerNamesEntry).flatMap(entry => entry.names)];
}

function uidOf(snippet: Snippet | undefined): string | undefined {
    return snippet?.entries.find(isUidEntry)?.value;
}
