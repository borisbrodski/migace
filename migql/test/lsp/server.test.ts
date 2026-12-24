import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { DocumentState } from 'langium';
import { describe, expect, test } from 'vitest';
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import { checkAgain, onAsked, onClosed, onEdited, refreshColours, showProgress, startServer, typedText } from '../../src/lsp/server.js';
import { createMigql, lines } from '../support.js';

// M8.1-AC-06
describe('The language server on two streams', () => {
    test('answers an editor that introduces itself, and says what it can do in a snippet', async () => {
        const toServer = new PassThrough();
        const fromServer = new PassThrough();
        const server = startServer(toServer, fromServer);
        const editor = createMessageConnection(new StreamMessageReader(fromServer), new StreamMessageWriter(toServer));
        editor.listen();

        const { capabilities } = await editor.sendRequest<{ capabilities: Record<string, unknown> }>('initialize', { processId: process.pid, rootUri: null, capabilities: {} });

        expect(capabilities).toMatchObject({
            hoverProvider: true, definitionProvider: true, codeActionProvider: expect.anything(), completionProvider: expect.anything(),
            textDocumentSync: expect.anything(),
        });
        // A language server makes the checks of an editor; the services of a command do not.
        expect(server.migql.validation.EditorChecks.enabled).toBe(true);
        expect(createMigql().services.migql.validation.EditorChecks.enabled).toBe(false);
        // The streams stay open: closing the input ends the process of a language server, which here is the one of the tests.
        editor.dispose();
    });
});

// M8.1-AC-06
describe('Checking documents again', () => {
    const SNIPPET = (name: string, uid: string) => lines(`migration: 20260302-0900-${name}`, `uid: ${uid}`, 'parts:', '  - p:', '      do: update orders set total = ?');

    test('lets the check of another document, which it interrupts, come to its end', async () => {
        const { services, parse } = createMigql();
        const { DocumentBuilder, WorkspaceLock } = services.shared.workspace;
        const one = await parse(SNIPPET('one', '01JG0000000000000000000001'));
        const other = await parse(SNIPPET('other', '01JG0000000000000000000002'));
        await DocumentBuilder.build([one], { validation: true });
        expect(other.state).toBeLessThan(DocumentState.Validated);

        // The server has just begun to check the other document, as after a key of the author. In Langium a new write takes the place of the one that runs.
        const interrupted = WorkspaceLock.write(token => DocumentBuilder.update([], [], token)).catch(() => undefined);
        await Promise.all([interrupted, checkAgain(services, [one.uri.toString()])]);

        expect(one.state).toBe(DocumentState.Validated);
        expect(other.state).toBe(DocumentState.Validated);
        expect(other.diagnostics?.map(each => each.message).join()).toMatch(/todo/);
    });

    test('a defect of the build is not taken for an interruption', async () => {
        const { services, parse } = createMigql();
        const one = await parse(SNIPPET('one', '01JG0000000000000000000001'));
        services.shared.workspace.DocumentBuilder.update = () => Promise.reject(new Error('the build fell over'));

        await expect(checkAgain(services, [one.uri.toString()])).rejects.toThrow('the build fell over');
    });

    test('passes over a document that the server does not know, and survives being interrupted itself', async () => {
        const { services, parse } = createMigql();
        const { DocumentBuilder, WorkspaceLock } = services.shared.workspace;
        const one = await parse(SNIPPET('one', '01JG0000000000000000000001'));

        await checkAgain(services, ['file:///nowhere/20260302-0900-gone.migql.yaml']);
        const again = checkAgain(services, [one.uri.toString()]);
        const later = WorkspaceLock.write(token => DocumentBuilder.update([], [], token));
        await Promise.all([again, later]);

        expect(one.state).toBe(DocumentState.Validated);
    });
});

