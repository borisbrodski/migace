import { DocumentState, isOperationCancelled, URI } from 'langium';
import { startLanguageServer } from 'langium/lsp';
import { NodeFileSystem } from 'langium/node';
import { createConnection, type Diagnostic, ProposedFeatures } from 'vscode-languageserver/node';
import { ofAProjectInside } from './own-files.js';
import { createMigqlServices } from '../migql-module.js';

/** What a language server that is started gives to the one who started it: the services, to hook into them. */
export type StartedServer = ReturnType<typeof createMigqlServices>;

/** The URI of a file as the language server writes it, which is the name under which it knows a document. */
export function uriOfFile(file: string): string {
    return URI.file(file).toString();
}

/** The file of a URI of the language server, or nothing for a document that is no file. */
export function fileOfUri(uri: string): string | undefined {
    const parsed = URI.parse(uri);
    return parsed.scheme === 'file' ? parsed.fsPath : undefined;
}

/** What a started server has seen of its editor, and who wants to know. A listener may come late: the commands load their parts after the start. */
interface Seen {
    /** Who wants to know about which file the editor asks, and the file of its last question. */
    asked: Array<(file: string) => void>;
    last?: string;
    /** Who wants to know which file the author edits, and the open files that were edited. */
    edited: Array<(file: string) => void>;
    editedFiles: Set<string>;
    /** Whether the editor asks for the colours of a file again when the server says that they changed. */
    refreshesColours: boolean;
    /** The folders that the editor started the server for. */
    folders: string[];
}
const SEEN = new WeakMap<StartedServer, Seen>();

/**
 * Starts the language server of MigQL: an editor speaks the language server protocol with it, by default over the
 * standard input and output of this process. The process ends when the editor says so, or when it closes the input.
 */
export function startServer(input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stdout): StartedServer {
    const seen: Seen = { asked: [], edited: [], editedFiles: new Set(), refreshesColours: false, folders: [] };
    const connection = createConnection(ProposedFeatures.all, input, output, {
        messageStrategy: {
            handleMessage(message, next) {
                // This server is for snippets. What an editor sends about another file, such as migace.yaml, is not
                // taken in: a question gets the answer "nothing", and a notice that the file was opened or changed is dropped.
                seen.folders = foldersOf(message) ?? seen.folders;
                const other = otherFileOf(message, seen.folders);
                if (other === 'asked') {
                    return next({ ...message, method: NOTHING } as typeof message);
                }
                if (other === 'told') {
                    return;
                }
                const file = fileAskedAbout(message);
                if (file !== undefined) {
                    seen.last = file;
                    seen.asked.forEach(listener => listener(file));
                }
                return next(message);
            },
        },
    });
    connection.onRequest(NOTHING, () => null);
    const services = createMigqlServices({ connection, ...NodeFileSystem });
    services.migql.validation.EditorChecks.enabled = true;
    SEEN.set(services, seen);
    watchEdits(services, seen);
    services.shared.lsp.LanguageServer.onInitialize(({ capabilities }) => {
        seen.refreshesColours = capabilities.workspace?.semanticTokens?.refreshSupport === true;
    });
    startLanguageServer(services.shared);
    return services;
}

/** The method under which a question about a file that is no snippet is answered: with nothing. */
const NOTHING = 'migace/nothing';

/** The folders that an editor starts the server for, from the message with which it starts it. */
function foldersOf(message: object): string[] | undefined {
    const { method, params } = message as { method?: unknown, params?: { workspaceFolders?: Array<{ uri: string }> | null, rootUri?: string | null } };
    if (method !== 'initialize') {
        return undefined;
    }
    const uris = params?.workspaceFolders?.map(folder => folder.uri) ?? (params?.rootUri ? [params.rootUri] : []);
    return uris.flatMap(uri => fileOfUri(uri) ?? []);
}

/**
 * Whether a message is about one document that is not for this server: a question (`asked`) or a notice (`told`).
 * That is a document that is no snippet, and a snippet of a project inside one of the folders of the server, which
 * the server of that project serves. A message about files on the disk, such as a saved migace.yaml, names no
 * document and is none of the two.
 */
function otherFileOf(message: object, folders: readonly string[]): 'asked' | 'told' | undefined {
    const { id, method, params } = message as { id?: unknown, method?: unknown, params?: { textDocument?: { uri?: unknown } } };
    const uri = params?.textDocument?.uri;
    if (typeof method !== 'string' || typeof uri !== 'string') {
        return undefined;
    }
    const file = fileOfUri(uri);
    if (uri.toLowerCase().endsWith('.migql.yaml') && !(file !== undefined && ofAProjectInside(file, folders))) {
        return undefined;
    }
    return id !== undefined ? 'asked' : 'told';
}

/** The file of a question that the editor asks about one file. What it only reports, such as an edit, is no question. */
function fileAskedAbout(message: object): string | undefined {
    const { id, params } = message as { id?: unknown, params?: { textDocument?: { uri?: unknown } } };
    const uri = params?.textDocument?.uri;
    return id !== undefined && typeof uri === 'string' ? fileOfUri(uri) : undefined;
}

/**
 * Calls a listener with the file of every question that the editor asks about one file: its colours, what folds,
 * what stands under the mouse. An editor asks these for a file that it shows, so the file of the last question is the
 * one that the author looks at. The protocol has no message of its own for that. A listener that comes late is told
 * the file of the last question first.
 */
