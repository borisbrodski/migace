import * as fs from 'node:fs';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { PGLITE } from '@openbrod/migace-postgresql';
import { startServer, uriOfFile } from '@openbrod/migace-migql/server';
import { afterEach, describe, expect, test } from 'vitest';
import { createMessageConnection, type MessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import { ProjectsOfAnEditor, showProjectFindings } from '../src/ls-findings.js';
import { NamesOfAnEditor, showNames } from '../src/ls-names.js';
import { bookshopCopy, temporaryFolder } from './support.js';

interface Published { uri: string, diagnostics: Array<{ message: string, severity: number, source?: string, range: { start: { line: number, character: number } } }> }
interface State { uri: string, state: string, reason?: string }

const NEW = 'migrations/20261206-0900-order-note.migql.yaml';
const snippet = (...statements: string[]) => ['migration: 20261206-0900-order-note', 'uid: 01JG0000000000000000000009', 'parts:',
    ...statements.flatMap((statement, index) => [`  - part-${index + 1}:`, `      do: ${statement}`]), ''].join('\n');

const started: NamesOfAnEditor[] = [];
afterEach(async () => {
    await Promise.all(started.splice(0).map(each => each.close()));
});

/** A language server in this process that shows the findings of mig compile and the names, with an editor at its other end. */
async function editorWith(folder: string, wrapped: (names: NamesOfAnEditor) => NamesOfAnEditor = names => names) {
    const toServer = new PassThrough();
    const fromServer = new PassThrough();
    const server = startServer(toServer, fromServer);
    const projects = new ProjectsOfAnEditor(PGLITE, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() });
    // The process of a test holds more than a language server: the limit for the memory is not for it.
    const real = new NamesOfAnEditor(PGLITE, projects, { memory: () => 0 });
    started.push(real);
    const names = wrapped(real);
    showProjectFindings(server, projects, 20);
    showNames(server, names, 20);
    const editor: MessageConnection = createMessageConnection(new StreamMessageReader(fromServer), new StreamMessageWriter(toServer));
    const published: Published[] = [];
    const states: State[] = [];
    const messages: string[] = [];
    let waiting: (() => void) | undefined;
    const wake = () => waiting?.();
    editor.onNotification('textDocument/publishDiagnostics', (each: Published) => (published.push(each), wake()));
    editor.onNotification('migace/names', (each: State) => (states.push(each), wake()));
    editor.onNotification('window/showMessage', (each: { message: string }) => (messages.push(each.message), wake()));
    const logged: string[] = [];
    editor.onNotification('window/logMessage', (each: { message: string }) => (logged.push(each.message), wake()));
    editor.listen();
    await editor.sendRequest('initialize', { processId: process.pid, rootUri: uriOfFile(folder), workspaceFolders: [{ uri: uriOfFile(folder), name: 'project' }], capabilities: {} });
    await editor.sendNotification('initialized', {});
    const versions = new Map<string, number>();
    const until = async <T>(found: () => T | undefined): Promise<T> => {
        for (;;) {
            const result = found();
            if (result !== undefined) {
                return result;
            }
            await new Promise<void>(resolve => { waiting = resolve; setTimeout(resolve, 50); });
        }
    };
    return {
        editor, states, messages, logged, until, server,
        /** The editor says that a file changed on the disk, as it does for a file that was saved. */
        save: (file: string) => editor.sendNotification('workspace/didChangeWatchedFiles', { changes: [{ uri: uriOfFile(file), type: 2 }] }),
        type(file: string, text: string) {
            const version = (versions.get(file) ?? 0) + 1;
            versions.set(file, version);
            return version === 1
                ? editor.sendNotification('textDocument/didOpen', { textDocument: { uri: uriOfFile(file), languageId: 'migql', version, text } })
                : editor.sendNotification('textDocument/didChange', { textDocument: { uri: uriOfFile(file), version }, contentChanges: [{ text }] });
        },
        /** The messages that the editor shows for a file, once what the server published last fits. */
        shown: (file: string, fits: (messages: string[]) => boolean) => until(() => {
            const last = published.filter(each => each.uri === uriOfFile(file)).at(-1)?.diagnostics.map(each => each.message);
            return last && fits(last) ? last : undefined;
        }),
        last: (file: string) => published.filter(each => each.uri === uriOfFile(file)).at(-1)?.diagnostics ?? [],
        state: (file: string, state: string) => until(() => states.find(each => each.uri === uriOfFile(file) && each.state === state)),
    };
}

/** A copy of the bookshop with a new snippet that is saved with one part. */
function bookshopWithSnippet(): { folder: string, file: string } {
    const folder = bookshopCopy();
    const file = path.join(folder, NEW);
    fs.writeFileSync(file, snippet('alter table orders add column note varchar(200)'));
    return { folder, file };
}

const NO_TABLE = 'The table order_items does not exist when this part runs. Did you mean order_item?';

