import type { Checksum } from '../checksum/checksum.js';
import { type ReleasedSnippet, releasedText, type ReleaseFile, sameChecksum, shortChecksum } from './release-file.js';

/**
 * The guard of released snippets. A released snippet may have run at a customer, so an edit of it must not go
 * unnoticed: every part of a released snippet has to match its checksum in at least one release file. An intended
 * edit gives its reason with `changed: <reason>`, and the next release records the new version.
 */

/** What the guard has to know about a snippet. */
export interface GuardSnippet {
    uid: string;
    /** The name with its time stamp: `20260518-1000-order-status`. */
    name: string;
    parts: Array<{ name: string, formerNames: string[], checksum: Checksum }>;
    /** The text of `changed:`, empty when the key stands alone. Nothing when the snippet has no such key. */
    changed?: string;
    /** The text of the file of the snippet, without its `changed:`: what a release keeps of it. */
    text?: string;
}

/** What one release file says about a snippet. */
export interface ReleasedRecord {
    release: string;
    uid: string;
    /** The name of the snippet at that release. */
    name: string;
    parts: Map<string, string>;
    /** The snippet as its file had it at that release. A release file of the form before has none. */
    text?: string;
}

interface AtPart {
    uid: string;
    part: string;
    /** The releases with the newest records of the snippet. */
    releases: string[];
    /** The snippet says why it changed: no finding for the author, and the next release records the change. */
    excused: boolean;
    /** The snippet has `changed:` without a text. */
    reasonMissing?: true;
    /** Set when released parts of so many snippets differ at once: the number of the snippets. */
    many?: number;
    /**
     * For a part that was added: the parts that the same snippet lacks; for one that is missing: the parts that it got.
     * A run finds a part by its name or its former names, so an installation that ran the missing one runs the added
     * one as a new part. Perhaps the two are one part under another name.
     */
    counterparts?: string[];
}

export type GuardFinding =
    /** The checksum of the part is in no release file. */
    | ({ kind: 'edited' } & AtPart)
    /** No release file has the part. */
    | ({ kind: 'added' } & AtPart)
    /** Every newest record has the part, the snippet has not. */
    | ({ kind: 'missing' } & AtPart)
    /** The snippet has another name than every newest record of it: the names of those records, and their releases. */
    | { kind: 'renamed', uid: string, released: string[], releases: string[], excused: boolean, reasonMissing?: true }
    /** A release lists the snippet, and no snippet file has its uid. `name` is the name of its newest record. */
    | { kind: 'gone', uid: string, name: string, releases: string[] }
    | { kind: 'changed-without-effect', uid: string, why: 'not-released' | 'not-edited' };

/** From this number of snippets with edited released parts on, the message says that MIG-Ace itself may be wrong. */
export const MANY_SNIPPETS = 5;

const byCharacters = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The release files of a project, and what they say together. */
export class ReleaseSet {

    private readonly byName: Map<string, ReleaseFile>;

    constructor(readonly files: ReleaseFile[]) {
        this.byName = new Map(files.map(file => [file.release, file]));
    }

    /** The releases that no other release builds on, in the order of their characters. The next release builds on them. */
    heads(): string[] {
        const built = new Set(this.files.flatMap(file => file.basedOn));
        return this.files.map(file => file.release).filter(name => !built.has(name)).sort(byCharacters);
    }

    /**
     * Whether a release shipped a view, a function, a procedure or a trigger. The script of a project whose `schema/`
     * has none any more still drops what the ledger records; that of a project that never had one says nothing of objects.
     */
    shippedObjects(): boolean {
        return this.files.some(file => (file.objects?.length ?? 0) > 0 || (file.definitions?.size ?? 0) > 0);
    }

    /** The `uid` of every snippet that a release lists, in the order of the characters. */
    uids(): string[] {
        return [...new Set(this.files.flatMap(file => [...file.snippets.keys(), ...file.changed.keys()]))].sort(byCharacters);
    }

    /** Every record of a snippet, in the order of the release files. */
    records(uid: string): ReleasedRecord[] {
        return this.files.flatMap(file => this.own(file, uid));
    }

    /**
     * The newest records of a snippet: for every release that nothing builds on, its own record, or else the newest
     * records of the releases it builds on. Two release lines can disagree; then there are two.
     */
    current(uid: string): ReleasedRecord[] {
        return this.newest(file => this.own(file, uid)[0]);
    }

    /**
     * Why a released snippet was edited, as the newest release says that recorded such an edit. `mig release` moves the
     * reason from the snippet into its file, and a script needs it for as long as it can meet an installation that ran
     * a part in the version before. Two release lines that give two reasons: the one that is met first on the way
     * down from the releases that nothing builds on.
     */
    reasonOf(uid: string): string | undefined {
        return this.newest(file => file.changed.get(uid)?.reason)[0];
    }

