import * as fs from 'node:fs';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { PGLITE } from '@openbrod/migace-postgresql';
import { startServer, uriOfFile } from '@openbrod/migace-migql/server';
import { describe, expect, test } from 'vitest';
import { createMessageConnection, type MessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import { startLanguageServer } from '../src/ls-command.js';
import { type FindingsOfAProject, ProjectsOfAnEditor, showProjectFindings } from '../src/ls-findings.js';
import { bookshopCopy, folderWith, temporaryFolder } from './support.js';

interface Diagnostic { message: string, range: { start: { line: number, character: number } } }
interface Published { uri: string, diagnostics: Diagnostic[] }

const SAVED = ['migration: 20261206-0900-order-total', 'uid: 01JG0000000000000000000009', 'parts:', '  - double-the-total:', '      do: update orders set total = total * 2', ''].join('\n');
const WITHOUT_UID = SAVED.replace('uid: 01JG0000000000000000000009\n', '');
const NO_UID = 'the snippet has no uid. Every snippet needs one; the ledger knows a snippet by it.';

/** A language server in this process with an editor at its other end, and the findings that the server has published. */
async function editorWith(projects: ProjectsOfAnEditor, folder: string, pause = 20) {
    const toServer = new PassThrough();
    const fromServer = new PassThrough();
    showProjectFindings(startServer(toServer, fromServer), projects, pause);
    const editor: MessageConnection = createMessageConnection(new StreamMessageReader(fromServer), new StreamMessageWriter(toServer));
    const published: Published[] = [];
    const logged: string[] = [];
    let waiting: (() => void) | undefined;
    editor.onNotification('textDocument/publishDiagnostics', (each: Published) => {
        published.push(each);
        waiting?.();
    });
    editor.onNotification('window/logMessage', (each: { message: string }) => {
        logged.push(each.message);
        waiting?.();
    });
    editor.listen();
    await editor.sendRequest('initialize', { processId: process.pid, rootUri: uriOfFile(folder), workspaceFolders: [{ uri: uriOfFile(folder), name: 'project' }], capabilities: {} });
    await editor.sendNotification('initialized', {});
    let version = 0;
    return {
        editor,
        logged,
        /** The author types: the editor has this text for the file from now on. */
        type: (file: string, text: string) => (++version === 1 || !opened.has(file)
            ? (opened.add(file), editor.sendNotification('textDocument/didOpen', { textDocument: { uri: uriOfFile(file), languageId: 'migql', version, text } }))
            : editor.sendNotification('textDocument/didChange', { textDocument: { uri: uriOfFile(file), version }, contentChanges: [{ text }] })),
        /** The messages that the editor shows for a file, once what the server published last fits. */
        async shown(file: string, fits: (messages: string[]) => boolean): Promise<string[]> {
            for (;;) {
                const last = published.filter(each => each.uri === uriOfFile(file)).at(-1)?.diagnostics.map(each => each.message);
                if (last && fits(last)) {
                    return last;
                }
                await new Promise<void>(resolve => { waiting = resolve; });
            }
        },
        async until(check: () => boolean): Promise<void> {
            while (!check()) {
                await new Promise<void>(resolve => { waiting = resolve; setTimeout(resolve, 20); });
            }
        },
    };
}
const opened = new Set<string>();

const quiet = () => ({ env: {}, home: temporaryFolder(), platform: 'linux' as const, temporary: temporaryFolder() });

// M8.1-AC-06
describe('A language server that shows the findings of mig compile', () => {
    test('shows a finding of the plan for the text that is typed, and takes it away when the author has corrected the text', async () => {
        const folder = bookshopCopy();
        const file = path.join(folder, 'migrations', '20261206-0900-order-total.migql.yaml');
        fs.writeFileSync(file, SAVED);
        const { type, shown } = await editorWith(new ProjectsOfAnEditor(PGLITE, quiet()), folder);

        await type(file, WITHOUT_UID);
        expect(await shown(file, messages => messages.length > 0)).toEqual([NO_UID]);

        await type(file, SAVED);
        expect(await shown(file, messages => messages.length === 0)).toEqual([]);
        expect(fs.readFileSync(file, 'utf8')).toBe(SAVED);
    }, 60_000);

    // M8.1: validation in every file of MIG-Ace
    test('a mistake in the project file shows in that file when the file is saved, takes the findings of the plan away, and goes when the file is corrected', async () => {
        const folder = bookshopCopy();
        const projectFile = path.join(folder, 'migace.yaml');
        const widening = path.join(folder, 'migrations', '20260615-0900-order-total-bigint.migql.yaml');
        const { editor, type, shown } = await editorWith(new ProjectsOfAnEditor(PGLITE, quiet()), folder);
        const saved = (file: string) => editor.sendNotification('workspace/didChangeWatchedFiles', { changes: [{ uri: uriOfFile(file), type: 2 }] });
        await type(widening, fs.readFileSync(widening, 'utf8'));
        expect((await shown(widening, messages => messages.length > 0)).join()).toMatch(/go for a time/);

        fs.writeFileSync(projectFile, 'dialects: [postgresql]\nledger:\n  prefix: Mig\n');
        await saved(projectFile);

        expect(await shown(projectFile, messages => messages.length > 0)).toEqual(['ledger.prefix takes the start of a name: small letters, digits and _, and no digit first.']);
        expect(await shown(widening, messages => messages.length === 0)).toEqual([]);

        fs.writeFileSync(projectFile, 'dialects: [postgresql]\n');
        await saved(projectFile);

        expect(await shown(projectFile, messages => messages.length === 0)).toEqual([]);
        expect((await shown(widening, messages => messages.length > 0)).join()).toMatch(/go for a time/);
    }, 60_000);

    // M8.5-AC-04: the language server is for snippets. In the settings files an editor completes from the schemas of the
    // project with its YAML support; this server offers nothing there, also when an editor opens such a file with it.
    test('offers no completion and no hover in migace.yaml and the other settings files, and still shows a refusal of the project there', async () => {
        const folder = bookshopCopy();
        const { editor, shown } = await editorWith(new ProjectsOfAnEditor(PGLITE, quiet()), folder);
        const at = (file: string) => ({ textDocument: { uri: uriOfFile(file) }, position: { line: 0, character: 0 } });

        for (const name of ['migace.yaml', 'migace.local.yaml', 'releases/1.2.0.yaml']) {
            const file = path.join(folder, name);
            const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : 'llm:\n  endpoint: http://localhost:1\n';
            // An editor that is set up to send every YAML file to this server.
            await editor.sendNotification('textDocument/didOpen', { textDocument: { uri: uriOfFile(file), languageId: 'yaml', version: 1, text } });

            const completion = await editor.sendRequest('textDocument/completion', at(file)) as { items: unknown[] } | unknown[] | null;
            expect(Array.isArray(completion) ? completion : completion?.items ?? [], name).toEqual([]);
            expect(await editor.sendRequest('textDocument/hover', at(file)), name).toBeNull();
        }

        const projectFile = path.join(folder, 'migace.yaml');
        fs.writeFileSync(projectFile, 'dialects: [postgresql]\nledger:\n  prefix: Mig\n');
        await editor.sendNotification('workspace/didChangeWatchedFiles', { changes: [{ uri: uriOfFile(projectFile), type: 2 }] });
        expect(await shown(projectFile, messages => messages.length > 0)).toEqual(['ledger.prefix takes the start of a name: small letters, digits and _, and no digit first.']);
    }, 60_000);

    test('the start that mig ls uses does the same over two streams that it is given', async () => {
        const folder = bookshopCopy();
        const file = path.join(folder, 'migrations', '20261206-0900-order-total.migql.yaml');
        fs.writeFileSync(file, SAVED);
        const toServer = new PassThrough();
        const fromServer = new PassThrough();
        await startLanguageServer({ ...quiet(), cwd: folder, stdout: { write: () => undefined, isTTY: false }, stderr: { write: () => undefined, isTTY: false } }, toServer, fromServer, PGLITE);
        const editor = createMessageConnection(new StreamMessageReader(fromServer), new StreamMessageWriter(toServer));
        const found = new Promise<Published>(resolve => editor.onNotification('textDocument/publishDiagnostics', (each: Published) => {
            if (each.uri === uriOfFile(file) && each.diagnostics.length > 0) {
                resolve(each);
            }
        }));
        editor.listen();
        await editor.sendRequest('initialize', { processId: process.pid, rootUri: uriOfFile(folder), workspaceFolders: [{ uri: uriOfFile(folder), name: 'bookshop' }], capabilities: {} });
        await editor.sendNotification('initialized', {});

        await editor.sendNotification('textDocument/didOpen', { textDocument: { uri: uriOfFile(file), languageId: 'migql', version: 1, text: WITHOUT_UID } });

        expect((await found).diagnostics.map(each => each.message)).toEqual([NO_UID]);
    }, 60_000);

    // M8.1-AC-13: the server answers before the findings of the project are loaded.
    test('a file that was open before the findings of the project were ready gets them without another key', async () => {
        const folder = bookshopCopy();
        const file = path.join(folder, 'migrations', '20261206-0900-order-total.migql.yaml');
        fs.writeFileSync(file, SAVED);
        const toServer = new PassThrough();
        const fromServer = new PassThrough();
        const server = startServer(toServer, fromServer);
        const editor = createMessageConnection(new StreamMessageReader(fromServer), new StreamMessageWriter(toServer));
        const found = new Promise<Published>(resolve => editor.onNotification('textDocument/publishDiagnostics', (each: Published) => {
            if (each.uri === uriOfFile(file) && each.diagnostics.length > 0) {
                resolve(each);
            }
        }));
        editor.listen();
        await editor.sendRequest('initialize', { processId: process.pid, rootUri: uriOfFile(folder), workspaceFolders: [{ uri: uriOfFile(folder), name: 'bookshop' }], capabilities: {} });
        await editor.sendNotification('initialized', {});
        await editor.sendNotification('textDocument/didOpen', { textDocument: { uri: uriOfFile(file), languageId: 'migql', version: 1, text: WITHOUT_UID } });
        // The server has the file, and nobody types any more.
        await editor.sendRequest('textDocument/hover', { textDocument: { uri: uriOfFile(file) }, position: { line: 0, character: 2 } });

        showProjectFindings(server, new ProjectsOfAnEditor(PGLITE, quiet()), 5);

        expect((await found).diagnostics.map(each => each.message)).toEqual([NO_UID]);
    }, 60_000);

    test('compiles one project at a time: what is typed while it compiles is compiled after it, once', async () => {
        const folder = folderWith({ 'migace.yaml': '', 'migrations/20261206-0900-order-total.migql.yaml': SAVED });
        const file = path.join(folder, 'migrations', '20261206-0900-order-total.migql.yaml');
        const calls: string[] = [];
        let release: (() => void) | undefined;
        const slow = new class extends ProjectsOfAnEditor {
            override async findings(project: string, texts: (file: string) => string | undefined): Promise<FindingsOfAProject | undefined> {
                calls.push(texts(file) ?? '');
                await new Promise<void>(resolve => { release = resolve; });
                return { files: [uriOfFile(file)], findings: new Map() };
            }
        }(PGLITE, quiet());
        const { type, until } = await editorWith(slow, folder, 5);

        await type(file, SAVED);
        await until(() => calls.length === 1);
        await type(file, SAVED.replace('* 2', '* 3'));
        await type(file, SAVED.replace('* 2', '* 4'));
        await new Promise(resolve => setTimeout(resolve, 100));
        expect(calls).toHaveLength(1);
        release!();
        await until(() => calls.length === 2);
        release!();
        await new Promise(resolve => setTimeout(resolve, 100));

        expect(calls).toEqual([SAVED, SAVED.replace('* 2', '* 4')]);
    }, 60_000);

    test('a defect while a project is compiled is written to the log of the editor, and the server goes on', async () => {
        const folder = folderWith({ 'migace.yaml': '', 'migrations/20261206-0900-order-total.migql.yaml': SAVED });
        const file = path.join(folder, 'migrations', '20261206-0900-order-total.migql.yaml');
        const broken = new class extends ProjectsOfAnEditor {
            override findings(): Promise<FindingsOfAProject | undefined> {
                return Promise.reject(new Error('the plan fell over'));
            }
        }(PGLITE, quiet());
        const { editor, logged, type, until } = await editorWith(broken, folder, 5);

        await type(file, SAVED);
        await until(() => logged.length > 0);

        expect(logged[0]).toMatch(/^MIG-Ace could not compile the project .*: Error: the plan fell over/);
        expect(await editor.sendRequest('textDocument/hover', { textDocument: { uri: uriOfFile(file) }, position: { line: 2, character: 2 } })).toMatchObject({ contents: expect.anything() });
    }, 60_000);

    test('a snippet that is in no project is checked as a file, and no project is compiled for it', async () => {
        const folder = folderWith({ 'try.migql.yaml': SAVED });
        const file = path.join(folder, 'try.migql.yaml');
        let asked = 0;
        const counting = new class extends ProjectsOfAnEditor {
            override findings(): Promise<FindingsOfAProject | undefined> {
                asked++;
                return Promise.resolve(undefined);
            }
        }(PGLITE, quiet());
        const { type, shown } = await editorWith(counting, folder, 5);

        await type(file, SAVED.replace('total * 2', '?'));

        expect((await shown(file, messages => messages.length > 0)).join('\n')).toMatch(/todo/);
        await new Promise(resolve => setTimeout(resolve, 100));
        expect(asked).toBe(0);
    }, 60_000);
});
