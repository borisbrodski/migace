import { createHash } from 'node:crypto';
import { Document, isMap, isScalar, isSeq, LineCounter, type Node, parseDocument, type Scalar, YAMLMap, YAMLSeq } from 'yaml';
import type { Checksum } from '../checksum/checksum.js';

/**
 * A release file: what one release ships. `mig release <version>` writes one file per release, and nobody edits it.
 * It lists the snippets that are new or changed in the release, by their `uid`, with their names and the checksums of their parts,
 * and it holds these snippets themselves and the views, functions, procedures and triggers of the release.
 * What a release has in all is its own entries and those of every release it builds on.
 */
export interface ReleaseFile {
    /** The form of the file. A file from before the releases kept what they shipped has none: it has checksums only. */
    format?: number;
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
    /**
     * The text of every snippet that the file lists, by its `uid`: the snippet as its file had it at the release, with
     * the line ends of every system. A file of the form before has none.
     */
    texts?: Map<string, string>;
    /** Every view, function, procedure and trigger that `schema/` had at the release, in the order of its files. A file of the form before has none. */
    objects?: ReleaseObject[];
}

/** A view, a function, a procedure or a trigger as a release shipped it. */
export interface ReleaseObject {
    kind: string;
    /** The name; for a function and a procedure with the types of its parameters; for a trigger with its table. */
    name: string;
    /** The statement that creates the object, as `schema/` had it, with the comments and the grants that belong to it. */
    statement: string;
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
    /** Where the text of every snippet starts in the list `snippets`, by its `uid`. */
    texts: Map<string, ReleasePlace>;
    /** Where every entry of `objects` starts, in their order. */
    objects: ReleasePlace[];
    /** The key `digests`, where the file has it. */
    digests?: ReleasePlace;
}

/**
 * The digests that a release file records of its texts: of the copy of every snippet, by its `uid`, and of the statement
 * of every object, by its kind and name. Each with the place where the file says it.
 */
export type ReleaseDigests = Map<string, ReleasePlace & { digest: string }>;

const DIGITS = 12;
const CHECKSUM = /^v\d+:[0-9a-f]{12,64}$/;
const DIGEST = /^t\d+:[0-9a-f]{12,64}$/;
const FINGERPRINT = /^s\d+:[0-9a-f]{64}$/;
/** The form that `mig release` writes. */
export const RELEASE_FORMAT = 2;
const KEYS = ['format', 'release', 'date', 'fingerprint', 'ha-relevant', 'based-on', 'checksums', 'changed', 'definitions', 'digests', 'objects', 'snippets'];
/** The keys of the form before: the checksums stood under `snippets`. */
const KEYS_BEFORE = ['release', 'date', 'fingerprint', 'ha-relevant', 'based-on', 'snippets', 'changed', 'definitions'];
const OPTIONAL = ['fingerprint', 'ha-relevant', 'changed', 'definitions', 'digests'];
const OBJECT_KINDS = ['view', 'function', 'procedure', 'trigger'];
const ENTRY = '  - ';
const INSIDE = '    ';

/**
 * The text of a snippet file as a release file keeps it: with the line ends of every system, without a byte order
 * mark, and without empty lines before its first and after its last line. Nothing else changes, no comment and no space.
 */
export function releasedText(text: string): string {
    const lines = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n');
    const blank = (line: string | undefined) => line !== undefined && line.trim() === '';
    while (blank(lines[0])) {
        lines.shift();
    }
    while (blank(lines.at(-1))) {
        lines.pop();
    }
    return `${lines.join('\n')}\n`;
}

/**
 * The digest of a text that a release file keeps, with its rule: of the copy of a snippet, or of the statement of an
 * object. Every character counts, a comment as much as a statement: the checksums of the parts guard what a database
 * runs, and this digest guards the text. A file whose text does not give it was edited.
 */
export function textDigest(text: string): string {
    return `t1:${createHash('sha256').update(text, 'utf8').digest('hex').slice(0, DIGITS)}`;
}

/** The statement of an object as a release file keeps and digests it: without the empty lines after its end. */
const statementOf = (object: ReleaseObject) => object.statement.replace(/\n+$/, '');

/** How the digests name an object: by its kind and name, as `definitions` does. */
export const objectLabel = (object: Pick<ReleaseObject, 'kind' | 'name'>) => `${object.kind} ${object.name}`;

/** Whether a text gives the digest that a release file records for it: the same rule, and the same digits as far as they are written. */
export function sameDigest(recorded: string, text: string): boolean {
    return recorded.startsWith('t1:') && createHash('sha256').update(text, 'utf8').digest('hex').startsWith(recorded.slice(3));
}