    /** What the newest release files have of something: from every release that nothing builds on, down to the first file on each way that has it. */
    private newest<T>(of: (file: ReleaseFile) => T | undefined): T[] {
        const found: T[] = [];
        const seen = new Set<string>();
        const look = (name: string) => {
            const file = this.byName.get(name);
            if (!file || seen.has(name)) {
                return;
            }
            seen.add(name);
            const own = of(file);
            if (own !== undefined) {
                found.push(own);
            } else {
                file.basedOn.forEach(look);
            }
        };
        this.heads().forEach(look);
        return found;
    }

    /**
     * What a database at a release has run: every snippet of the release and of the releases it builds on, each with
     * its newest record on that way, in the order of the names. After a merge, the record of a release wins over
     * those of the releases that it builds on.
     */
    at(release: string): ReleasedRecord[] {
        const below = this.upTo(release);
        const records = new Map<string, ReleasedRecord>();
        // From the releases that build on the most others down: the first record of a snippet is its newest.
        for (const name of [...below].sort((a, b) => this.upTo(b).length - this.upTo(a).length || byCharacters(a, b))) {
            const file = this.byName.get(name)!;
            for (const uid of [...file.snippets.keys(), ...file.changed.keys()].filter(each => !records.has(each))) {
                records.set(uid, this.own(file, uid)[0]);
            }
        }
        return [...records.values()].sort((a, b) => byCharacters(a.name, b.name));
    }

    /** A release that has a file, and every release that it builds on, directly or through others: what a database at the release has reached. */
    upTo(release: string): string[] {
        const seen = new Set<string>();
        const look = (name: string) => {
            if (this.byName.has(name) && !seen.has(name)) {
                seen.add(name);
                this.byName.get(name)!.basedOn.forEach(look);
            }
        };
        look(release);
        return [...seen];
    }

    /**
     * The oldest releases that have every one of the given snippets: each has them all, and builds on no other release
     * that has. A baseline that has run just these snippets stands there. Two after two release lines brought the last
     * of them; none for no snippet and for a snippet that no release has.
     */
    oldestWith(uids: string[]): string[] {
        const has = (release: string) => {
            const listed = new Set(this.upTo(release).flatMap(name => [...this.byName.get(name)!.snippets.keys(), ...this.byName.get(name)!.changed.keys()]));
            return uids.every(uid => listed.has(uid));
        };
        const all = uids.length === 0 ? [] : this.files.map(file => file.release).filter(has);
        return all.filter(release => !this.upTo(release).some(below => below !== release && all.includes(below))).sort(byCharacters);
    }

    private own(file: ReleaseFile, uid: string): ReleasedRecord[] {
        const entry = file.snippets.get(uid) ?? file.changed.get(uid);
        const text = file.texts?.get(uid);
        return entry ? [{ release: file.release, uid, name: entry.name, parts: entry.parts, ...(text === undefined ? {} : { text }) }] : [];
    }
}

/** The findings of the guard for the snippets of a project, in the order of the snippets, and for the snippets that are gone. */
export function guard(snippets: GuardSnippet[], releases: ReleaseSet): GuardFinding[] {
    const findings: GuardFinding[] = [];
    const released = new Set(releases.uids());
    for (const snippet of snippets) {
        if (!released.has(snippet.uid)) {
            if (snippet.changed !== undefined) {
                findings.push({ kind: 'changed-without-effect', uid: snippet.uid, why: 'not-released' });
            }
            continue;
        }
        const atParts = partFindings(snippet, releases);
        const current = releases.current(snippet.uid);
        // The name carries the time stamp, and the time stamp is the order: another name is noticed like an edit.
        const renamed = current.some(record => record.name === snippet.name) ? []
            : [{ kind: 'renamed' as const, uid: snippet.uid, released: current.map(each => each.name), releases: current.map(each => each.release) }];
        if (atParts.length + renamed.length === 0 && snippet.changed !== undefined) {
            findings.push({ kind: 'changed-without-effect', uid: snippet.uid, why: 'not-edited' });
        }
        const excused = snippet.changed !== undefined && snippet.changed.trim() !== '';
        findings.push(...[...renamed, ...atParts].map(each => ({
            ...each, excused, ...(snippet.changed !== undefined && !excused ? { reasonMissing: true as const } : {}),
        })));
    }
    const edited = new Set(findings.filter(each => each.kind === 'edited' && !each.excused).map(each => each.uid));
    const present = new Set(snippets.map(snippet => snippet.uid));
    return [
        ...findings.map(each => (each.kind === 'edited' && !each.excused && edited.size >= MANY_SNIPPETS ? { ...each, many: edited.size } : each)),
        ...[...released].filter(uid => !present.has(uid))
            .map((uid): GuardFinding => ({ kind: 'gone', uid, name: releases.current(uid)[0].name, releases: releases.current(uid).map(each => each.release) })),
    ];
}

