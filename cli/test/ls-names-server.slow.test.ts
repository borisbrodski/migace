import * as fs from 'node:fs';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { PGLITE } from '@openbrod/migace-postgresql';
import { startServer, uriOfFile } from '@openbrod/migace-migql/server';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { createMessageConnection, type MessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import { ProjectsOfAnEditor, showProjectFindings } from '../src/ls-findings.js';
import { NamesOfAnEditor, showNames } from '../src/ls-names.js';
import { bookshopCopy, folderWith, mig, temporaryFolder } from './support.js';
import { temporaryFolder as newTemporaryFolder } from '../../tools/testing/temporary-folder.js';

interface Published { uri: string, diagnostics: Array<{ message: string, severity: number, source?: string, tags?: number[], range: { start: { line: number, character: number }, end: { line: number, character: number } } }> }
interface State { uri: string, state: string, reason?: string }

const NEW = 'migrations/20261206-0900-order-note.migql.yaml';
const snippet = (...statements: string[]) => ['migration: 20261206-0900-order-note', 'uid: 01JG0000000000000000000009', 'parts:',
    ...statements.flatMap((statement, index) => [`  - part-${index + 1}:`, `      do: ${statement}`]), ''].join('\n');

const started: NamesOfAnEditor[] = [];
afterEach(async () => {
    await Promise.all(started.splice(0).map(each => each.close()));
});

/** A language server in this process that shows the findings of mig compile and the names, with an editor at its other end. */
async function editorWith(folder: string, wrapped: (names: NamesOfAnEditor) => NamesOfAnEditor = names => names, look = 60_000, pause = 20, pauseBehind = 100) {
    const toServer = new PassThrough();
    const fromServer = new PassThrough();
    const server = startServer(toServer, fromServer);
    const projects = new ProjectsOfAnEditor(PGLITE, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() });
    // The process of a test holds more than a language server: the limit for the memory is not for it.
    const real = new NamesOfAnEditor(PGLITE, projects, { memory: () => 0 });
    started.push(real);
    const names = wrapped(real);
    showProjectFindings(server, projects, 20);
    showNames(server, names, pause, look, pauseBehind);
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
    // An editor that shows progress and asks for the colours again when the server says so.
    const progress: string[] = [];
    let recoloured = 0;
    editor.onRequest('window/workDoneProgress/create', () => null);
    editor.onNotification('$/progress', (each: { value: { kind: string, title?: string } }) => (progress.push(`${each.value.kind}${each.value.title === undefined ? '' : `: ${each.value.title}`}`), wake()));
    editor.onRequest('workspace/semanticTokens/refresh', () => (recoloured++, wake(), null));
    editor.listen();
    await editor.sendRequest('initialize', {
        processId: process.pid, rootUri: uriOfFile(folder), workspaceFolders: [{ uri: uriOfFile(folder), name: 'project' }],
        capabilities: { window: { workDoneProgress: true }, workspace: { semanticTokens: { refreshSupport: true } } },
    });
    await editor.sendNotification('initialized', {});
    const versions = new Map<string, number>();
    /** Waits for something that the server brings about. What does not come within half a minute does not come: the test fails then, and does not hang. */
    const until = async <T>(found: () => T | undefined): Promise<T> => {
        for (const began = performance.now(); performance.now() - began < 30_000;) {
            const result = found();
            if (result !== undefined) {
                return result;
            }
            await new Promise<void>(resolve => { waiting = resolve; setTimeout(resolve, 50); });
        }
        throw new Error(`The editor waited half a minute, and it did not happen: ${String(found)}`);
    };
    /** The editor opens a file, as it does for a file that the author only wants to see. */
    const open = (file: string, text: string) => {
        versions.set(file, 1);
        return editor.sendNotification('textDocument/didOpen', { textDocument: { uri: uriOfFile(file), languageId: 'migql', version: 1, text } });
    };
    /** The editor closes a file. */
    const close = (file: string) => {
        versions.delete(file);
        return editor.sendNotification('textDocument/didClose', { textDocument: { uri: uriOfFile(file) } });
    };
    return {
        editor, states, messages, logged, until, server, progress,
        recoloured: () => recoloured,
        /** The colours that the editor gets for a file: one entry for each name with a colour. */
        colours: async (file: string) => (await editor.sendRequest<{ data: number[] }>('textDocument/semanticTokens/full', { textDocument: { uri: uriOfFile(file) } })).data.length / 5,
        /** What is grey in a file: each as the lines it covers, counted from 1, and its message. */
        grey: (file: string) => (published.filter(each => each.uri === uriOfFile(file)).at(-1)?.diagnostics ?? []).filter(each => each.severity === 4 && each.tags?.includes(1))
            .map(each => `${each.range.start.line + 1}-${each.range.end.line + 1}: ${each.message}`),
        /** The editor says that a file changed on the disk, as it does for a file that was saved. */
        save: (file: string) => editor.sendNotification('workspace/didChangeWatchedFiles', { changes: [{ uri: uriOfFile(file), type: 2 }] }),
        open, close,
        /** The editor asks a question about a file, as it does for a file that it shows. */
        ask: (file: string) => editor.sendRequest('textDocument/foldingRange', { textDocument: { uri: uriOfFile(file) } }),
        /** The author types: the editor opens the file if it is not open, and reports the text as changed. */
        async type(file: string, text: string) {
            if (!versions.has(file)) {
                await open(file, text);
            }
            const version = versions.get(file)! + 1;
            versions.set(file, version);
            await editor.sendNotification('textDocument/didChange', { textDocument: { uri: uriOfFile(file), version }, contentChanges: [{ text }] });
        },
        /** The states of the names that the editor was told for a file, in their order. */
        told: (file: string) => states.filter(each => each.uri === uriOfFile(file)).map(each => each.state),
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
        expect(states.filter(each => each.uri === uriOfFile(file)).map(each => each.state)).toEqual(['waiting', 'building', 'checked']);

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
        expect(states.map(each => each.state)).toEqual(['waiting', 'building']);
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

    // M7.39-AC-13
    test('completes the columns of the table behind using, where the conversion of a new type is written', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { type, state, editor } = await editorWith(folder);
        const conversion = 'alter table orders alter column total_cents type bigint using ';
        await type(file, snippet('alter table orders add column note varchar(200)', conversion));
        await state(file, 'checked');

        const columns = await editor.sendRequest<{ items: Array<{ label: string, data?: string }> }>('textDocument/completion',
            { textDocument: { uri: uriOfFile(file) }, position: { line: 6, character: 10 + conversion.length } });

        expect(columns.items.filter(item => item.data === 'column').map(item => item.label)).toEqual(expect.arrayContaining(['id', 'total_cents', 'ship_by', 'note']));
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

        expect(states.map(each => path.basename(each.uri))).toEqual(Array(3).fill('20261206-0900-order-note.migql.yaml'));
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
        const { type, save, close, state, states, logged, until } = await editorWith(folder, names => Object.assign(Object.create(names) as NamesOfAnEditor, {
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
        // Nobody walks behind a snippet of no project: not when it is saved, and not when it is closed.
        await save(stray);
        await close(stray);
        await new Promise(resolve => setTimeout(resolve, 300));
        expect(logged.filter(each => each.includes('snippets behind it'))).toEqual([]);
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
});

// The owner, 24 December 2026: "What I don't want is full CPU load on file open. Suppose someone opens 10 or more files
// looking for some snippet." The names of a file start with its first edit or after a look of five seconds.
describe('A snippet that is opened costs nothing', () => {
    /** Names that count how often they are worked out. */
    const counted = () => {
        const calls: string[] = [];
        const wrapped = (names: NamesOfAnEditor) => Object.assign(Object.create(names) as NamesOfAnEditor, {
            of: (...args: Parameters<NamesOfAnEditor['of']>) => (calls.push(path.basename(args[1])), names.of(...args)),
        });
        return { calls, wrapped };
    };
    const TEXT = snippet('update orders set status = status');
    /** The text of the second and of the third snippet: a name and a uid of its own. */
    const textOf = (file: string) => TEXT.replace('20261206-0900-order-note', path.basename(file, '.migql.yaml'))
        .replace(/uid: \S+/, `uid: 01JG00000000000000000000${path.basename(file).includes('second') ? '1A' : '1B'}`);
    /** The bookshop with three new snippets. */
    const bookshopWithThree = () => {
        const { folder, file } = bookshopWithSnippet();
        const [second, third] = ['20261207-0900-second', '20261208-0900-third'].map(name => path.join(folder, 'migrations', `${name}.migql.yaml`));
        [second, third].forEach(each => fs.writeFileSync(each, textOf(each)));
        return { folder, files: [file, second, third] };
    };
    const pause = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

    test('it is told that its names wait, and nothing is worked out, however long it is open', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { calls, wrapped } = counted();
        const { open, ask, state, told } = await editorWith(folder, wrapped);

        await open(file, TEXT);
        await ask(file);
        await state(file, 'waiting');
        await pause(300);

        expect(told(file)).toEqual(['waiting']);
        expect(calls).toEqual([]);
        expect(fs.existsSync(path.join(folder, '.migace/state'))).toBe(false);
    });

    test('the first edit starts its names at once', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { open, type, state, told } = await editorWith(folder);
        await open(file, TEXT);
        await state(file, 'waiting');

        await type(file, snippet('update orders set status = upper(status)'));

        await state(file, 'checked');
        expect(told(file)).toEqual(['waiting', 'building', 'checked']);
    });

    test('the file that the author looks at gets its names after the time of a look; the files passed by get none', async () => {
        const { folder, files } = bookshopWithThree();
        const { calls, wrapped } = counted();
        // The look is long against the time that the editor needs to go through the files, also on a slow computer.
        const { open, ask, state, told } = await editorWith(folder, wrapped, 1500);

        for (const file of files) {
            await open(file, fs.readFileSync(file, 'utf8'));
            await ask(file);
        }
        await state(files[2], 'checked');
        await pause(1800);

        expect(files.map(told)).toEqual([['waiting'], ['waiting'], ['waiting', 'building', 'checked']]);
        expect(calls).toEqual(['20261208-0900-third.migql.yaml']);
    });

    test('more questions about the file that is looked at do not start the look again', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { open, ask, states } = await editorWith(folder, names => names, 400);
        await open(file, TEXT);

        const began = performance.now();
        while (!states.some(each => each.state === 'checked') && performance.now() - began < 10_000) {
            await ask(file);
            await pause(100);
        }

        expect(states.map(each => each.state)).toEqual(['waiting', 'building', 'checked']);
    });

    test('a question about another file ends the look, and so does the closing of the file', async () => {
        const { folder, files } = bookshopWithThree();
        const { calls, wrapped } = counted();
        // The look is long against what the steps of the test take, also on a slow computer.
        const { open, ask, close, editor } = await editorWith(folder, wrapped, 1500);
        await open(files[0], TEXT);
        await open(files[1], textOf(files[1]));

        await ask(files[0]);
        // The project file is no snippet, and the author looks at it now.
        await editor.sendRequest('textDocument/foldingRange', { textDocument: { uri: uriOfFile(path.join(folder, 'migace.yaml')) } }).catch(() => undefined);
        await ask(files[1]);
        await close(files[1]);
        await pause(2200);

        expect(calls).toEqual([]);
    });

    test('an edit of the file that is looked at, and a look at a file whose names have started, work nothing out a second time', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { calls, wrapped } = counted();
        // The look is long against what the steps of the test take, also on a slow computer.
        const { open, ask, type, state, editor } = await editorWith(folder, wrapped, 1500);
        await open(file, TEXT);
        await ask(file);

        await type(file, TEXT);
        await state(file, 'checked');
        await pause(2000);
        // The author looks at the project file, and comes back.
        await editor.sendRequest('textDocument/foldingRange', { textDocument: { uri: uriOfFile(path.join(folder, 'migace.yaml')) } }).catch(() => undefined);
        await ask(file);
        await pause(2000);

        expect(calls).toEqual(['20261206-0900-order-note.migql.yaml']);
    });

    test('a snippet that is closed right after an edit is not worked out', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { calls, wrapped } = counted();
        const { type, close } = await editorWith(folder, wrapped, 60_000, 1500);

        await type(file, TEXT);
        await close(file);
        await pause(2200);

        expect(calls).toEqual([]);
    });

    test('closed and opened again, a snippet waits again; a saved project file counts for the snippets whose names have started only', async () => {
        const { folder, files } = bookshopWithThree();
        const { open, type, close, save, state, told, until, states } = await editorWith(folder);
        await type(files[0], TEXT);
        await state(files[0], 'checked');
        await open(files[1], textOf(files[1]));
        await state(files[1], 'waiting');

        await close(files[0]);
        await open(files[0], TEXT);
        await until(() => (told(files[0]).at(-1) === 'waiting' ? true : undefined));
        await type(files[0], TEXT);
        await until(() => (told(files[0]).at(-1) === 'checked' ? true : undefined));
        fs.appendFileSync(path.join(folder, 'migace.yaml'), '\neditor:\n  schema-state: off\n');
        await save(path.join(folder, 'migace.yaml'));
        await until(() => (states.some(each => each.state === 'off') ? true : undefined));
        await pause(200);

        expect(told(files[0])).toEqual(['waiting', 'building', 'checked', 'waiting', 'building', 'checked', 'off']);
        expect(told(files[1])).toEqual(['waiting']);
    });

    test('a snippet that the editor asked about before the names listened is the one that is looked at', async () => {
        const { folder, file } = bookshopWithSnippet();
        const toServer = new PassThrough();
        const fromServer = new PassThrough();
        const server = startServer(toServer, fromServer);
        const editor: MessageConnection = createMessageConnection(new StreamMessageReader(fromServer), new StreamMessageWriter(toServer));
        const states: State[] = [];
        editor.onNotification('migace/names', (each: State) => states.push(each));
        editor.listen();
        await editor.sendRequest('initialize', { processId: process.pid, rootUri: uriOfFile(folder), workspaceFolders: [{ uri: uriOfFile(folder), name: 'project' }], capabilities: {} });
        await editor.sendNotification('initialized', {});
        await editor.sendNotification('textDocument/didOpen', { textDocument: { uri: uriOfFile(file), languageId: 'migql', version: 1, text: TEXT } });
        await editor.sendRequest('textDocument/foldingRange', { textDocument: { uri: uriOfFile(file) } });
        const names = new NamesOfAnEditor(PGLITE, new ProjectsOfAnEditor(PGLITE, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() }), { memory: () => 0 });
        started.push(names);

        showNames(server, names, 20, 200);
        while (!states.some(each => each.state === 'checked')) {
            await pause(20);
        }

        expect(states.map(each => each.state)).toEqual(['waiting', 'building', 'checked']);
        editor.dispose();
    });
});