export function onAsked(server: StartedServer, listener: (file: string) => void): void {
    const seen = SEEN.get(server);
    seen?.asked.push(listener);
    if (seen?.last !== undefined) {
        listener(seen.last);
    }
}

/**
 * Calls a listener with the file of every document that the author changes. The opening of a file is no change.
 * A listener that comes late is told the open files that were edited before.
 */
export function onEdited(server: StartedServer, listener: (file: string) => void): void {
    const seen = SEEN.get(server);
    seen?.edited.push(listener);
    seen?.editedFiles.forEach(listener);
}

function watchEdits(server: StartedServer, seen: Seen): void {
    const documents = server.shared.workspace.TextDocuments;
    // An opened document is reported as content that changed too, right after its opening.
    const opening = new Set<string>();
    documents.onDidOpen(event => opening.add(event.document.uri));
    documents.onDidChangeContent(event => {
        const file = fileOfUri(event.document.uri);
        if (!opening.delete(event.document.uri) && file !== undefined) {
            seen.editedFiles.add(file);
            seen.edited.forEach(listener => listener(file));
        }
    });
    documents.onDidClose(event => {
        const file = fileOfUri(event.document.uri);
        if (file !== undefined) {
            seen.editedFiles.delete(file);
        }
    });
}

/** Calls a listener with the file of every document that the editor closes. */
export function onClosed(server: StartedServer, listener: (file: string) => void): void {
    server.shared.workspace.TextDocuments.onDidClose(event => {
        const file = fileOfUri(event.document.uri);
        if (file !== undefined) {
            listener(file);
        }
    });
}

/** Calls a listener with the file of every document that an editor opens or changes. */
export function onTyped(server: StartedServer, listener: (file: string) => void): void {
    server.shared.workspace.TextDocuments.onDidChangeContent(event => {
        const file = fileOfUri(event.document.uri);
        if (file !== undefined) {
            listener(file);
        }
    });
}

/** Calls a listener with every file of the server's folders that the editor reports as changed on the disk. */
export function onSaved(server: StartedServer, listener: (file: string) => void): void {
    server.shared.lsp.DocumentUpdateHandler.onWatchedFilesChange?.(params => {
        for (const change of params.changes) {
            const file = fileOfUri(change.uri);
            if (file !== undefined) {
                listener(file);
            }
        }
    });
}

/**
 * Tells the editor that the colours of the names changed, so that it asks for them again for the files that it shows.
 * An editor that cannot do that is told nothing, and gets the new colours with its next question.
 */
export function refreshColours(server: StartedServer): void {
    if (SEEN.get(server)?.refreshesColours) {
        void server.shared.lsp.Connection?.languages.semanticTokens.refresh();
    }
}

/**
 * Shows work that takes a moment as progress in the editor, with a title, until the function that this gives is
 * called. An editor that shows no progress is told nothing.
 */
export function showProgress(server: StartedServer, title: string): () => void {
    const shown = server.shared.lsp.Connection?.window.createWorkDoneProgress().then(progress => {
        progress.begin(title);
        return progress;
    });
    let done = false;
    return () => {
        if (!done) {
            done = true;
            void shown?.then(progress => progress.done());
        }
    };
}

/** Lets the editor show findings for a file that is no snippet, such as the project file. An empty list takes them away. */
export function publish(server: StartedServer, uri: string, findings: Diagnostic[]): void {
    void server.shared.lsp.Connection?.sendDiagnostics({ uri, diagnostics: findings });
}

/** Ends when the server has read the snippets of its folders for the first time: before that, an editor waits for its first answers. */
export function whenReady(server: StartedServer): Promise<void> {
    return server.shared.workspace.WorkspaceManager.ready;
}

/** The files that are open in the editor now. */
export function openFiles(server: StartedServer): string[] {
    return server.shared.workspace.TextDocuments.all().flatMap(document => fileOfUri(document.uri) ?? []);
}

/** The text of a file as the editor has it now, or nothing for a file that is not open there. */
export function typedText(server: StartedServer, file: string): string | undefined {
    // The server keeps a document under its address in one form, whatever way the editor wrote it.
    return server.shared.workspace.TextDocuments.get(uriOfFile(file))?.getText();
}

/**
 * Runs the checks of documents again, and lets the editor know what they give now. A document that the server does not
 * know is passed over.
 *
 * In Langium a new write to the workspace takes the place of the one that runs: the check that a key of the author has
 * started is interrupted by this one. So this one does what Langium does after a key: it builds every document that
 * is not checked to its end, the interrupted ones among them. When a later write interrupts this one in turn, that
 * write does the same, and nothing is lost.
 */
export async function checkAgain(server: StartedServer, uris: string[]): Promise<void> {
    const { DocumentBuilder, LangiumDocuments, WorkspaceLock } = server.shared.workspace;
    try {
        await WorkspaceLock.write(async token => {
            uris.map(uri => URI.parse(uri)).filter(uri => LangiumDocuments.hasDocument(uri))
                .forEach(uri => DocumentBuilder.resetToState(LangiumDocuments.getDocument(uri)!, DocumentState.IndexedReferences));
            await DocumentBuilder.update([], [], token);
        });
    } catch (error) {
        if (!isOperationCancelled(error)) {
            throw error;
        }
    }
}