function partFindings(snippet: GuardSnippet, releases: ReleaseSet): Array<{ kind: 'edited' | 'added' | 'missing', uid: string, part: string, releases: string[], counterparts?: string[] }> {
    const records = releases.records(snippet.uid);
    const current = releases.current(snippet.uid);
    const all = current.map(each => each.release);
    const findings: Array<{ kind: 'edited' | 'added' | 'missing', uid: string, part: string, releases: string[] }> = [];
    for (const part of snippet.parts) {
        const names = [part.name, ...part.formerNames];
        const recorded = records.flatMap(record => names.flatMap(name => record.parts.get(name) ?? []));
        if (recorded.length === 0) {
            findings.push({ kind: 'added' as const, uid: snippet.uid, part: part.name, releases: all });
        } else if (!recorded.some(each => sameChecksum(each, part.checksum))) {
            const having = current.filter(record => names.some(name => record.parts.has(name))).map(each => each.release);
            findings.push({ kind: 'edited' as const, uid: snippet.uid, part: part.name, releases: having.length > 0 ? having : all });
        }
    }
    const names = new Set(snippet.parts.flatMap(part => [part.name, ...part.formerNames]));
    const [first] = current;
    for (const name of first?.parts.keys() ?? []) {
        if (!names.has(name) && current.every(record => record.parts.has(name))) {
            findings.push({ kind: 'missing' as const, uid: snippet.uid, part: name, releases: all });
        }
    }
    const partsOfKind = (kind: 'added' | 'missing') => findings.filter(each => each.kind === kind).map(each => each.part);
    const [added, missing] = [partsOfKind('added'), partsOfKind('missing')];
    return added.length === 0 || missing.length === 0 ? findings
        : findings.map(each => (each.kind === 'added' ? { ...each, counterparts: missing } : each.kind === 'missing' ? { ...each, counterparts: added } : each));
}

/** A snippet in a message: by its name and its `uid` together, so that it is found whichever of the two has changed. */
function named(name: string, uid: string): string {
    return `${name} (${uid})`;
}

/** The message of a finding. `snippet` is the snippet of the finding, where its file is there. */
export function messageOf(finding: GuardFinding, snippet?: GuardSnippet): string {
    const shipped = (releases: string[]) => (releases.length === 1 ? `release ${releases[0]}` : `the releases ${list(releases)}`);
    if (finding.kind === 'gone') {
        return `The snippet ${named(finding.name, finding.uid)} is gone: ${shipped(finding.releases)} shipped it, and no snippet file has this uid. `
            + 'A released snippet is never deleted. Put the file back, and give it "retired: <reason>" if it must not run any more.';
    }
    const name = named(snippet?.name ?? finding.uid, finding.uid);
    if (finding.kind === 'changed-without-effect') {
        return finding.why === 'not-released'
            ? `"changed" has no effect: no release lists the snippet ${name}, so it can be edited freely. Remove the line.`
            : `"changed" has no effect: neither a part nor the name of the snippet ${name} differs from what was released. Remove the line.`;
    }
    const intended = 'or if the change is intended add "changed: <reason>" to the snippet.';
    const [what, undo, more] = finding.kind === 'renamed'
        ? [`The released snippet ${name} has another name than the one${finding.released.length === 1 ? '' : 's'} that ${shipped(finding.releases)} shipped: ${list(finding.released)}. `
            + 'The time stamp in the name decides the order in which a database runs the snippets.', 'Give the file its released name back', '']
        : finding.kind === 'edited'
            ? [`The part "${finding.part}" of the released snippet ${name} differs from what ${shipped(finding.releases)} shipped.`, 'Undo the edit', '']
            : finding.kind === 'added'
                ? [`The part "${finding.part}" was added to the released snippet ${name}: ${shipped(finding.releases)} shipped the snippet without it.`, 'Remove the part', '']
                : [`The part "${finding.part}" is missing from the released snippet ${name}: ${shipped(finding.releases)} shipped it.`, 'Put the part back',
                    finding.counterparts ? '' : ' A part that got another name keeps the old one in "former-names".'];
    const quoted = (parts: string[]) => `the part${parts.length === 1 ? '' : 's'} ${list(parts.map(part => `"${part}"`))}`;
    const found = 'a run finds a part by its name or by its former names.';
    const asNew = !('counterparts' in finding) || finding.counterparts === undefined ? ''
        : finding.kind === 'added'
            ? ` An installation that ran ${quoted(finding.counterparts)} runs this part as a new one: ${found} If this is that part under another name, say so at the part: former-names: ${finding.counterparts.join(', ')}`
            : ` An installation that ran this part runs ${quoted(finding.counterparts)} as ${finding.counterparts.length === 1 ? 'a new one' : 'new ones'}: ${found} `
                + `If that is this part under another name, say so at that part: former-names: ${finding.part}`;
    const wayOut = finding.reasonMissing
        ? `The reason is missing: write it behind "changed:", or ${undo.charAt(0).toLowerCase()}${undo.slice(1)}.`
        : `${undo}, ${intended}${more}`;
    const many = finding.kind !== 'edited' || finding.many === undefined ? ''
        : ` Released parts of ${finding.many} snippets differ at once. If nobody edited them, this may be a defect of MIG-Ace in the rule v1 of the checksums: please report it.`;
    return `${what} ${wayOut}${many}${asNew}`;
}

