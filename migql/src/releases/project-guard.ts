import { readText } from '@openbrod/migace-core';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { type AstNode, DocumentState, type LangiumDocument, type LangiumDocuments, URI } from 'langium';
import { parse } from 'yaml';
import { type Checksum, partChecksums } from '../checksum/checksum.js';
import { isChangedEntry, isFormerNamesEntry, isUidEntry, type Part, type Snippet } from '../generated/ast.js';
import type { MigqlServices } from '../migql-module.js';
import { nameEntry, partsOf } from '../model/snippet.js';
import { comparisonOf, guard, type GuardFinding, type GuardSnippet, messageOf } from './guard.js';
import { readReleases, type Releases } from './releases.js';

/** The code of a finding of the guard: a warning while the author works, an error in the proof and in a release. */
export const RELEASED_PART = 'migql.released-part';
/** The code of the error about a released snippet that has no file any more. */
export const RELEASED_SNIPPET_GONE = 'migql.released-snippet-gone';
/** The code of the warning about a `changed` that excuses nothing. */
export const CHANGED_WITHOUT_EFFECT = 'migql.changed-without-effect';

const PROJECT_FILE = 'migace.yaml';
const DEFAULT_FOLDER = 'releases';

/** What the guard has to know about a snippet. A snippet without a name or a `uid` has an error of its own and is left out. */
export function guardSnippetOf(snippet: Snippet, checksums: Map<string, Checksum>): GuardSnippet | undefined {
    const uid = snippet.entries.find(isUidEntry)?.value;
    const name = nameEntry(snippet)?.name;
    if (!uid || !name) {
        return undefined;
    }
    const changed = snippet.entries.find(isChangedEntry);
    const text = snippet.$document?.textDocument.getText();
    return {
        uid, name,
        parts: partsOf(snippet).map(part => ({
            name: part.name,
            formerNames: part.entries.filter(isFormerNamesEntry).flatMap(entry => entry.names),
            checksum: checksums.get(part.name) ?? '',
        })),
        ...(changed ? { changed: changed.reason ?? '' } : {}),
        ...(text === undefined ? {} : { text: withoutChanged(text, snippet) }),
    };
}

export function guardSnippets(snippets: Array<{ snippet: Snippet, checksums: Map<string, Checksum> }>): GuardSnippet[] {
    return snippets.flatMap(each => guardSnippetOf(each.snippet, each.checksums) ?? []);
}

/** A finding of the guard at a place of a snippet file. */
export interface FindingAtNode {
    severity: 'warning';
    message: string;
    code: string;
    node: AstNode;
    property?: string;
}

interface Guarded {
    releases: Releases;
    findings: GuardFinding[];
    snippets: Map<string, GuardSnippet>;
}

/**
 * The guard of released snippets for the documents of a workspace. A command names the folder of the releases; a
 * language server has no settings of a command, so there the folder is found from the project file above a snippet.
 */
export class ReleaseGuard {

    /** The folder of the releases, where a command names it. */
    folder?: string;

    private readonly documents: LangiumDocuments;
    private readonly services: MigqlServices;
    /** What was read and found for a folder of releases. It holds for one build. */
    private guarded = new Map<string, Guarded>();
    private found = new Map<string, string | undefined>();

    constructor(services: MigqlServices) {
        this.services = services;
        this.documents = services.shared.workspace.LangiumDocuments;
        // Release files and other snippets can change between two builds: every build reads and compares again.
        services.shared.workspace.DocumentBuilder.onBuildPhase(DocumentState.Linked, () => this.forget());
    }

    forget(): void {
        this.guarded = new Map();
        this.found = new Map();
    }

    /** The folder of the releases for a snippet file, or nothing where no project is found. */
    folderFor(file: string): string | undefined {
        // One spelling for a folder: on Windows the path of a document has its drive letter in lower case, another path may not.
        return this.folder ?? this.folderOfProject(path.dirname(URI.file(path.resolve(file)).fsPath));
    }

    /** What the release files of a folder say, and their problems. */
    releasesOf(folder: string): Releases {
        return this.guardedOf(folder).releases;
    }

    /** The findings of the guard for one snippet file, each at its place. */
    findingsOf(document: LangiumDocument): FindingAtNode[] {
        const folder = this.fileOf(document) === undefined ? undefined : this.folderFor(this.fileOf(document)!);
        const snippet = document.parseResult.value as Snippet;
        const uid = snippet.entries?.find(isUidEntry)?.value;
        if (folder === undefined || uid === undefined) {
            return [];
        }
        const { findings, snippets, releases } = this.guardedOf(folder);
        const name = nameEntry(snippet)?.name;
        // Two files with one uid have an error of their own; the findings stand at the file whose name they carry.
        const own = snippets.get(uid);
        return own?.name !== name ? [] : findings.filter(each => each.uid === uid && each.kind !== 'gone' && !('excused' in each && each.excused)).map(each => {
            const message = messageOf(each, own);
            if (each.kind === 'changed-without-effect') {
                return { severity: 'warning', message, code: CHANGED_WITHOUT_EFFECT, node: snippet.entries.find(isChangedEntry)! };
            }
            // A missing part has no place of its own: its finding stands at the name of the snippet.
            const part = 'part' in each ? partsOf(snippet).find(part => part.name === each.part) : undefined;
            const comparison = each.kind === 'edited' && part ? this.comparisonOf(part, document, releases, each.releases[0]) : [];
            return { severity: 'warning', message: [message, ...comparison].join('\n'), code: RELEASED_PART, node: part ?? nameEntry(snippet)!, property: 'name' };
        });
    }

