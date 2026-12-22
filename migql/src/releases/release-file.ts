import { Document, isMap, isScalar, isSeq, LineCounter, type Node, parseDocument, type Scalar, YAMLMap, YAMLSeq } from 'yaml';
import type { Checksum } from '../checksum/checksum.js';

/**
 * A release file: what one release ships. `mig release <version>` writes one file per release, and nobody edits it.
 * It lists the snippets that are new or changed in the release, by their `uid`, with their names and the checksums of their parts.
 * What a release has in all is its own entries and those of every release it builds on.
 */
export interface ReleaseFile {
    /** The version, as the project writes it. MIG-Ace neither reads nor compares it. */
    release: string;
    /** The day of the release: `2026-03-20`. */
    date: string;
    /** The fingerprint of the migration script of the release. The releases before M7.4 have none. */
    fingerprint?: string;
    /** The releases that this one builds on. */
    basedOn: string[];
    /** The new snippets, by their `uid`. */
    snippets: Map<string, ReleasedSnippet>;
    /** The released snippets that were changed on purpose, each with its name, all its parts and the reason. */
    changed: Map<string, ReleasedSnippet & { reason: string }>;
    /**
     * In a project with rolling upgrades: whether instances of this release can be running when the next upgrade
     * starts. A release that only reached a test environment is not. Nothing is assumed for a file without the key.
     */
    haRelevant?: boolean;
    /**
     * In a project with rolling upgrades: every view and function of the release, as `view <name>` or
     * `function <name>(<types>)`, with the digest of its definition. A later upgrade must leave each of them as it is
     * while instances of this release run. A release file from before has none, and its views and functions are not checked.
     */
    definitions?: Map<string, string>;
}

/**
 * What a release records of a snippet. The name is recorded too: it carries the time stamp, the time stamp is the
 * order in which a database runs the snippets, and a change of the order can have effects like a change of the content.
 */
export interface ReleasedSnippet {
    /** The name with its time stamp, as the file of the snippet has it without its folder: `20260518-1000-order-status`. */
    name: string;
    /** The checksum of every part, by the name of the part. */
    parts: Map<string, string>;
}

/** A problem of a release file. Line and column start at 1. */
export interface ReleaseFileProblem {
    line: number;
    column: number;
    message: string;
}

/** A place in a release file. Line and column start at 1. */
export interface ReleasePlace {
    line: number;
    column: number;
}

/** Where a release file says what: the messages about the file point there. */
export interface ReleasePlaces {
    release: ReleasePlace;
    /** One place for every release of `based-on`, in their order. */
    basedOn: ReleasePlace[];
    /** The place of every snippet, by its `uid`. */
    uids: Map<string, ReleasePlace>;
}

const DIGITS = 12;
const CHECKSUM = /^v\d+:[0-9a-f]{12,64}$/;
const FINGERPRINT = /^s\d+:[0-9a-f]{64}$/;
const KEYS = ['release', 'date', 'fingerprint', 'ha-relevant', 'based-on', 'snippets', 'changed', 'definitions'];
const OPTIONAL = ['fingerprint', 'ha-relevant', 'changed', 'definitions'];

/** A checksum as a release file has it: with its rule, so that a later rule can be told apart, and 12 digits. */
export function shortChecksum(checksum: Checksum): string {
    const colon = checksum.indexOf(':');
    return checksum.slice(0, colon + 1 + DIGITS);
}

/** Whether a checksum of a release file stands for the checksum of a part: the same rule, and the same digits as far as they are written. */
export function sameChecksum(recorded: string, checksum: Checksum): boolean {
    return checksum.startsWith(recorded);
}

/**
 * Why a version cannot be the name of a release, or nothing. A version is any name; it only has to be the name of
 * a file on every system.
 */
