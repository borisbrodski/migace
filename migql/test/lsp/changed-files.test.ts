import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, test } from 'vitest';
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import { startServer, uriOfFile } from '../../src/lsp/server.js';
import { lines } from '../support.js';

const folders: string[] = [];
afterEach(() => {
    for (const folder of folders.splice(0)) {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});

const SNIPPET = lines('migration: 20260302-0900-order-note', 'uid: 01JG0000000000000000000001', 'parts:', '  - add-note:', '      do: alter table orders add column note varchar(200)');
const FILE = 'migrations/20260302-0900-order-note.migql.yaml';

/** Two projects next to each other with the same snippet, and a language server for the first one, as an editor with both projects open starts it. */
async function serverOfTheFirstOfTwoProjects() {
    const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'migql-two-'));
    folders.push(root);
    for (const project of ['one', 'other']) {
        fs.mkdirSync(path.join(root, project, 'migrations'), { recursive: true });
        fs.writeFileSync(path.join(root, project, 'migace.yaml'), '');
        fs.writeFileSync(path.join(root, project, FILE), SNIPPET);
    }
    const toServer = new PassThrough();
    const fromServer = new PassThrough();
    const server = startServer(toServer, fromServer);
    const editor = createMessageConnection(new StreamMessageReader(fromServer), new StreamMessageWriter(toServer));
    const published = new Map<string, string[]>();
    let waiting: (() => void) | undefined;
    editor.onNotification('textDocument/publishDiagnostics', (each: { uri: string, diagnostics: Array<{ message: string }> }) => {
        published.set(each.uri, each.diagnostics.map(diagnostic => diagnostic.message.split('.')[0]));
        waiting?.();
    });
    // The server asks the editor to tell it about changed files; the editor agrees.
    editor.onRequest('client/registerCapability', () => null);
    editor.listen();
    await editor.sendRequest('initialize', {
        processId: process.pid, rootUri: uriOfFile(path.join(root, 'one')), workspaceFolders: [{ uri: uriOfFile(path.join(root, 'one')), name: 'one' }],
        capabilities: { workspace: { didChangeWatchedFiles: { dynamicRegistration: true } } },
    });
    await editor.sendNotification('initialized', {});
    // The server reads its project first; what the editor reports as changed comes after that.
    await server.shared.workspace.WorkspaceManager.ready;
    const file = (project: string, relative = FILE) => path.join(root, project, ...relative.split('/'));
    return {
        server, file, published,
        /** The editor tells the server that files have changed on the disk. */
        changed: (...files: string[]) => editor.sendNotification('workspace/didChangeWatchedFiles', { changes: files.map(each => ({ uri: uriOfFile(each), type: 2 })) }),
        /** Waits until the server has published for a file what fits. */
        async shown(of: string, fits: (messages: string[]) => boolean): Promise<string[]> {
            for (;;) {
                const messages = published.get(uriOfFile(of));
                if (messages && fits(messages)) {
                    return messages;
                }
                await new Promise<void>(resolve => { waiting = resolve; });
            }
        },
        known: () => server.shared.workspace.LangiumDocuments.all.map(document => path.relative(root, document.uri.fsPath).split(path.sep).join('/')).toArray().sort(),
    };
}

// M8.1-AC-05: one language server for each project
describe('Files that an editor reports as changed', () => {
    test('a snippet of the own project is read again', async () => {
        const { file, changed, shown } = await serverOfTheFirstOfTwoProjects();

        fs.writeFileSync(file('one'), SNIPPET.replace('varchar(200)', '?'));
        await changed(file('one'));

        expect((await shown(file('one'), messages => messages.length > 0)).join()).toMatch(/Expected a type/);
    });

    test('a snippet of another project is none of its business: the server does not take it in, and reports nothing on it', async () => {
        const { file, changed, shown, known, published } = await serverOfTheFirstOfTwoProjects();
        expect(known()).toEqual([`one/${FILE}`]);

        fs.writeFileSync(file('other'), SNIPPET.replace('varchar(200)', '?'));
        // A change of its own project behind it, to know when the server has worked through both.
        fs.writeFileSync(file('one'), SNIPPET.replace('varchar(200)', '?'));
        await changed(file('other'), file('one'));
        await shown(file('one'), messages => messages.length > 0);

        expect(known()).toEqual([`one/${FILE}`]);
        expect(published.get(uriOfFile(file('other')))).toBeUndefined();
        // The two snippets have one slug and one uid, each in its project: that is no mistake.
        expect(published.get(uriOfFile(file('one')))!.join()).not.toMatch(/also used/);
    });

    test('a file that is no snippet does not become a document: a file of schema/, the script of a build, the project file', async () => {
        const { file, changed, shown, known } = await serverOfTheFirstOfTwoProjects();
        for (const [relative, text] of [['schema/10-tables.sql', 'create table orders (id bigint primary key);\n'], ['build/migace/migration-script-pg.sql', '-- a script\n'], ['migace.yaml', 'dialects: [postgresql]\n']]) {
            fs.mkdirSync(path.dirname(file('one', relative)), { recursive: true });
            fs.writeFileSync(file('one', relative), text);
        }

        fs.writeFileSync(file('one'), SNIPPET.replace('varchar(200)', '?'));
        await changed(file('one', 'schema/10-tables.sql'), file('one', 'build/migace/migration-script-pg.sql'), file('one', 'migace.yaml'), file('one'));
        await shown(file('one'), messages => messages.length > 0);

        expect(known()).toEqual([`one/${FILE}`]);
    });

    test('a server that an editor started without a folder takes what it is told', async () => {
        const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'migql-none-'));
        folders.push(root);
        fs.mkdirSync(path.join(root, 'migrations'));
        fs.writeFileSync(path.join(root, FILE), SNIPPET.replace('varchar(200)', '?'));
        const toServer = new PassThrough();
        const fromServer = new PassThrough();
        const server = startServer(toServer, fromServer);
        const editor = createMessageConnection(new StreamMessageReader(fromServer), new StreamMessageWriter(toServer));
        const found = new Promise<string[]>(resolve => editor.onNotification('textDocument/publishDiagnostics', (each: { diagnostics: Array<{ message: string }> }) => resolve(each.diagnostics.map(diagnostic => diagnostic.message))));
        editor.onRequest('client/registerCapability', () => null);
        editor.listen();
        await editor.sendRequest('initialize', { processId: process.pid, rootUri: null, capabilities: { workspace: { didChangeWatchedFiles: { dynamicRegistration: true } } } });
        await editor.sendNotification('initialized', {});
        await server.shared.workspace.WorkspaceManager.ready;

        await editor.sendNotification('workspace/didChangeWatchedFiles', { changes: [{ uri: uriOfFile(path.join(root, FILE)), type: 1 }] });

        expect((await found).join()).toMatch(/Expected a type/);
    });
});
