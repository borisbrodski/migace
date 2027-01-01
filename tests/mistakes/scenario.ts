import { parse } from 'yaml';

/**
 * A scenario of a release with a mistake (M7.18), as its file says it: `tests/mistakes/scenarios/<name>/scenario.yaml`.
 * A scenario is data. One runner plays every folder, so a new scenario is a new file and no new code.
 */

/** The kinds of mistake of M7.18-AC-02, and `backslash` of M7.21-AC-25: a text of native SQL that is read another way than its author meant. */
export const KINDS = ['mandatory-rule', 'unique', 'check', 'foreign-key', 'type', 'data', 'expect-rows', 'configuration', 'lock', 'lost-session', 'backslash'] as const;
/** Where the part with the mistake stands, M7.18-AC-03. */
export const PLACES = ['first', 'middle', 'start', 'finish', 'without-phases'] as const;
/** The kinds of repair of M7.18-AC-04. */
/** The last one is no repair: the next release comes, and the part is as it was, as after a lock that was in the way. */
export const REPAIRS = ['edited', 'retired', 'rows-first', 'two-releases-later', 'next-release'] as const;
/** The installations of M7.18-AC-05, in the order in which they are played. */
export const INSTALLATIONS = ['never-there', 'lucky', 'broken', 'repaired-by-hand', 'skips'] as const;

export type Installation = typeof INSTALLATIONS[number];

/** Files of the project to write whole, and lines of files to change. */
export interface Files {
    write: Record<string, string>;
    change: Array<{ file: string, from: string, to: string }>;
}

/** What a scenario expects of one installation. */
export interface Expected {
    /** With rolling upgrades: whether the phase `start` of the release with the repair runs on this installation or is refused. */
    start?: 'runs' | 'refused';
    /** Questions to the database at the end, each with the rows of its answer, every value as a text. */
    rows: Array<{ query: string, gives: string[][] }>;
    /** Texts that the upgrade to the release with the repair must print on this installation. */
    says: string[];
}

export interface Scenario {
    name: string;
    about: string;
    kind: typeof KINDS[number];
    place: typeof PLACES[number];
    repairKind: typeof REPAIRS[number];
    /** Whether the project upgrades while its application runs. */
    ha: boolean;
    /**
     * A piece of what `mig test` says of the release with the mistake, for a mistake that the proof finds today. The
     * scenario stays: installations got such a release from a version of MIG-Ace whose proof did not find it.
     */
    foundByTheProof?: string;
    /**
     * `options` are options of the runner for the run of the release with the mistake, such as a short limit for a lock.
     * With `losesSession` the server ends the session of that run while its part waits for what the session of `holds` has.
     */
    mistake: Files & { fails: { snippet: string, part: string, message: string }, options: string[], losesSession: boolean };
    /** The statements that give an installation the rows, or the configuration, on which the part fails. */
    rows: string[];
    /** Statements of a session that stays open, in one transaction, while the release with the mistake runs on the installation where it fails. */
    holds: string[];
    /** What an administrator does on a broken installation before the script of the release with the mistake runs again. */
    byHand: string[];
    /** A release between the mistake and its repair, which does not know of the mistake. */
    between?: Files;
    repair: Files;
    installations: Record<Installation, Expected | { notPlayed: string }>;
}

const KEYS = ['about', 'kind', 'place', 'repair-kind', 'ha', 'found-by-the-proof', 'mistake', 'rows', 'holds', 'by-hand', 'between', 'repair', 'installations'];

type Written = Record<string, unknown>;

/** Reads the file of a scenario. A file that leaves something open is refused with what it lacks: nothing is assumed for it. */
export function readScenario(name: string, text: string): Scenario {
    const file = `tests/mistakes/scenarios/${name}/scenario.yaml`;
    const refuse = (what: string): never => {
        throw new Error(`${file}: ${what}`);
    };
    const written = parse(text) as Written;
    known(written, KEYS, 'a scenario', '', refuse);
    const one = <T extends string>(key: string, of: readonly T[], what: string): T =>
        (of.includes(written[key] as T) ? written[key] as T : refuse(`${key} is ${String(written[key])}. The ${what}: ${of.join(', ')}.`));
    const ha = written.ha === true;
    const given = (written.installations ?? {}) as Record<string, Written>;
    const missing = INSTALLATIONS.filter(each => given[each] === undefined);
    if (missing.length > 0) {
        refuse(`installations has no entry for ${missing.join(', ')}. Every scenario says what each installation gets, or why it is not played: not-played: <reason>.`);
    }
    const mistake = (written.mistake ?? {}) as Written;
    known(mistake, ['write', 'change', 'fails', 'options', 'loses-session'], 'mistake', 'mistake', refuse);
    if (mistake['loses-session'] === true && ((written.holds ?? []) as string[]).length === 0) {
        refuse('mistake.loses-session needs holds: the session of the run is ended while its part waits for the lock that another session holds.');
    }
    return {
        name,
        about: String(written.about ?? refuse('about is missing: one sentence that says what the scenario shows.')),
        kind: one('kind', KINDS, 'kinds of mistake'),
        place: one('place', PLACES, 'places of a mistake'),
        repairKind: one('repair-kind', REPAIRS, 'kinds of repair'),
        ha,
        ...(written['found-by-the-proof'] === undefined ? {} : { foundByTheProof: String(written['found-by-the-proof']) }),
        mistake: { ...filesOf(mistake), fails: (mistake.fails ?? refuse('mistake.fails is missing: the snippet, the part and a piece of the message of the database.')) as Scenario['mistake']['fails'], options: (mistake.options ?? []) as string[], losesSession: mistake['loses-session'] === true },
        rows: (written.rows ?? []) as string[],
        holds: (written.holds ?? []) as string[],
        byHand: (written['by-hand'] ?? []) as string[],
        ...(written.between === undefined ? {} : { between: filesOf(written.between as Written) }),
        repair: filesOf((written.repair ?? refuse('repair is missing.')) as Written),
        installations: Object.fromEntries(INSTALLATIONS.map(each => [each, expectedOf(each, given[each], ha, refuse)])) as Scenario['installations'],
    };
}

function filesOf(written: Written): Files {
    return { write: (written.write ?? {}) as Files['write'], change: (written.change ?? []) as Files['change'] };
}

function expectedOf(name: string, written: Written, ha: boolean, refuse: (what: string) => never): Expected | { notPlayed: string } {
    const where = `installations.${name}`;
    known(written, ['start', 'rows', 'says', 'not-played'], where, where, refuse);
    if (written['not-played'] !== undefined) {
        return { notPlayed: String(written['not-played']) };
    }
    if (written.start !== undefined && written.start !== 'runs' && written.start !== 'refused') {
        refuse(`${where}.start is ${String(written.start)}. It is runs or refused.`);
    }
    if (ha && written.start === undefined) {
        refuse(`${where} has no start: with rolling upgrades the scenario says whether the phase start of the repair runs or is refused.`);
    }
    return { ...(written.start === undefined ? {} : { start: written.start as 'runs' | 'refused' }), rows: (written.rows ?? []) as Expected['rows'], says: (written.says ?? []) as string[] };
}

function known(written: Written, keys: string[], what: string, where: string, refuse: (what: string) => never): void {
    const unknown = Object.keys(written ?? {}).find(key => !keys.includes(key));
    if (unknown !== undefined) {
        refuse(`${where === '' ? '' : `${where} `}has the key ${unknown}. The keys of ${what}: ${keys.join(', ')}.`);
    }
}