// M8.1-AC-06
describe('The text that an editor has for a file', () => {
    test('is found whatever way the editor writes the address of the file', async () => {
        const toServer = new PassThrough();
        const fromServer = new PassThrough();
        const server = startServer(toServer, fromServer);
        const editor = createMessageConnection(new StreamMessageReader(fromServer), new StreamMessageWriter(toServer));
        editor.listen();
        await editor.sendRequest('initialize', { processId: process.pid, rootUri: null, capabilities: {} });
        await editor.sendNotification('initialized', {});
        const file = path.resolve('/projects/book-shop/migrations/20260302-0900-a.migql.yaml');
        // One editor writes a colon and a hyphen as they are, another as %3A and %2D; on Windows the letter of the drive is large or small.
        const written = `file://${file.split(path.sep).join('/').replace(/^(?!\/)/, '/').replace('book-shop', 'book%2Dshop')}`;

        await editor.sendNotification('textDocument/didOpen', { textDocument: { uri: written, languageId: 'migql', version: 1, text: 'migration: 20260302-0900-a\n' } });
        await editor.sendRequest('textDocument/hover', { textDocument: { uri: written }, position: { line: 0, character: 0 } });

        expect(typedText(server, file)).toBe('migration: 20260302-0900-a\n');
        expect(typedText(server, path.resolve('/projects/book-shop/migrations/20260302-0900-b.migql.yaml'))).toBeUndefined();
        editor.dispose();
    });
});


// The owner, 24 December 2026: a file that is opened costs nothing; the names start with an edit or after a look.
describe('What an editor does with a file', () => {
    async function editorOf() {
        const toServer = new PassThrough();
        const fromServer = new PassThrough();
        const server = startServer(toServer, fromServer);
        const editor = createMessageConnection(new StreamMessageReader(fromServer), new StreamMessageWriter(toServer));
        editor.listen();
        await editor.sendRequest('initialize', { processId: process.pid, rootUri: null, capabilities: {} });
        await editor.sendNotification('initialized', {});
        return { server, editor };
    }
    const file = path.resolve('/projects/bookshop/migrations/20260302-0900-a.migql.yaml');
    const uri = `file://${file.split(path.sep).join('/').replace(/^(?!\/)/, '/')}`;
    const text = 'migration: 20260302-0900-a\n';

    test('an edit is told apart from the opening of the file, and the closing is told too', async () => {
        const { server, editor } = await editorOf();
        const seen: string[] = [];
        onEdited(server, each => seen.push(`edited ${path.basename(each)}`));
        onClosed(server, each => seen.push(`closed ${path.basename(each)}`));

        await editor.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'migql', version: 1, text } });
        await editor.sendRequest('textDocument/hover', { textDocument: { uri }, position: { line: 0, character: 0 } });
        expect(seen).toEqual([]);

        await editor.sendNotification('textDocument/didChange', { textDocument: { uri, version: 2 }, contentChanges: [{ text: `${text}uid: 1\n` }] });
        await editor.sendNotification('textDocument/didClose', { textDocument: { uri } });
        await editor.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'migql', version: 1, text } });
        await editor.sendRequest('textDocument/hover', { textDocument: { uri }, position: { line: 0, character: 0 } });

        expect(seen).toEqual(['edited 20260302-0900-a.migql.yaml', 'closed 20260302-0900-a.migql.yaml']);
        // A listener that comes late learns which open files the author has edited: the one above was closed since.
        const other = uri.replace('0900-a', '0900-b');
        await editor.sendNotification('textDocument/didOpen', { textDocument: { uri: other, languageId: 'migql', version: 1, text } });
        await editor.sendNotification('textDocument/didChange', { textDocument: { uri: other, version: 2 }, contentChanges: [{ text: `${text}uid: 2\n` }] });
        await editor.sendRequest('textDocument/hover', { textDocument: { uri: other }, position: { line: 0, character: 0 } });
        const late: string[] = [];
        onEdited(server, each => late.push(path.basename(each)));
        expect(late).toEqual(['20260302-0900-b.migql.yaml']);
        editor.dispose();
    });

    test('a question about a file is told, with the file; what the editor only reports is no question', async () => {
        const { server, editor } = await editorOf();
        const asked: string[] = [];
        onAsked(server, each => asked.push(each));

        await editor.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'migql', version: 1, text } });
        await editor.sendNotification('textDocument/didChange', { textDocument: { uri, version: 2 }, contentChanges: [{ text }] });
        await editor.sendRequest('workspace/symbol', { query: 'a' });
        expect(asked).toEqual([]);

        await editor.sendRequest('textDocument/hover', { textDocument: { uri: uri.replace('bookshop', 'book%73hop') }, position: { line: 0, character: 0 } });
        await editor.sendRequest('textDocument/foldingRange', { textDocument: { uri } });

        // The same file, however the letter of its drive is written: on Windows the library writes it small.
        const same = (each: string) => path.relative(file, each) === '';
        expect(asked.map(same)).toEqual([true, true]);
        // A listener that comes late learns at which file the author looks.
        const late: string[] = [];
        onAsked(server, each => late.push(each));
        expect(late.map(same)).toEqual([true]);
        editor.dispose();
    });
});