// The owner, 24 December 2026: "notify the user of the state of the full support/basic support using for example
// dynamic syntax highlighting of specific keywords or grey out text". Chosen: colours for checked names, grey for a
// part that stays unchecked, and the progress of the protocol while the state is built.
describe('How far the support of a snippet is, shown in its text', () => {
    test('while the state is built the editor shows progress; with the names it is asked to colour again, and the names that are checked have colours', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { open, type, state, progress, recoloured, colours, until } = await editorWith(folder);
        await open(file, snippet('update orders set status = status'));
        await state(file, 'waiting');
        expect(await colours(file)).toBe(0);
        expect(progress).toEqual([]);

        await type(file, snippet('update orders set status = status'));
        await state(file, 'checked');
        await until(() => (recoloured() > 0 && progress.includes('end') ? true : undefined));

        expect(progress).toEqual(['begin: MIG-Ace: reading the names of the schema', 'end']);
        // The table once, the column twice.
        expect(await colours(file)).toBe(3);
        // The state is there now: another edit shows no progress, and the colours follow the text.
        const before = recoloured();
        await type(file, snippet('update orders set status = status where id = 1'));
        await until(() => (recoloured() > before ? true : undefined));
        expect(await colours(file)).toBe(4);
        expect(progress).toHaveLength(2);
        // A column that the part creates has its colour from the names behind the part.
        const again = recoloured();
        await type(file, snippet('alter table orders add column note varchar(200)'));
        await until(() => (recoloured() > again ? true : undefined));
        expect(await colours(file)).toBe(2);
    });

    test('a part that stands behind a broken part is grey, and plain again when the part before it is mended', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { type, shown, grey, colours, until } = await editorWith(folder);

        await type(file, snippet('update order_items set quantity = 1', 'update orders set status = status', 'update orders set status = status'));
        await shown(file, messages => messages.includes(NO_TABLE));
        await until(() => (grey(file).length > 0 ? true : undefined));

        expect(grey(file)).toEqual(['6-7: The names of this part are not checked.', '8-9: The names of this part are not checked.']);
        // Nothing in the grey parts has a colour: in the broken part the table is wrong and the column unknown.
        expect(await colours(file)).toBe(0);
        await type(file, snippet('update order_item set quantity = 1', 'update orders set status = status', 'update orders set status = status'));
        await shown(file, messages => messages.length === 0);
        expect(grey(file)).toEqual([]);
        expect(await colours(file)).toBe(8);
    });

    test('a snippet whose names are not checked at all is grey as a whole, with the reason; names that are switched off leave the text as it is', async () => {
        const { folder, file } = bookshopWithSnippet();
        fs.rmSync(path.join(folder, 'baselines'), { recursive: true });
        const { type, state, grey, until, shown } = await editorWith(folder);
        const text = snippet('update orders set status = status');

        await type(file, text);
        await state(file, 'unchecked');
        await until(() => (grey(file).length > 0 ? true : undefined));
        expect(grey(file)).toEqual([`1-${text.split('\n').length}: The names of this snippet are not checked: the project has no baseline.`]);

        fs.appendFileSync(path.join(folder, 'migace.yaml'), '\neditor:\n  schema-state: off\n');
        await type(file, `${text}\n`);
        await state(file, 'off');
        await shown(file, messages => messages.every(each => !each.startsWith('The names of')));
        expect(grey(file)).toEqual([]);
    });
});

