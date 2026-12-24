import { startLanguageServer } from 'langium/lsp';
import { NodeFileSystem } from 'langium/node';
import { createConnection, ProposedFeatures } from 'vscode-languageserver/node';
import { createMigqlServices } from '../migql-module.js';

/**
 * Starts the language server of MigQL: an editor speaks the language server protocol with it, by default over the
 * standard input and output of this process. The process ends when the editor says so, or when it closes the input.
 */
export function startServer(input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stdout): void {
    const connection = createConnection(ProposedFeatures.all, input, output);
    const { shared } = createMigqlServices({ connection, ...NodeFileSystem });
    startLanguageServer(shared);
}