// M8.2-AC-01, M8.2-AC-03
describe('A language server that knows the names of a schema', () => {
    test('says that names are not checked yet while the state is built, then that they are, and shows a wrong name for the text that is typed', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { type, shown, state, states, last } = await editorWith(folder);

        await type(file, snippet('alter table orders add column note varchar(200)', 'update order_items set quantity = 1'));

        expect(await shown(file, messages => messages.length > 0)).toEqual([NO_TABLE]);
        expect(last(file)[0]).toMatchObject({ severity: 1, source: 'MIG-Ace names', range: { start: { line: 6, character: 17 } } });
        expect(states.filter(each => each.uri === uriOfFile(file)).map(each => each.state)).toEqual(['building', 'checked']);

        await type(file, snippet('alter table orders add column note varchar(200)', 'update order_item set quantity = 1'));
        expect(await shown(file, messages => messages.length === 0)).toEqual([]);
        // The state is there now: nothing is built, and nothing says so.
        await state(file, 'checked');
        expect(states.filter(each => each.state === 'building')).toHaveLength(1);
    });

    test('the checks of the text and the completion of the language do not wait for the names: a syntax error is shown and keys and keywords are completed while the state is not there', async () => {
        const { folder, file } = bookshopWithSnippet();
        let release!: () => void;
        const held = new Promise<void>(resolve => { release = resolve; });
        const { type, shown, state, states, editor } = await editorWith(folder, names => Object.assign(Object.create(names) as NamesOfAnEditor, {
            of: async (...args: Parameters<NamesOfAnEditor['of']>) => (await held, names.of(...args)),
        }));
        const completion = async (line: number, character: number) => (await editor.sendRequest<{ items: Array<{ label: string }> }>('textDocument/completion',
            { textDocument: { uri: uriOfFile(file) }, position: { line, character } })).items.map(item => item.label);
        await type(file, snippet('update orders set status = status'));
        await state(file, 'building');

        // The author types on: a statement that is not finished, and the start of a next key.
        await type(file, `${snippet('update orders set')}      `);

        expect(await shown(file, messages => messages.length > 0)).toEqual(['Expected a name, but the value ends here.']);
        expect(await completion(5, 6)).toEqual(expect.arrayContaining(['when:', 'phase:', 'doc:']));
        expect(await completion(4, 10)).toEqual(expect.arrayContaining(['update', 'alter', 'insert']));
        expect(states.map(each => each.state)).toEqual(['building']);
        release();
        await state(file, 'checked');
    }, 30_000);

    test('shows the findings of mig compile and those about names together', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { type, shown } = await editorWith(folder);

        await type(file, snippet('update order_items set quantity = 1').replace('uid: 01JG0000000000000000000009\n', ''));

        expect((await shown(file, messages => messages.length === 2)).sort()).toEqual([NO_TABLE, 'the snippet has no uid. Every snippet needs one; the ledger knows a snippet by it.']);
    });

    test('completes the tables and the columns that the part meets', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { type, state, editor } = await editorWith(folder);
        await type(file, snippet('alter table orders add column note varchar(200)', 'update orders set '));
        await state(file, 'checked');

        const columns = await editor.sendRequest<{ items: Array<{ label: string, detail?: string, data?: string }> }>('textDocument/completion',
            { textDocument: { uri: uriOfFile(file) }, position: { line: 6, character: 28 } });

        const offered = columns.items.filter(item => item.data === 'column');
        expect(offered.map(item => item.label)).toEqual(expect.arrayContaining(['id', 'total_cents', 'ship_by', 'note']));
        expect(offered.find(item => item.label === 'note')?.detail).toBe('character varying(200)');
    });

    test('says why the names of a file are not checked, and offers no names there', async () => {
        const { folder, file } = bookshopWithSnippet();
        fs.rmSync(path.join(folder, 'baselines'), { recursive: true });
        const { type, state, editor } = await editorWith(folder);

        await type(file, snippet('update orders set '));

        expect(await state(file, 'unchecked')).toEqual({ uri: uriOfFile(file), state: 'unchecked', reason: 'the project has no baseline' });
        const offered = await editor.sendRequest<{ items: Array<{ data?: string }> }>('textDocument/completion', { textDocument: { uri: uriOfFile(file) }, position: { line: 4, character: 28 } });
        expect(offered.items.filter(item => item.data !== undefined)).toEqual([]);
    });

    test('names that are switched off are said so once, with the reason, and the findings about names go', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { type, shown, state, messages, until } = await editorWith(folder);
        await type(file, snippet('update order_items set quantity = 1'));
        await shown(file, each => each.length === 1);

        fs.appendFileSync(path.join(folder, 'migace.yaml'), '\neditor:\n  schema-state: off\n');
        await type(file, snippet('update order_items set quantity = 2'));

        expect(await state(file, 'off')).toMatchObject({ reason: 'the setting editor.schema-state is off' });
        expect(await shown(file, each => each.length === 0)).toEqual([]);
        await type(file, snippet('update order_items set quantity = 3'));
        await until(() => (messages.length > 0 ? true : undefined));
        await new Promise(resolve => setTimeout(resolve, 200));
        expect(messages).toEqual(['MIG-Ace does not check the names of tables and columns: the setting editor.schema-state is off']);
    });

    test('a file that is no snippet gets nothing', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { type, state, states } = await editorWith(folder);

        await type(path.join(folder, 'migace.yaml'), fs.readFileSync(path.join(folder, 'migace.yaml'), 'utf8'));
        await type(file, snippet('update orders set status = status'));
        await state(file, 'checked');

        expect(states.map(each => path.basename(each.uri))).toEqual(['20261206-0900-order-note.migql.yaml', '20261206-0900-order-note.migql.yaml']);
    });

    test('a saved project file counts for every snippet that is open: nobody has to type', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { type, state, save } = await editorWith(folder);
        await type(file, snippet('update orders set status = status'));
        await state(file, 'checked');
        const project = path.join(folder, 'migace.yaml');

        fs.appendFileSync(project, '\neditor:\n  schema-state: off\n');
        await save(project);

        expect(await state(file, 'off')).toMatchObject({ reason: 'the setting editor.schema-state is off' });
    });

    test('a snippet in no project gets nothing, and a defect is logged and does not end the server', async () => {
        const { folder, file } = bookshopWithSnippet();
        let calls = 0;
        const { type, state, states, logged, until } = await editorWith(folder, names => Object.assign(Object.create(names) as NamesOfAnEditor, {
            of: (...args: Parameters<NamesOfAnEditor['of']>) => (++calls === 1 ? Promise.reject(new Error('a defect in the names')) : names.of(...args)),
        }));
        const stray = path.join(temporaryFolder(), '20261206-0900-stray.migql.yaml');
        fs.writeFileSync(stray, snippet('update orders set status = status'));

        await type(stray, snippet('update orders set status = status'));
        await type(file, snippet('update orders set status = status'));
        await until(() => (logged.some(each => each.includes('MIG-Ace could not work out the names of') && each.includes('a defect in the names')) ? true : undefined));
        await type(file, snippet('update orders set status = upper(status)'));
        await state(file, 'checked');

        expect(states.filter(each => each.uri === uriOfFile(stray))).toEqual([]);
        expect(calls).toBe(2);
    });

    test('a snippet that is deleted loses its findings about names: a new file of that name starts without them', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { type, shown, editor, server, until } = await editorWith(folder);
        await type(file, snippet('update order_items set quantity = 1'));
        await shown(file, messages => messages.length === 1);
        const findings = server.migql.validation.NameFindings;
        expect(findings.of(uriOfFile(file))).toHaveLength(1);

        await editor.sendNotification('textDocument/didClose', { textDocument: { uri: uriOfFile(file) } });
        fs.rmSync(file);
        await editor.sendNotification('workspace/didChangeWatchedFiles', { changes: [{ uri: uriOfFile(file), type: 3 }] });

        await until(() => (findings.of(uriOfFile(file)).length === 0 ? true : undefined));
        expect(server.migql.lsp.NamesOfParts.at(uriOfFile(file), 4)).toBeUndefined();
    });

    test('a snippet that is open when the names start waits a moment longer: the first answers of the server come first', async () => {
        const { folder, file } = bookshopWithSnippet();
        const toServer = new PassThrough();
        const fromServer = new PassThrough();
        const server = startServer(toServer, fromServer);
        const editor: MessageConnection = createMessageConnection(new StreamMessageReader(fromServer), new StreamMessageWriter(toServer));
        const states: Array<State & { at: number }> = [];
        editor.onNotification('migace/names', (each: State) => states.push({ ...each, at: performance.now() }));
        editor.listen();
        await editor.sendRequest('initialize', { processId: process.pid, rootUri: uriOfFile(folder), workspaceFolders: [{ uri: uriOfFile(folder), name: 'project' }], capabilities: {} });
        await editor.sendNotification('initialized', {});
        await editor.sendNotification('textDocument/didOpen', { textDocument: { uri: uriOfFile(file), languageId: 'migql', version: 1, text: snippet('update orders set status = status') } });
        // The editor asks something, so that the server has surely taken the file.
        await editor.sendRequest('textDocument/hover', { textDocument: { uri: uriOfFile(file) }, position: { line: 0, character: 0 } });
        const names = new NamesOfAnEditor(PGLITE, new ProjectsOfAnEditor(PGLITE, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() }), { memory: () => 0 });
        started.push(names);

        const began = performance.now();
        showNames(server, names, 20, 600);
        while (!states.some(each => each.state === 'checked')) {
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        const typed = performance.now();
        await editor.sendNotification('textDocument/didChange', { textDocument: { uri: uriOfFile(file), version: 2 }, contentChanges: [{ text: snippet('update orders set status = upper(status)') }] });
        while (states.filter(each => each.state === 'checked').length < 1 || performance.now() - typed < 300) {
            await new Promise(resolve => setTimeout(resolve, 20));
        }

        expect(states[0].state).toBe('building');
        expect(states[0].at - began).toBeGreaterThanOrEqual(590);
        // What is typed later waits the usual moment only: the names were there again well within the 300 ms.
        expect(server.migql.lsp.NamesOfParts.at(uriOfFile(file), 4)).toBeDefined();
        editor.dispose();
    });
});
