import type { ReleaseFile } from './release-file.js';

/**
 * The releases of a rolling upgrade. An instance of each of them can be running when the next upgrade starts, so each
 * is a state at which a database can be finished: the proof makes one walk for each, and the script names each as a
 * release from which its phase `start` may run.
 */
export interface HaRange {
    /** The releases with `ha-relevant: true` from the HA baseline on, each after those it builds on. */
    releases: ReleaseFile[];
    /** The releases from the HA baseline on whose file does not say whether they are relevant. Nothing is assumed for them. */
    undecided: string[];
}

const byCharacters = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The range for an HA baseline: the oldest release from which a rolling upgrade is proven. A baseline without a file gives an empty range. */
export function haRange(files: ReleaseFile[], baseline: string): HaRange {
    const from = fromOn(files, baseline);
    return {
        releases: from.filter(file => file.haRelevant === true),
        undecided: from.filter(file => file.haRelevant === undefined).map(file => file.release),
    };
}

/** A release and every release that builds on it, directly or through others. A release stands after those it builds on; where that leaves the order open, the characters decide. */
function fromOn(files: ReleaseFile[], release: string): ReleaseFile[] {
    const byName = new Map(files.map(file => [file.release, file]));
    const after = new Map<string, boolean>();
    const isAfter = (name: string): boolean => {
        if (!after.has(name)) {
            // A ring of releases is a problem of the release files, which is reported where they are read.
            after.set(name, false);
            after.set(name, name === release || (byName.get(name)?.basedOn ?? []).some(isAfter));
        }
        return after.get(name)!;
    };
    const waiting = files.filter(file => isAfter(file.release)).sort((a, b) => byCharacters(a.release, b.release));
    const ordered: ReleaseFile[] = [];
    while (waiting.length > 0) {
        const placed = new Set(ordered.map(file => file.release));
        const left = new Set(waiting.map(file => file.release));
        const index = Math.max(0, waiting.findIndex(file => file.basedOn.every(name => placed.has(name) || !left.has(name))));
        ordered.push(...waiting.splice(index, 1));
    }
    return ordered;
}

/** The `uid` of every snippet that a database at a release has run: the snippets of the release and of every release it builds on. */
export function snippetsUpTo(files: ReleaseFile[], release: string): Set<string> {
    const byName = new Map(files.map(file => [file.release, file]));
    const uids = new Set<string>();
    const seen = new Set<string>();
    const look = (name: string) => {
        const file = byName.get(name);
        if (!file || seen.has(name)) {
            return;
        }
        seen.add(name);
        // A snippet that a release lists as changed is one that a release before it lists as new.
        file.snippets.forEach((_, uid) => uids.add(uid));
        file.basedOn.forEach(look);
    };
    look(release);
    return uids;
}
