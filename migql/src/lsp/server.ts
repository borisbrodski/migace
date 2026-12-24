import { DocumentState, isOperationCancelled, URI } from 'langium';
import { startLanguageServer } from 'langium/lsp';
import { NodeFileSystem } from 'langium/node';
import { createConnection, ProposedFeatures } from 'vscode-languageserver/node';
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

/** The text of a file as the editor has it now, or nothing for a file that is not open there. */
export function typedText(server: StartedServer, file: string): string | undefined {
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