/** A snippet as an entry of the list `snippets`: its lines, moved in. */
function entryOf(text: string): string {
    // Only the line end after the last line goes: the spaces of that line are text of the snippet.
    return releasedText(text).replace(/\n$/, '').split('\n').map((line, index) => (index === 0 ? ENTRY + line : line === '' ? '' : INSIDE + line)).join('\n');
}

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
    root.set('format', RELEASE_FORMAT);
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
    root.set('checksums', snippets);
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
    // The snippets are no values of this document: each is the text of its file, moved in, so that no comment is lost.
    const names = new Map([...file.snippets, ...file.changed].map(([uid, entry]) => [uid, entry.name]));
    const texts = [...(file.texts ?? [])].sort(([a], [b]) => byCharacters(names.get(a) ?? a, names.get(b) ?? b));
    const digests = new Map([
        ...texts.map(([uid, text]): [string, string] => [uid, textDigest(releasedText(text))]),
        ...(file.objects ?? []).map((object): [string, string] => [objectLabel(object), textDigest(statementOf(object))]),
    ]);
    if (digests.size > 0) {
        root.set('digests', document.createNode(digests));
    }
    // A text that ends with a line end is written as a block: the statement of every object, also one of a single line.
    root.set('objects', document.createNode((file.objects ?? []).map(object => ({ ...object, statement: `${statementOf(object)}\n` }))));
    const entries = texts.map(([, text]) => `${entryOf(text)}\n`);
    return `# Written by "mig release". Do not edit this file.\n${document.toString({ lineWidth: 0, flowCollectionPadding: true })}`
        + (entries.length === 0 ? 'snippets: []\n' : `snippets:\n${entries.join('')}`);
}

const byCharacters = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The entries of the list `snippets`: the lines after the key, each entry with its text as the file of the snippet
 * had it. The list is read as text and not as YAML: MigQL reads a snippet with a reader of its own.
 */
function entriesOf(lines: string[], first: number): { entries: Array<{ line: number, text: string }>, stray?: number } {
    const entries: Array<{ line: number, lines: string[] }> = [];
    for (const [index, line] of lines.entries()) {
        if (line.startsWith(ENTRY) || line === ENTRY.trimEnd()) {
            entries.push({ line: first + index, lines: [line.slice(ENTRY.length)] });
        } else if (entries.length > 0 && (line.startsWith(INSIDE) || line.trim() === '')) {
            entries.at(-1)!.lines.push(line.startsWith(INSIDE) ? line.slice(INSIDE.length) : '');
        } else if (line.trim() !== '') {
            return { entries: [], stray: first + index };
        }
    }
    return { entries: entries.map(entry => ({ line: entry.line, text: releasedText(entry.lines.join('\n')) })) };
}