/** The number of lines that the comparison of a part shows at most. */
const COMPARISON_LINES = 12;

/**
 * The comparison of a released part with the part as its file has it, for the message of an edited part: the lines
 * that only the release has with `-`, those that only the file has with `+`, in the order of the part. The
 * indentation that all lines share and spaces at the end of a line do not count. A long comparison is cut.
 */
export function comparisonOf(release: string, released: string[], now: string[]): string[] {
    const [before, after] = [released, now].map(lines => {
        const indentation = Math.min(...lines.filter(line => line.trim() !== '').map(line => line.length - line.trimStart().length));
        return lines.map(line => line.slice(indentation).trimEnd());
    });
    // The longest run of lines that both have, from each place on.
    const common = Array.from({ length: before.length + 1 }, () => new Array<number>(after.length + 1).fill(0));
    for (let i = before.length - 1; i >= 0; i--) {
        for (let j = after.length - 1; j >= 0; j--) {
            common[i][j] = before[i] === after[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
        }
    }
    const changed: string[] = [];
    for (let i = 0, j = 0; i < before.length || j < after.length;) {
        if (i < before.length && j < after.length && before[i] === after[j]) {
            i++;
            j++;
        } else if (j >= after.length || (i < before.length && common[i + 1][j] >= common[i][j + 1])) {
            changed.push(`- ${before[i++]}`);
        } else {
            changed.push(`+ ${after[j++]}`);
        }
    }
    const left = changed.length - COMPARISON_LINES;
    return changed.length === 0 ? [] : [
        `  release ${release} (-) and the file (+):`,
        ...changed.slice(0, COMPARISON_LINES).map(line => `    ${line}`),
        ...(left > 0 ? [`    … ${left} more line${left === 1 ? '' : 's'}`] : []),
    ];
}

function list(names: string[]): string {
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** What a new release lists: the releases it builds on, the snippets that are new, those that were changed on purpose, and the text of each of them. */
export function toRelease(snippets: GuardSnippet[], releases: ReleaseSet): Required<Pick<ReleaseFile, 'basedOn' | 'snippets' | 'changed' | 'texts'>> {
    const listed = {
        basedOn: releases.heads(), snippets: new Map<string, ReleasedSnippet>(), changed: new Map<string, ReleasedSnippet & { reason: string }>(), texts: new Map<string, string>(),
    };
    const excused = new Set(guard(snippets, releases).filter(each => 'excused' in each && each.excused).map(each => each.uid));
    for (const snippet of [...snippets].sort((a, b) => byCharacters(a.name, b.name))) {
        const parts = new Map(snippet.parts.map(part => [part.name, shortChecksum(part.checksum)]));
        const current = releases.current(snippet.uid);
        // Recorded in the same way: every newest record has the same name, and the same parts, checksums and order.
        const written = (record: Map<string, string>) => [...record].map(([name, checksum]) => `${name} ${checksum}`).join('\n');
        if (current.length > 0 && current.every(record => record.name === snippet.name && written(record.parts) === written(parts))) {
            continue;
        }
        listed.texts.set(snippet.uid, releasedText(snippet.text ?? ''));
        if (excused.has(snippet.uid)) {
            listed.changed.set(snippet.uid, { name: snippet.name, parts, reason: snippet.changed!.trim() });
        } else {
            listed.snippets.set(snippet.uid, { name: snippet.name, parts });
        }
    }
    return listed;
}