export function versionProblem(version: string): string | undefined {
    // eslint-disable-next-line no-control-regex
    const control = /[\u0000-\u001f\u007f]/;
    const refused = /[/\\<>:"|?*]/.exec(version);
    const why = version === '' ? 'is empty'
        : version === '.' || version === '..' ? 'is . or ..'
        : control.test(version) ? 'has a control character'
        : refused ? `has the character ${refused[0]}`
        : /[. ]$/.test(version) ? 'ends with a dot or a space'
        : version.startsWith(' ') ? 'starts with a space'
        : undefined;
    return why === undefined ? undefined : `a version is the name of a file, and this one ${why}.`;
}

/** The text of a release file. The same content gives the same text on every system. */
export function writeReleaseFile(file: ReleaseFile): string {
    const document = new Document({});
    const flow = <T extends YAMLMap | YAMLSeq>(node: T): T => {
        node.flow = true;
        return node;
    };
    const partsOf = (parts: Map<string, string>) => flow(document.createNode(parts) as YAMLMap);
    const root = document.contents as YAMLMap;
    root.set('release', file.release);
    root.set('date', file.date);
    if (file.fingerprint !== undefined) {
        root.set('fingerprint', file.fingerprint);
    }
    if (file.haRelevant !== undefined) {
        root.set('ha-relevant', file.haRelevant);
    }
    root.set('based-on', flow(document.createNode(file.basedOn) as YAMLSeq));
    const snippets = document.createNode(new Map()) as YAMLMap;
    snippets.flow = file.snippets.size === 0;
    for (const [uid, entry] of file.snippets) {
        const each = flow(document.createNode(new Map()) as YAMLMap);
        each.set('name', entry.name);
        each.set('parts', partsOf(entry.parts));
        snippets.set(uid, each);
    }
    root.set('snippets', snippets);
    if (file.changed.size > 0) {
        const changed = document.createNode(new Map()) as YAMLMap;
        for (const [uid, entry] of file.changed) {
            const each = document.createNode(new Map()) as YAMLMap;
            each.set('name', entry.name);
            each.set('parts', partsOf(entry.parts));
            each.set('reason', entry.reason);
            changed.set(uid, each);
        }
        root.set('changed', changed);
    }
    if (file.definitions !== undefined) {
        root.set('definitions', document.createNode(file.definitions));
    }
    return `# Written by "mig release". Do not edit this file.\n${document.toString({ lineWidth: 0, flowCollectionPadding: true })}`;
}

/** Reads the text of a release file. A file with a problem gives no content. */
export function readReleaseFile(text: string): { file?: ReleaseFile, places?: ReleasePlaces, problems: ReleaseFileProblem[] } {
    const counter = new LineCounter();
    // Every value is read as the text that is written: a version such as 1.10 is no number.
    const document = parseDocument(text, { lineCounter: counter, schema: 'failsafe' });
    const problems: ReleaseFileProblem[] = [];
    const place = (offset: number) => {
        const { line, col } = counter.linePos(offset);
        return { line: Math.max(line, 1), column: Math.max(col, 1) };
    };
    const problem = (node: Node | null | undefined, message: string) => {
        problems.push({ ...place(node?.range?.[0] ?? 0), message });
    };
    for (const error of document.errors) {
        problems.push({ ...place(error.pos[0]), message: error.message.split('\n')[0].replace(/ at line \d+, column \d+:?$/, '') });
    }
    if (problems.length > 0) {
        return { problems };
    }
    const root = document.contents;
    if (!isMap(root)) {
        return { problems: [{ line: 1, column: 1, message: `A release file has the keys ${KEYS.slice(0, -1).join(', ')} and ${KEYS[KEYS.length - 1]}.` }] };
    }
    const values = new Map<string, Node | null>();
    for (const pair of root.items) {
        const key = (pair.key as Scalar).value as string;
        if (!KEYS.includes(key)) {
            problem(pair.key as Node, `A release file has no key "${key}". Its keys: ${KEYS.join(', ')}.`);
        }
        values.set(key, pair.value as Node | null);
    }
    for (const key of KEYS.filter(each => !OPTIONAL.includes(each))) {
        if (!values.has(key)) {
            problems.push({ line: 1, column: 1, message: `The key "${key}" is missing.` });
        }
    }
    if (problems.length > 0) {
        return { problems };
    }
    const textOf = (node: Node | null | undefined): string | undefined => (isScalar(node) && typeof node.value === 'string' ? node.value : undefined);
    const partsOf = (uid: string, node: Node | null | undefined): Map<string, string> | undefined => {
        if (!isMap(node)) {
            problem(node, `The snippet ${uid} takes its parts with their checksums: { part: v1:9f3e21ab77c0 }.`);
            return undefined;
        }
        const parts = new Map<string, string>();
        for (const pair of node.items) {
            const name = textOf(pair.key as Node);
            const checksum = textOf(pair.value as Node);
            if (name === undefined || checksum === undefined || !CHECKSUM.test(checksum)) {
                problem((pair.value ?? pair.key) as Node, `The checksum of the part ${name ?? ''} is written with its rule and at least 12 digits: v1:9f3e21ab77c0.`);
                return undefined;
            }
            parts.set(name, checksum);
        }
        return parts;
    };

    const release = textOf(values.get('release'));
    if (release === undefined) {
        problem(values.get('release'), '"release" takes the name of the release.');
    }
    const date = textOf(values.get('date'));
    if (date === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        problem(values.get('date'), 'The date is written as 2026-03-20.');
    }
    const fingerprint = textOf(values.get('fingerprint'));
    if (values.has('fingerprint') && (fingerprint === undefined || !FINGERPRINT.test(fingerprint))) {
        problem(values.get('fingerprint'), 'The fingerprint is written with its rule and 64 digits: s1:9f3e21ab77c0….');
    }
    const relevant = textOf(values.get('ha-relevant'));
    if (values.has('ha-relevant') && relevant !== 'true' && relevant !== 'false') {
        problem(values.get('ha-relevant'), '"ha-relevant" takes true or false.');
    }
    const basedOnNode = values.get('based-on');
    const basedOn = isSeq(basedOnNode) ? basedOnNode.items.map(each => textOf(each as Node)) : [undefined];
    if (basedOn.includes(undefined)) {
        problem(basedOnNode, '"based-on" takes a list of releases: [1.0.0].');
    }
    const uids = new Map<string, ReleasePlace>();
    const snippets = new Map<string, ReleasedSnippet>();
    const snippetsNode = values.get('snippets');
    if (!isMap(snippetsNode)) {
        problem(snippetsNode, '"snippets" takes the uid of every snippet with its name and the checksums of its parts.');
    } else {
        for (const pair of snippetsNode.items) {
            const uid = textOf(pair.key as Node) ?? '';
            const entry = pair.value as Node | null;
            const name = isMap(entry) ? textOf(entry.get('name', true) as Node | undefined) : undefined;
            if (!isMap(entry) || name === undefined || !entry.has('parts') || entry.items.length !== 2) {
                problem(entry ?? pair.key as Node, `The snippet ${uid} takes its name and its parts: { name: 20260302-0900-customer-loyalty, parts: { part: v1:9f3e21ab77c0 } }.`);
                continue;
            }
            const parts = partsOf(uid, entry.get('parts', true) as Node | undefined);
            if (parts) {
                snippets.set(uid, { name, parts });
                uids.set(uid, place((pair.key as Node).range![0]));
            }
        }
    }
    const changed = new Map<string, ReleasedSnippet & { reason: string }>();
    const changedNode = values.get('changed');
    if (changedNode !== undefined && !isMap(changedNode)) {
        problem(changedNode, '"changed" takes the uid of every changed snippet with its name, its parts and the reason.');
    } else if (isMap(changedNode)) {
        for (const pair of changedNode.items) {
            const uid = textOf(pair.key as Node) ?? '';
            const entry = pair.value as Node | null;
            const reason = isMap(entry) ? textOf(entry.get('reason', true) as Node | undefined) : undefined;
            const name = isMap(entry) ? textOf(entry.get('name', true) as Node | undefined) : undefined;
            if (!isMap(entry) || reason === undefined || name === undefined || !entry.has('parts') || entry.items.length !== 3) {
                problem(entry ?? pair.key as Node, `The changed snippet ${uid} takes "name", "parts" and "reason".`);
                continue;
            }
            if (snippets.has(uid)) {
                problem(pair.key as Node, `The snippet ${uid} is listed under "snippets" and under "changed".`);
            }
            const parts = partsOf(uid, entry.get('parts', true) as Node | undefined);
            if (parts) {
                changed.set(uid, { name, parts, reason });
                uids.set(uid, place((pair.key as Node).range![0]));
            }
        }
    }
    let definitions: Map<string, string> | undefined;
    const definitionsNode = values.get('definitions');
    if (definitionsNode !== undefined && !isMap(definitionsNode)) {
        problem(definitionsNode, '"definitions" takes every view and function with the digest of its definition: { view v_order_totals: v1:9f3e21ab77c0 }.');
    } else if (isMap(definitionsNode)) {
        definitions = new Map();
        for (const pair of definitionsNode.items) {
            const name = textOf(pair.key as Node) ?? '';
            const digest = textOf(pair.value as Node);
            if (digest === undefined || !CHECKSUM.test(digest)) {
                problem((pair.value ?? pair.key) as Node, `The digest of ${name} is written with its rule and at least 12 digits: v1:9f3e21ab77c0.`);
                continue;
            }
            definitions.set(name, digest);
        }
    }
    if (problems.length > 0) {
        return { problems };
    }
    const places = {
        release: place(values.get('release')!.range![0]),
        basedOn: (basedOnNode as YAMLSeq).items.map(each => place((each as Node).range![0])),
        uids,
    };
    const file: ReleaseFile = {
        release: release!, date: date!, ...(fingerprint === undefined ? {} : { fingerprint }), basedOn: basedOn as string[], snippets, changed,
        ...(relevant === undefined ? {} : { haRelevant: relevant === 'true' }), ...(definitions === undefined ? {} : { definitions }),
    };
    return { file, places, problems: [] };
}