/** Reads the text of a release file. A file with a problem gives no content. */
export function readReleaseFile(written: string): { file?: ReleaseFile, places?: ReleasePlaces, digests?: ReleaseDigests, problems: ReleaseFileProblem[] } {
    const all = written.replace(/\r\n?/g, '\n').split('\n');
    // The file with the snippets ends with their list. What stands before it is YAML with short values; the form before is YAML all through.
    const formatted = all.some(line => line.startsWith('format:'));
    const listAt = formatted ? all.findIndex(line => line.startsWith('snippets:')) : -1;
    const text = listAt < 0 ? written : all.slice(0, listAt).map(line => `${line}\n`).join('');
    const keys = formatted ? KEYS : KEYS_BEFORE;
    const checksumsKey = formatted ? 'checksums' : 'snippets';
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
        if (!keys.includes(key)) {
            problem(pair.key as Node, `A release file has no key "${key}". Its keys: ${KEYS.join(', ')}.`);
        }
        values.set(key, pair.value as Node | null);
    }
    for (const key of keys.filter(each => !OPTIONAL.includes(each))) {
        if (!values.has(key) && !(key === 'snippets' && listAt >= 0)) {
            problems.push({ line: 1, column: 1, message: `The key "${key}" is missing.` });
        }
    }
    if (problems.length > 0) {
        return { problems };
    }
    const texts = new Map<string, string>();
    const textPlaces = new Map<string, ReleasePlace>();
    if (formatted) {
        const format = values.get('format');
        if (!isScalar(format) || format.value !== String(RELEASE_FORMAT)) {
            const said = format?.range ? text.slice(format.range[0], format.range[1]) : '';
            problem(format, `A release file has "format: ${RELEASE_FORMAT}", and this one says ${said}. If a newer version of MIG-Ace wrote it, use that version.`);
            return { problems };
        }
        const key = all[listAt].trimEnd();
        const { entries, stray } = key === 'snippets:' ? entriesOf(all.slice(listAt + 1), listAt + 2) : { entries: [] };
        if (key !== 'snippets:' && key !== 'snippets: []') {
            problems.push({ line: listAt + 1, column: 1, message: '"snippets" takes the list of the snippets, each as its file has it.' });
        } else if (stray !== undefined) {
            problems.push({ line: stray, column: 1, message: 'This line belongs to no entry of "snippets": an entry starts with "  - ", and its other lines with four spaces.' });
        }
        for (const entry of entries) {
            const uid = /^uid:[ \t]*(\S+)/m.exec(entry.text)?.[1];
            const at = { line: entry.line, column: ENTRY.length + 1 };
            if (uid === undefined) {
                problems.push({ ...at, message: 'An entry of "snippets" is a snippet as its file has it, and this one has no uid.' });
            } else if (texts.has(uid)) {
                problems.push({ ...at, message: `The snippet ${uid} is twice in the list "snippets".` });
            } else {
                texts.set(uid, entry.text);
                textPlaces.set(uid, at);
            }
        }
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
    const snippetsNode = values.get(checksumsKey);
    if (!isMap(snippetsNode)) {
        problem(snippetsNode, `"${checksumsKey}" takes the uid of every snippet with its name and the checksums of its parts.`);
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
                problem(pair.key as Node, `The snippet ${uid} is listed under "${checksumsKey}" and under "changed".`);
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
    const digests: ReleaseDigests = new Map();
    const digestsNode = values.get('digests');
    if (digestsNode !== undefined && !isMap(digestsNode)) {
        problem(digestsNode, '"digests" takes the digest of the text of every snippet, by its uid, and of every object, by its kind and name: { view v_order_totals: t1:9f3e21ab77c0 }.');
    } else if (isMap(digestsNode)) {
        for (const pair of digestsNode.items) {
            const name = textOf(pair.key as Node) ?? '';
            const digest = textOf(pair.value as Node);
            if (digest === undefined || !DIGEST.test(digest)) {
                problem((pair.value ?? pair.key) as Node, `The digest of ${name} is written with its rule and at least 12 digits: t1:9f3e21ab77c0.`);
                continue;
            }
            digests.set(name, { digest, ...place((pair.value as Node).range![0]) });
        }
    }
    const objects: ReleaseObject[] = [];
    const objectPlaces: ReleasePlace[] = [];
    const objectsNode = values.get('objects');
    if (formatted && !isSeq(objectsNode)) {
        problem(objectsNode, '"objects" takes the list of the views, functions, procedures and triggers of the release, each with "kind", "name" and "statement".');
    } else if (isSeq(objectsNode)) {
        for (const item of objectsNode.items as Node[]) {
            const [kind, name, statement] = ['kind', 'name', 'statement'].map(key => (isMap(item) ? textOf(item.get(key, true) as Node | undefined) : undefined));
            if (!isMap(item) || item.items.length !== 3 || kind === undefined || !OBJECT_KINDS.includes(kind) || name === undefined || statement === undefined) {
                problem(item, 'An object takes "kind", "name" and "statement".');
                continue;
            }
            objects.push({ kind, name, statement: statement.replace(/\n+$/, '') });
            objectPlaces.push(place(item.range![0]));
        }
    }
    if (problems.length > 0) {
        return { problems };
    }
    const places = {
        release: place(values.get('release')!.range![0]),
        basedOn: (basedOnNode as YAMLSeq).items.map(each => place((each as Node).range![0])),
        uids,
        texts: textPlaces,
        objects: objectPlaces,
        ...(isMap(digestsNode) && digestsNode.items.length > 0 ? { digests: place(((digestsNode.items[0].key) as Node).range![0]) } : {}),
    };
    const file: ReleaseFile = {
        ...(formatted ? { format: RELEASE_FORMAT } : {}),
        release: release!, date: date!, ...(fingerprint === undefined ? {} : { fingerprint }), basedOn: basedOn as string[], snippets, changed,
        ...(relevant === undefined ? {} : { haRelevant: relevant === 'true' }), ...(definitions === undefined ? {} : { definitions }),
        ...(formatted ? { texts, objects } : {}),
    };
    return { file, places, digests, problems: [] };
}
