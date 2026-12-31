import * as fs from 'node:fs';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, test } from 'vitest';
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import { onSaved, startServer, uriOfFile } from '../../src/lsp/server.js';
import { lines } from '../support.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';

const folders: string[] = [];
afterEach(() => {
    for (const folder of folders.splice(0)) {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});

const SNIPPET = lines('migration: 20260302-0900-order-note', 'uid: 01JG0000000000000000000001', 'parts:', '  - add-note:', '      do: alter table orders add column note varchar(200)');
const FILE = 'migrations/20260302-0900-order-note.migql.yaml';

/** Two projects next to each other with the same snippet, and a language server for the first one, as an editor with both projects open starts it. */
async function serverOfTheFirstOfTwoProjects(folderOfTheServer = 'one') {
    const root = temporaryFolder('migql-two-');
    folders.push(root);
    // A third project lies inside the folder of the first, and the first has a folder of drafts that is no project.
    for (const project of ['one', 'other', 'one/tools/inner']) {
        fs.mkdirSync(path.join(root, project, 'migrations'), { recursive: true });
        fs.writeFileSync(path.join(root, project, 'migace.yaml'), '');
        fs.writeFileSync(path.join(root, project, FILE), SNIPPET);
    }
    fs.mkdirSync(path.join(root, 'one/drafts'), { recursive: true });
    fs.writeFileSync(path.join(root, 'one/drafts/20260303-0900-draft.migql.yaml'), SNIPPET.replace('order-note', 'draft').replace('0000001', '0000002'));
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
        processId: process.pid, rootUri: uriOfFile(path.join(root, folderOfTheServer)), workspaceFolders: [{ uri: uriOfFile(path.join(root, folderOfTheServer)), name: 'one' }],
        capabilities: { workspace: { didChangeWatchedFiles: { dynamicRegistration: true } } },
    });
    await editor.sendNotification('initialized', {});
    // The server reads its project first; what the editor reports as changed comes after that.
    await server.shared.workspace.WorkspaceManager.ready;
    const file = (project: string, relative = FILE) => path.join(root, project, ...relative.split('/'));
    return {
        server, file, published, editor,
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

/** What the server of the project one knows: its snippet, and a draft in a folder of the project that is no project. */
const OF_ONE = { draft: 'one/drafts/20260303-0900-draft.migql.yaml', snippet: `one/${FILE}` };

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
        expect(known()).toEqual([OF_ONE.draft, OF_ONE.snippet]);

        fs.writeFileSync(file('other'), SNIPPET.replace('varchar(200)', '?'));
        // A change of its own project behind it, to know when the server has worked through both.
        fs.writeFileSync(file('one'), SNIPPET.replace('varchar(200)', '?'));
        await changed(file('other'), file('one'));
        await shown(file('one'), messages => messages.length > 0);

        expect(known()).toEqual([OF_ONE.draft, OF_ONE.snippet]);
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

        expect(known()).toEqual([OF_ONE.draft, OF_ONE.snippet]);
    });

    // M8.7-AC-09: a project inside the folder of another project belongs to itself.
    test('a project inside the folder of its own project is another project: its snippets are not read at the start, and a draft in a folder without a project file is', async () => {
        const { known } = await serverOfTheFirstOfTwoProjects();

        expect(known()).toEqual([OF_ONE.draft, OF_ONE.snippet]);
    });

    // M8.7-AC-09
    test('a snippet of the project inside, reported as changed or opened by the editor, is none of its business: nothing is taken in, nothing is reported, a question gets nothing', async () => {
        const { file, changed, shown, known, published, editor, server } = await serverOfTheFirstOfTwoProjects();
        const inner = file('one/tools/inner');
        const broken = SNIPPET.replace('varchar(200)', '?');
        // Who listens for saved files, such as the part that compiles a project, hears of the own files only.
        const saved: string[] = [];
        onSaved(server, each => saved.push(path.basename(path.dirname(path.dirname(each)))));

        fs.writeFileSync(inner, broken);
        fs.writeFileSync(file('one'), broken);
        await changed(inner, file('one'));
        await editor.sendNotification('textDocument/didOpen', { textDocument: { uri: uriOfFile(inner), languageId: 'migql', version: 1, text: broken } });
        const hover = await editor.sendRequest('textDocument/hover', { textDocument: { uri: uriOfFile(inner) }, position: { line: 3, character: 6 } });
        await editor.sendNotification('textDocument/didChange', { textDocument: { uri: uriOfFile(inner), version: 2 }, contentChanges: [{ text: `${broken}\n` }] });
        await shown(file('one'), messages => messages.length > 0);
        // One more round of the server, so that what it would say about the other file has been said.
        fs.writeFileSync(file('one'), SNIPPET);
        await changed(file('one'));
        await shown(file('one'), messages => messages.length === 0);

        expect(hover).toBeNull();
        expect(known()).toEqual([OF_ONE.draft, OF_ONE.snippet]);
        expect(saved).toEqual(['one', 'one']);
        expect(published.get(uriOfFile(inner))).toBeUndefined();
        expect(published.get(uriOfFile(file('one')))!.join()).not.toMatch(/also used/);
    });

    // M8.7-AC-09: an editor that starts one server for a folder above several projects gets all of them, as before.
    test('a server whose folder is no project itself takes every project below it', async () => {
        const { known } = await serverOfTheFirstOfTwoProjects('.');

        expect(known()).toEqual([OF_ONE.draft, OF_ONE.snippet, `one/tools/inner/${FILE}`, `other/${FILE}`]);
    });

    test('a server that an editor started without a folder takes what it is told', async () => {
        const root = temporaryFolder('migql-none-');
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