// The owner, 24 December 2026: "changing snippet before can introduce error in the snippet after. But LS can't flag
// these errors for closed or inactive files, right? Java LS should actually be able to do this. Maybe we also can?"
describe('An edit that breaks a later snippet', () => {
    const NO_NOTE = 'The table orders has no column note when this part runs.';
    const ADD_NOTE = snippet('alter table orders add column note varchar(200)');
    const ADD_REMARK = snippet('alter table orders add column remark varchar(200)');
    const laterText = (statement: string) => snippet(statement).replace('20261206-0900-order-note', '20261207-0900-later').replace(/uid: \S+/, 'uid: 01JG000000000000000000000A');

    /** The bookshop with a new snippet that adds the column note, and one behind it that fills the column. */
    function bookshopWithTwo(): { folder: string, file: string, later: string } {
        const { folder, file } = bookshopWithSnippet();
        const later = path.join(folder, 'migrations/20261207-0900-later.migql.yaml');
        fs.writeFileSync(later, laterText("update orders set note = 'none'"));
        return { folder, file, later };
    }

    test('is shown in the file of the later snippet, which nobody has open, when the author pauses; and is gone when the edit is mended', async () => {
        const { folder, file, later } = bookshopWithTwo();
        const { type, shown, last } = await editorWith(folder);

        await type(file, ADD_REMARK);

        expect(await shown(later, messages => messages.length > 0)).toEqual([NO_NOTE]);
        expect(last(later)[0]).toMatchObject({ severity: 1, source: 'MIG-Ace names', range: { start: { line: 4, character: 28 } } });
        await type(file, ADD_NOTE);
        expect(await shown(later, messages => messages.length === 0)).toEqual([]);
    });

    test('waits while the author types on: a key takes the walk that waits away, and the snippets behind are walked once, for the last text', async () => {
        const { folder, file, later } = bookshopWithTwo();
        let walks = 0;
        let worked = 0;
        const slow = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));
        // The names take a moment, as they do on a large schema: the walk that waited would be due while they are worked out.
        const { type, shown, until } = await editorWith(folder, names => Object.assign(Object.create(names) as NamesOfAnEditor, {
            of: async (...args: Parameters<NamesOfAnEditor['of']>) => {
                await slow(2000);
                const found = await names.of(...args);
                worked++;
                return found;
            },
            behind: (...args: Parameters<NamesOfAnEditor['behind']>) => (walks++, names.behind(...args)),
        }), 60_000, 20, 3000);
        await type(file, ADD_NOTE);
        await until(() => (worked === 1 ? true : undefined));

        // The walk is due three seconds after the names. The author types on in the middle of that, and the names of
        // the new text are still being worked out when it would have been due. The times are long, for a slow computer.
        await slow(1500);
        await type(file, ADD_REMARK);

        expect(await shown(later, messages => messages.length > 0)).toEqual([NO_NOTE]);
        await slow(3500);
        expect(walks).toBe(1);
    });

    test('a new snippet that is written to the disk and opened is not worked on: it waits, though the state before it is in memory', async () => {
        const { folder, file } = bookshopWithSnippet();
        const { type, close, open, ask, save, state, told, last, editor } = await editorWith(folder);
        await type(file, ADD_NOTE);
        await state(file, 'checked');
        await close(file);
        fs.rmSync(file);
        await editor.sendNotification('workspace/didChangeWatchedFiles', { changes: [{ uri: uriOfFile(file), type: 3 }] });
        const next = path.join(folder, 'migrations/20261207-0900-later.migql.yaml');
        fs.writeFileSync(next, laterText('update orders set noet = 1'));
        await save(next);

        await open(next, laterText('update orders set noet = 1'));
        await ask(next);
        await new Promise(resolve => setTimeout(resolve, 600));

        expect(told(next)).toEqual(['waiting']);
        expect(last(next).map(each => each.message).filter(each => each.includes('when this part runs'))).toEqual([]);
    });

    test('behind the newest snippet nothing stands, and nobody walks', async () => {
        const { folder, later } = bookshopWithTwo();
        let walks = 0;
        const { type, state } = await editorWith(folder, names => Object.assign(Object.create(names) as NamesOfAnEditor, {
            behind: (...args: Parameters<NamesOfAnEditor['behind']>) => (walks++, names.behind(...args)),
        }));

        await type(later, laterText("update orders set note = 'none'"));
        await state(later, 'checked');
        await new Promise(resolve => setTimeout(resolve, 400));

        expect(walks).toBe(0);
    });

    test('the later snippet, when it is edited itself, shows what its own names give: what the earlier edit left there goes', async () => {
        const { folder, file, later } = bookshopWithTwo();
        const { type, shown } = await editorWith(folder);
        await type(file, ADD_REMARK);
        await shown(later, messages => messages.length > 0);

        await type(later, laterText("update orders set remark = 'none'"));
        expect(await shown(later, messages => messages.length === 0)).toEqual([]);

        // And its own names say the same as the walk did, once.
        await type(later, laterText("update orders set note = 'none'"));
        expect(await shown(later, messages => messages.length > 0)).toEqual([NO_NOTE]);
    });

    test('closing the edited snippet without saving it takes the finding away from the later one: the file on the disk counts again', async () => {
        const { folder, file, later } = bookshopWithTwo();
        const { type, close, shown } = await editorWith(folder);
        await type(file, ADD_REMARK);
        await shown(later, messages => messages.length > 0);

        await close(file);

        expect(await shown(later, messages => messages.length === 0)).toEqual([]);
    });

    test('a snippet that was saved with the edit and closed keeps the later one marked, until the file on the disk is mended', async () => {
        const { folder, file, later } = bookshopWithTwo();
        const { type, close, save, shown, last } = await editorWith(folder);
        await type(file, ADD_REMARK);
        await shown(later, messages => messages.length > 0);

        fs.writeFileSync(file, ADD_REMARK);
        await save(file);
        await close(file);
        await new Promise(resolve => setTimeout(resolve, 600));
        expect(last(later).map(each => each.message)).toEqual([NO_NOTE]);
        // Somebody mends the file on the disk, with another tool: no editor has it open.
        fs.writeFileSync(file, ADD_NOTE);
        await save(file);

        expect(await shown(later, messages => messages.length === 0)).toEqual([]);
    });

    test('a snippet that is reported twice in a row as changed on the disk is walked once', async () => {
        const { folder, file } = bookshopWithTwo();
        let walks = 0;
        const { type, close, save, state, until } = await editorWith(folder, names => Object.assign(Object.create(names) as NamesOfAnEditor, {
            behind: (...args: Parameters<NamesOfAnEditor['behind']>) => (walks++, names.behind(...args)),
        }), 60_000, 20, 300);
        await type(file, ADD_NOTE);
        await state(file, 'checked');
        await close(file);
        // The walk behind the names and the one for the closing are one: the second took the place of the first, which waited.
        await until(() => (walks === 1 ? true : undefined));

        await save(file);
        await save(file);
        await new Promise(resolve => setTimeout(resolve, 1200));

        expect(walks).toBe(2);
    });

    test('a defect of the walk is logged and does not end the server', async () => {
        const { folder, file } = bookshopWithTwo();
        const { type, state, logged, until } = await editorWith(folder, names => Object.assign(Object.create(names) as NamesOfAnEditor, {
            behind: () => Promise.reject(new Error('a defect in the walk')),
        }));

        await type(file, ADD_REMARK);
        await until(() => (logged.some(each => each.includes('MIG-Ace could not work out what the edit of') && each.includes('a defect in the walk')) ? true : undefined));
        await type(file, ADD_NOTE);

        expect(await state(file, 'checked')).toBeDefined();
    });
});

