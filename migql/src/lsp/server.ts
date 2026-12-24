import { DocumentState, isOperationCancelled, URI } from 'langium';
import { startLanguageServer } from 'langium/lsp';
import { NodeFileSystem } from 'langium/node';
import { createConnection, type Diagnostic, ProposedFeatures } from 'vscode-languageserver/node';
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

/**
 * Starts the language server of MigQL: an editor speaks the language server protocol with it, by default over the
 * standard input and output of this process. The process ends when the editor says so, or when it closes the input.
 */
export function startServer(input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stdout): StartedServer {
    const connection = createConnection(ProposedFeatures.all, input, output);
    const services = createMigqlServices({ connection, ...NodeFileSystem });
    services.migql.validation.EditorChecks.enabled = true;
    startLanguageServer(services.shared);
    return services;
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