    /**
     * The part of a snippet that got another name since its release, with the name that was released: the snippet lacks
     * exactly one released part and has exactly one part that no release has, and that part names no former name yet.
     * With more than one of either, nobody can say which was which.
     */
    renamedPartOf(document: LangiumDocument): { released: string, part: Part } | undefined {
        const folder = this.fileOf(document) === undefined ? undefined : this.folderFor(this.fileOf(document)!);
        const snippet = document.parseResult.value as Snippet;
        const uid = snippet.entries?.find(isUidEntry)?.value;
        if (folder === undefined || uid === undefined) {
            return undefined;
        }
        const ofSnippet = this.guardedOf(folder).findings.filter(each => each.uid === uid);
        const missing = ofSnippet.filter(each => each.kind === 'missing');
        const added = ofSnippet.filter(each => each.kind === 'added');
        const part = missing.length === 1 && added.length === 1 ? partsOf(snippet).find(each => each.name === added[0].part) : undefined;
        return part && !part.entries.some(isFormerNamesEntry) ? { released: missing[0].part, part } : undefined;
    }

    /**
     * What changed in an edited part: its lines in the release file against its lines in the snippet file. Nothing
     * where the release file is of the form before and does not have the snippet.
     */
    private comparisonOf(part: Part, document: LangiumDocument, releases: Releases, release: string): string[] {
        const snippet = document.parseResult.value as Snippet;
        const text = releases.set.records(snippet.entries.find(isUidEntry)!.value).find(record => record.release === release)?.text;
        if (text === undefined) {
            return [];
        }
        const names = [part.name, ...part.entries.filter(isFormerNamesEntry).flatMap(entry => entry.names)];
        const released = partsOf(this.services.parser.LangiumParser.parse<Snippet>(text).value).find(each => names.includes(each.name));
        const linesOf = (of: Part | undefined, all: string) => (of?.$cstNode ? all.split(/\r?\n/).slice(of.$cstNode.range.start.line, of.$cstNode.range.end.line + 1) : []);
        return comparisonOf(release, linesOf(released, text), linesOf(part, document.textDocument.getText()));
    }

    /** The snippets that a release lists and that no file has: one finding at each release that has the newest record. */
    goneOf(folder: string): Array<{ file: string, line: number, column: number, message: string }> {
        const { releases, findings } = this.guardedOf(folder);
        return findings.flatMap(finding => (finding.kind !== 'gone' ? [] : releases.files
            .filter(each => finding.releases.includes(each.file.release))
            .map(each => ({ file: each.name, ...each.places.uids.get(finding.uid)!, message: messageOf(finding) }))));
    }

    private guardedOf(folder: string): Guarded {
        let guarded = this.guarded.get(folder);
        if (!guarded) {
            const releases = readReleases(folder);
            const snippets = this.documents.all.toArray()
                .filter(document => this.fileOf(document) !== undefined && this.folderFor(this.fileOf(document)!) === folder)
                .flatMap(document => guardSnippetOf(document.parseResult.value as Snippet, this.checksumsOf(document)) ?? []);
            // Two files with one uid have an error of their own. Which of them is the released snippet is not known, so the guard says nothing of them.
            const twice = new Set(snippets.map(each => each.uid).filter((uid, index, all) => all.indexOf(uid) !== index));
            const findings = guard(snippets, releases.set).filter(each => !twice.has(each.uid));
            guarded = { releases, findings, snippets: new Map(snippets.map(each => [each.uid, each])) };
            this.guarded.set(folder, guarded);
        }
        return guarded;
    }

    private checksumsOf(document: LangiumDocument): Map<string, Checksum> {
        return partChecksums(this.services.parser.Lexer.tokenize(document.textDocument.getText()).tokens);
    }

    private fileOf(document: LangiumDocument): string | undefined {
        return document.uri.scheme === 'file' ? document.uri.fsPath : undefined;
    }

    /** `releases` of the nearest project file at or above a folder. */
    private folderOfProject(folder: string): string | undefined {
        if (this.found.has(folder)) {
            return this.found.get(folder);
        }
        const file = path.join(folder, PROJECT_FILE);
        const parent = path.dirname(folder);
        const result = fs.existsSync(file) ? path.join(folder, settingOf(file)) : parent === folder ? undefined : this.folderOfProject(parent);
        this.found.set(folder, result);
        return result;
    }
}

/** The setting `releases` of a project file. A file that cannot be read is the matter of the commands; here it gives the default. */
function settingOf(file: string): string {
    try {
        const settings = parse(readText(file)) as { releases?: unknown } | null;
        return typeof settings?.releases === 'string' && settings.releases.trim() !== '' ? settings.releases.replace(/[\\/]+$/, '') : DEFAULT_FOLDER;
    } catch {
        return DEFAULT_FOLDER;
    }
}

/**
 * The text of a snippet file without its `changed:`: the lines of the key and of its reason are gone, and nothing
 * else has changed, not even white space. `mig release` writes this once it has recorded the change.
 */
export function withoutChanged(text: string, snippet: Snippet): string {
    const node = snippet.entries.find(isChangedEntry)?.$cstNode;
    if (!node) {
        return text;
    }
    const start = text.lastIndexOf('\n', node.offset - 1) + 1;
    const newline = text.indexOf('\n', node.end);
    return text.slice(0, start) + (newline < 0 ? '' : text.slice(newline + 1));
}