// M7.16-AC-06: with rolling upgrades, a start part that gives a column a narrower type gets a warning, from the types
// that the names of the snippet bring.
describe('A check of the text that needs the types of the columns', () => {
    let template: string;
    const NARROW = 'migrations/20260601-0900-narrow.migql.yaml';
    const text = (type: string) => ['migration: 20260601-0900-narrow', 'uid: 01JG0000000000000000000002', 'parts:', '  - narrow:', `      do: alter table orders alter column note type ${type}`, ''].join('\n');

    /** A project with rolling upgrades at its release 1.0.0, whose table orders has a note of 200 characters. */
    beforeAll(async () => {
        // The folders of the tests are cleared after each test: the project that all of them copy has a folder of its own.
        template = newTemporaryFolder('migace-names-types-');
        const built = folderWith({
            'migace.yaml': 'ha:\n  enabled: true\n',
            'schema/10-tables.sql': 'create table orders (\n  id bigint primary key,\n  note varchar(200)\n);\n',
            'migrations/20260302-0900-order-note.migql.yaml': ['migration: 20260302-0900-order-note', 'uid: 01JG0000000000000000000001', 'parts:', '  - add-note:',
                '      do: alter table orders add column note varchar(200)', ''].join('\n'),
        });
        for (const command of [['baseline', '1.0.0', '--no-llm'], ['release', '1.0.0', '--ha-relevant'], ['ha-baseline', '1.0.0']]) {
            expect((await mig(command, { cwd: built })).stderr).toBe('');
        }
        fs.cpSync(built, template, { recursive: true });
    }, 120_000);
    afterAll(() => fs.rmSync(template, { recursive: true, force: true }));

    test('is made again when the names of the file are there, and again when they are others: the warning comes without another key', async () => {
        const folder = temporaryFolder();
        fs.cpSync(template, folder, { recursive: true });
        const file = path.join(folder, NARROW);
        fs.writeFileSync(file, text('varchar(100)'));
        const { type, shown } = await editorWith(folder);

        await type(file, text('varchar(100)'));

        const [warning] = await shown(file, messages => messages.some(each => each.includes('narrower type')));
        expect(warning).toContain('gives the column orders.note a narrower type, varchar(100) where it has character varying(200)');
        // A wider type has no warning, and the names stay as they were: the text alone decides.
        await type(file, text('varchar(400)'));
        expect(await shown(file, messages => messages.length === 0)).toEqual([]);
    }, 60_000);

    test('is made again when the types change and the text does not: nothing else has to change for it', async () => {
        const folder = temporaryFolder();
        fs.cpSync(template, folder, { recursive: true });
        const file = path.join(folder, NARROW);
        fs.writeFileSync(file, text('varchar(100)'));
        // The names as they are, but with the type of the note that the test says: as if an earlier snippet had changed it.
        let note = 'character varying(200)';
        const typed = (found: Awaited<ReturnType<NamesOfAnEditor['of']>>) => ({
            ...found, before: found.before.map(names => names && new Map([...names].map(([table, columns]) => [table, new Map([...columns].map(([column, type]) => [column, column === 'note' ? note : type]))]))),
        });
        const { type, save, shown } = await editorWith(folder, names => Object.assign(Object.create(names) as NamesOfAnEditor, {
            of: async (...[project, edited, texts, show]: Parameters<NamesOfAnEditor['of']>) => typed(await names.of(project, edited, texts, found => show!(typed(found)))),
        }));
        await type(file, text('varchar(100)'));
        await shown(file, messages => messages.some(each => each.includes('narrower type')));

        note = 'character varying(50)';
        await save(path.join(folder, 'schema/10-tables.sql'));

        expect(await shown(file, messages => messages.length === 0)).toEqual([]);
    }, 60_000);
});

