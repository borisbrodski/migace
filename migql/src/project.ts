import { readText } from '@openbrod/migace-core';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { GrammarUtils, type LangiumDocument, URI } from 'langium';
import { NodeFileSystem, NodeFileSystemProvider } from 'langium/node';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { type Checksum, partChecksums } from './checksum/checksum.js';
import type { Snippet } from './generated/ast.js';
import { createMigqlServices } from './migql-module.js';
import { markArchived, nameEntry } from './model/snippet.js';
import { RELEASED_SNIPPET_GONE, type ReleaseGuard } from './releases/project-guard.js';

const FILE_ENDING = '.migql.yaml';

export interface Problem {
    /** The file, relative to the folder of the project, with `/` between folders. */
    file: string;
    /** Line and column start at 1. */
    line: number;
    column: number;
    severity: 'error' | 'warning' | 'info' | 'hint';
    message: string;
    /** The code of the check, where it has one. A command treats some findings by their code. */
    code?: string;
}

/** One snippet file of a project. */
export interface ProjectSnippet {
    /** The file, relative to the folder of the project. */
    file: string;
    snippet: Snippet;
    /** The checksum of every part, by the name of the part. */
    checksums: Map<string, Checksum>;
    /** The file is in the archive folder: the snippet is read, and is no longer in the script. */
    archived: boolean;
}

export interface Project {
    /** The snippet files of the project, relative to its folder, in the order of their names. */
    readonly files: string[];
    /** The snippets of the project, in the order of their files. */
    readonly snippets: ProjectSnippet[];
    /** The problems of all files, ordered by file and place. */
    readonly problems: Problem[];
    /** Reads again what changed on disk and runs the checks again. */
    refresh(): Promise<void>;
}

/**
 * A file as the one writes it who wrote the folder. The path of a URI comes back from the library with a small letter
 * for the drive on Windows, where a caller has `C:`; a caller that keeps texts by the paths it built from the folder
 * would not find them. `paths` is for a test.
 */
export function asTheFolderIsWritten(folder: string, file: string, paths: Pick<typeof path, 'join' | 'relative'> = path): string {
    return paths.join(folder, paths.relative(folder, file));
}

/** The files of the disk, with a text of the caller in place of the content of a file where there is one. */
class FilesWithTexts extends NodeFileSystemProvider {
    constructor(private readonly textOf: (file: string) => string) {
        super();
    }

    override readFile(uri: URI): Promise<string> {
        return Promise.resolve(this.textOf(uri.fsPath));
    }
}

/**
 * Loads every snippet file below a folder as one project.
 * A file with problems does not stop the others: the problems of all files are collected.
 * `releases` is the folder of the release files; without it, the project file above the folder says where it is.
 * The problems of the release files stand after those of the snippets, each file relative to the folder.
 * `archive` is the folder of the archived snippets. They are read with the others, so that their slugs stay taken
 * and references to them are checked; each is marked as archived.
 * `texts` gives the text of a file where it is not the content of the file: what an author has typed in an editor.
 */
export async function loadProject(folder: string, options: { releases?: string, archive?: string, texts?: (file: string) => string | undefined } = {}): Promise<Project> {
    // The text of a file: what the caller gives for it, such as what an author has typed in an editor, or else the file.
    const root = path.resolve(folder);
    const textOf = (file: string) => options.texts?.(asTheFolderIsWritten(root, file)) ?? readText(file, path.relative(path.dirname(root), file).split(path.sep).join('/'));
    const { shared, migql } = createMigqlServices({ fileSystemProvider: () => new FilesWithTexts(textOf) });
    const documents = shared.workspace.LangiumDocuments;
    const builder = shared.workspace.DocumentBuilder;
    const guard = migql.releases.ReleaseGuard;
    guard.folder = options.releases === undefined ? undefined : path.resolve(options.releases);
    const archive = options.archive === undefined ? undefined : path.resolve(options.archive);
    const inArchive = (document: LangiumDocument) => archive !== undefined && !path.relative(archive, document.uri.fsPath).startsWith('..');
    const relative = (document: LangiumDocument) => path.relative(root, document.uri.fsPath).split(path.sep).join('/');

    const project = {
        files: [] as string[],
        snippets: [] as ProjectSnippet[],
        problems: [] as Problem[],
        async refresh(): Promise<void> {
            const archived = archive !== undefined && fs.existsSync(archive) ? snippetFiles(archive) : [];
            const onDisk = new Map([...snippetFiles(root), ...archived].map(file => [URI.file(file).toString(), file]));
            const deleted = documents.all.filter(document => !onDisk.has(document.uri.toString())).map(document => document.uri).toArray();
            const changed = [...onDisk].filter(([uri, file]) => {
                const loaded = documents.getDocument(URI.parse(uri));
                return !loaded || loaded.textDocument.getText() !== textOf(file);
            }).map(([uri]) => URI.parse(uri));
            await builder.update(changed, deleted);
            await builder.build(documents.all.toArray(), { validation: true });
            // By characters, not by the rules of a language: the order is the same on every computer.
            const loaded = documents.all.toArray().sort((a, b) => (relative(a) < relative(b) ? -1 : relative(a) > relative(b) ? 1 : 0));
            project.files = loaded.map(relative);
            project.snippets = loaded.map(document => ({
                file: relative(document),
                snippet: document.parseResult.value as Snippet,
                checksums: partChecksums(migql.parser.Lexer.tokenize(document.textDocument.getText()).tokens),
                archived: inArchive(document),
            }));
            project.snippets.filter(each => each.archived).forEach(each => markArchived(each.snippet));
            project.problems = [
                ...loaded.flatMap(document => [...problemsOf(document, relative(document)), ...(inArchive(document) ? misplaced(document, relative(document), archive!) : [])]
                    .sort((a, b) => a.line - b.line || a.column - b.column)),
                ...releaseProblems(guard, root),
            ];
        },
    };
    await project.refresh();
    return project;
}

