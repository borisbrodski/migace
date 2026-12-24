import { PassThrough } from 'node:stream';
import { describe, expect, test } from 'vitest';
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import { startServer } from '../../src/lsp/server.js';

// M8.1-AC-06
describe('The language server on two streams', () => {
    test('answers an editor that introduces itself, and says what it can do in a snippet', async () => {
        const toServer = new PassThrough();
        const fromServer = new PassThrough();
        startServer(toServer, fromServer);
        const editor = createMessageConnection(new StreamMessageReader(fromServer), new StreamMessageWriter(toServer));
        editor.listen();

        const { capabilities } = await editor.sendRequest<{ capabilities: Record<string, unknown> }>('initialize', { processId: process.pid, rootUri: null, capabilities: {} });

        expect(capabilities).toMatchObject({
            hoverProvider: true, definitionProvider: true, codeActionProvider: expect.anything(), completionProvider: expect.anything(),
            textDocumentSync: expect.anything(),
        });
        // The streams stay open: closing the input ends the process of a language server, which here is the one of the tests.
        editor.dispose();
    });
});