// The owner, 24 December 2026: an author sees how far the support of a snippet is.
describe('What a language server tells an editor about its work', () => {
    async function editorWith(capabilities: object) {
        const toServer = new PassThrough();
        const fromServer = new PassThrough();
        const server = startServer(toServer, fromServer);
        const editor = createMessageConnection(new StreamMessageReader(fromServer), new StreamMessageWriter(toServer));
        const seen: string[] = [];
        editor.onRequest('workspace/semanticTokens/refresh', () => { seen.push('colours again'); });
        editor.onRequest('window/workDoneProgress/create', () => { seen.push('progress'); });
        editor.onNotification('$/progress', (each: { value: { kind: string, title?: string } }) => { seen.push(`${each.value.kind}${each.value.title === undefined ? '' : `: ${each.value.title}`}`); });
        editor.listen();
        await editor.sendRequest('initialize', { processId: process.pid, rootUri: null, capabilities });
        await editor.sendNotification('initialized', {});
        /** The server has answered a question that was asked behind everything it sent. */
        const settled = () => editor.sendRequest('workspace/symbol', { query: 'x' });
        /** Waits until the editor has seen something. */
        const sees = async (what: string) => {
            while (!seen.includes(what)) {
                await new Promise(resolve => setTimeout(resolve, 5));
            }
        };
        return { server, editor, seen, settled, sees };
    }

    test('an editor that can ask for the colours again is told when they changed; another editor is told nothing', async () => {
        const able = await editorWith({ workspace: { semanticTokens: { refreshSupport: true } } });
        const unable = await editorWith({});

        refreshColours(able.server);
        refreshColours(unable.server);
        await able.settled();
        await unable.settled();

        expect(able.seen).toEqual(['colours again']);
        expect(unable.seen).toEqual([]);
        able.editor.dispose();
        unable.editor.dispose();
    });

    test('work that takes a moment is shown as progress with its title, until it is said to be done; an editor that shows no progress is told nothing', async () => {
        const able = await editorWith({ window: { workDoneProgress: true } });
        const unable = await editorWith({});

        const done = showProgress(able.server, 'MIG-Ace: reading the names of the schema');
        await able.sees('begin: MIG-Ace: reading the names of the schema');
        expect(able.seen).toEqual(['progress', 'begin: MIG-Ace: reading the names of the schema']);
        done();
        // Done twice is done once.
        done();
        showProgress(unable.server, 'MIG-Ace: reading the names of the schema')();
        await able.sees('end');
        await able.settled();
        await unable.settled();

        expect(able.seen).toEqual(['progress', 'begin: MIG-Ace: reading the names of the schema', 'end']);
        expect(unable.seen).toEqual([]);
        able.editor.dispose();
        unable.editor.dispose();
    });

    test('work that is done before the editor has made room for the progress shows nothing that stays', async () => {
        const { server, editor, seen, settled, sees } = await editorWith({ window: { workDoneProgress: true } });

        showProgress(server, 'MIG-Ace: reading the names of the schema')();
        await sees('end');
        await settled();

        expect(seen).toEqual(['progress', 'begin: MIG-Ace: reading the names of the schema', 'end']);
        editor.dispose();
    });
});