/**
 * Loads snippets that are given as texts, as one project: the snippets that a release shipped, which its release file
 * holds and no folder. They are checked like the files of a folder. No release guards them: they are what was released.
 */
export async function loadSnippetTexts(texts: string[]): Promise<Project> {
    const { shared, migql } = createMigqlServices(NodeFileSystem);
    const documents = texts.map((text, index) => {
        const name = /^(?:migration|repair):[ \t]*(\S+)/m.exec(text)?.[1] ?? `snippet-${index + 1}`;
        // No file: the guard of released snippets looks at files only.
        return shared.workspace.LangiumDocumentFactory.fromString(text, URI.parse(`released:/${name}${FILE_ENDING}`));
    });
    documents.forEach(document => shared.workspace.LangiumDocuments.addDocument(document));
    await shared.workspace.DocumentBuilder.build(documents, { validation: true });
    const file = (document: LangiumDocument) => document.uri.path.slice(1);
    const loaded = [...documents].sort((a, b) => (file(a) < file(b) ? -1 : file(a) > file(b) ? 1 : 0));
    return {
        files: loaded.map(file),
        snippets: loaded.map(document => ({
            file: file(document),
            snippet: document.parseResult.value as Snippet,
            checksums: partChecksums(migql.parser.Lexer.tokenize(document.textDocument.getText()).tokens),
            archived: false,
        })),
        problems: loaded.flatMap(document => problemsOf(document, file(document))),
        refresh: async () => undefined,
    };
}

function snippetFiles(folder: string): string[] {
    return fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
        const file = path.join(folder, entry.name);
        if (entry.isDirectory()) {
            return entry.name === 'node_modules' || entry.name.startsWith('.') ? [] : snippetFiles(file);
        }
        return entry.name.endsWith(FILE_ENDING) ? [file] : [];
    });
}

const SEVERITY = {
    [DiagnosticSeverity.Error]: 'error',
    [DiagnosticSeverity.Warning]: 'warning',
    [DiagnosticSeverity.Information]: 'info',
    [DiagnosticSeverity.Hint]: 'hint',
} as const;

/** An archived snippet stands in the folder of the year of its time stamp. Another place is a warning with the folder where it belongs. */
function misplaced(document: LangiumDocument, file: string, archive: string): Problem[] {
    const entry = nameEntry(document.parseResult.value as Snippet);
    const year = /^\d{4}/.exec(entry?.name ?? '')?.[0];
    if (!entry || year === undefined || path.relative(archive, path.dirname(document.uri.fsPath)) === year) {
        return [];
    }
    const { start } = (GrammarUtils.findNodeForProperty(entry.$cstNode, 'name') ?? entry.$cstNode!).range;
    return [{ file, line: start.line + 1, column: start.character + 1, severity: 'warning', message: `An archived snippet stands in the folder of its year. This one belongs in ${year}/ of the archive.` }];
}

/** The problems of the release files, and the released snippets that are gone, each at its release file. */
function releaseProblems(guard: ReleaseGuard, root: string): Problem[] {
    const folder = guard.folderFor(path.join(root, 'any'));
    if (folder === undefined) {
        return [];
    }
    const file = (name: string) => path.relative(root, path.join(folder, name)).split(path.sep).join('/');
    return [
        ...guard.releasesOf(folder).problems.map((each): Problem => ({ ...each, file: file(each.file), severity: 'error' })),
        // A released snippet is never deleted: without its file no script is written.
        ...guard.goneOf(folder).map((each): Problem => ({ ...each, file: file(each.file), severity: 'error', code: RELEASED_SNIPPET_GONE })),
    ].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line || a.column - b.column));
}

function problemsOf(document: LangiumDocument, file: string): Problem[] {
    return (document.diagnostics ?? [])
        .map(diagnostic => ({
            file,
            line: diagnostic.range.start.line + 1,
            column: diagnostic.range.start.character + 1,
            severity: SEVERITY[diagnostic.severity ?? DiagnosticSeverity.Error],
            message: typeof diagnostic.message === 'string' ? diagnostic.message : diagnostic.message.value,
            ...(typeof diagnostic.code === 'string' ? { code: diagnostic.code } : {}),
        }))
        .sort((a, b) => a.line - b.line || a.column - b.column);
}
