import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import { bookshopCopy, cleanEnvironment, isFile, MIG, mig } from './support.js';
import { happensWithin } from '../../tools/testing/time.js';

interface Diagnostic { message: string, severity: number, range: { start: { line: number, character: number } } }
interface Published { uri: string, diagnostics: Diagnostic[] }

const BROKEN = [
    'migration: 20261206-0900-order-total', 'uid: 01JG0000000000000000000009', 'parts:', '  - double-the-total:', '      do: update orders set total_cents = ?', '',
].join('\n');

// M8.1-AC-06
describe('mig ls', () => {
    test('is a language server on its standard input and output: it says what it can do, reports a broken snippet with the text of mig compile, and ends when the editor says so', async () => {
        const folder = bookshopCopy();
        const file = path.join(folder, 'migrations', '20261206-0900-order-total.migql.yaml');
        const uri = pathToFileURL(file).href;
        // As VS Code starts a language server: with the process that the server watches, so that it ends when the editor is gone.
        const server = spawn(process.execPath, [MIG, 'ls', '--stdio', `--clientProcessId=${process.pid}`], { cwd: folder, env: cleanEnvironment() });
        let complaints = '';
        server.stderr.on('data', (text: Buffer) => { complaints += text.toString(); });
        const ended = new Promise<number | null>(resolve => server.on('exit', code => resolve(code)));
        const connection = createMessageConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(server.stdin));
        const reported = new Promise<Published>(resolve => connection.onNotification('textDocument/publishDiagnostics', (published: Published) => {
            if (isFile(published.uri, file) && published.diagnostics.length > 0) {
                resolve(published);
            }
        }));
        connection.listen();

        const { capabilities } = await connection.sendRequest<{ capabilities: Record<string, unknown> }>('initialize', {
            processId: process.pid, rootUri: pathToFileURL(folder).href, workspaceFolders: [{ uri: pathToFileURL(folder).href, name: 'bookshop' }], capabilities: {},
        });
        await connection.sendNotification('initialized', {});
        await connection.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'migql', version: 1, text: BROKEN } });
        const { diagnostics } = await reported;

        expect(capabilities).toMatchObject({ hoverProvider: true, codeActionProvider: expect.anything(), completionProvider: expect.anything(), definitionProvider: true });
        // What the editor shows is what the command prints for the same file.
        fs.writeFileSync(file, BROKEN);
        const compiled = mig(['compile'], folder);
        expect(compiled.code).toBe(1);
        for (const each of diagnostics.filter(diagnostic => diagnostic.severity === 1)) {
            expect(compiled.stderr).toContain(`migrations/20261206-0900-order-total.migql.yaml:${each.range.start.line + 1}:${each.range.start.character + 1}: error: ${each.message}`);
        }
        expect(diagnostics.filter(diagnostic => diagnostic.severity === 1).length).toBe(compiled.stderr.split('\n').filter(line => line.includes(': error: ')).length);

        await connection.sendRequest('shutdown');
        await connection.sendNotification('exit');
        expect(await ended, complaints).toBe(0);
        expect(complaints).toBe('');
    }, 60_000);

    // M8.2-AC-01, M8.2-AC-03, M8.2-AC-04
    test('knows the tables and columns that a part meets: a wrong name is an error with the name that is close, and the names are completed', async () => {
        const folder = bookshopCopy();
        const file = path.join(folder, 'migrations', '20261206-0900-order-note.migql.yaml');
        const uri = pathToFileURL(file).href;
        const text = (second: string) => ['migration: 20261206-0900-order-note', 'uid: 01JG0000000000000000000009', 'parts:',
            '  - add-note:', '      do: alter table orders add column note varchar(200)', '  - fill-note:', `      do: ${second}`, ''].join('\n');
        fs.writeFileSync(file, text("update orders set note = 'none'"));
        const server = spawn(process.execPath, [MIG, 'ls', '--stdio', `--clientProcessId=${process.pid}`], { cwd: folder, env: cleanEnvironment() });
        const ended = new Promise<number | null>(resolve => server.on('exit', code => resolve(code)));
        const connection = createMessageConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(server.stdin));
        const published: Published[] = [];
        const states: Array<{ uri: string, state: string }> = [];
        let waiting: (() => void) | undefined;
        connection.onNotification('textDocument/publishDiagnostics', (each: Published) => (published.push(each), waiting?.()));
        connection.onNotification('migace/names', (each: { uri: string, state: string }) => (states.push(each), waiting?.()));
        const until = async <T>(found: () => T | undefined): Promise<T> => {
            for (;;) {
                const result = found();
                if (result !== undefined) {
                    return result;
                }
                await new Promise<void>(resolve => { waiting = resolve; });
            }
        };
        connection.listen();
        await connection.sendRequest('initialize', { processId: process.pid, rootUri: pathToFileURL(folder).href, workspaceFolders: [{ uri: pathToFileURL(folder).href, name: 'bookshop' }], capabilities: {} });
        await connection.sendNotification('initialized', {});

        // The author opens the snippet and types: the names start with the first edit.
        await connection.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'migql', version: 1, text: text("update orders set note = 'none'") } });
        await connection.sendNotification('textDocument/didChange', { textDocument: { uri, version: 2 }, contentChanges: [{ text: text('update order set noet = 1') }] });
        const wrongTable = await until(() => published.filter(each => isFile(each.uri, file)).at(-1)?.diagnostics.find(each => each.message.startsWith('The table')));
        await connection.sendNotification('textDocument/didChange', { textDocument: { uri, version: 3 }, contentChanges: [{ text: text('update orders set noet = 1') }] });
        const wrongColumn = await until(() => published.filter(each => isFile(each.uri, file)).at(-1)?.diagnostics.find(each => each.message.includes('no column')));
        await connection.sendNotification('textDocument/didChange', { textDocument: { uri, version: 4 }, contentChanges: [{ text: text('update orders set ') }] });
        await until(() => (published.filter(each => isFile(each.uri, file)).at(-1)?.diagnostics.some(each => each.message.includes('no column')) === false ? true : undefined));
        const offered = await connection.sendRequest<{ items: Array<{ label: string, detail?: string, data?: string }> }>('textDocument/completion', { textDocument: { uri }, position: { line: 6, character: 28 } });

        expect(wrongTable).toMatchObject({ message: 'The table order does not exist when this part runs. Did you mean orders, order_item or order_status?', severity: 1, range: { start: { line: 6, character: 17 } } });
        // The column of the first part is known in the second: it is the one that is close.
        expect(wrongColumn).toMatchObject({ message: 'The table orders has no column noet when this part runs. Did you mean note?', severity: 1, range: { start: { line: 6, character: 28 } } });
        expect(offered.items.filter(item => item.data === 'column').map(item => `${item.label}: ${item.detail}`)).toContain('note: character varying(200)');
        expect(states.filter(each => isFile(each.uri, file)).map(each => each.state).slice(0, 3)).toEqual(['waiting', 'building', 'checked']);
        // The state is kept in a folder that git does not see.
        expect(fs.readdirSync(path.join(folder, '.migace', 'state')).filter(name => name.endsWith('.state'))).toHaveLength(2);
        expect(fs.readFileSync(path.join(folder, '.migace', 'state', '.gitignore'), 'utf8')).toBe('*\n');

        await connection.sendRequest('shutdown');
        await connection.sendNotification('exit');
        expect(await ended).toBe(0);
    }, 120_000);

    // M8.2-AC-01: the state is built in the background.
    test('answers an editor while the state of a snippet is built: a syntax error, the completion of keys and keywords and a hover do not wait for the database, which works in a thread of its own', async () => {
        const folder = bookshopCopy();
        const file = path.join(folder, 'migrations', '20261206-0900-order-note.migql.yaml');
        const uri = pathToFileURL(file).href;
        const text = (second: string[]) => ['migration: 20261206-0900-order-note', 'uid: 01JG0000000000000000000009', 'parts:', '  - fill:', '      do: update orders set status = status', ...second, ''].join('\n');
        // What the author types into a second part, each with the place where the statement breaks off.
        const unfinished = [{ statement: 'update orders set', at: 27 }, { statement: 'update orders set status', at: 34 }, { statement: 'update orders set status =', at: 36 }];
        fs.writeFileSync(file, text([]));
        const server = spawn(process.execPath, [MIG, 'ls', '--stdio', `--clientProcessId=${process.pid}`], { cwd: folder, env: cleanEnvironment() });
        const ended = new Promise<number | null>(resolve => server.on('exit', code => resolve(code)));
        const connection = createMessageConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(server.stdin));
        const published: Published[] = [];
        const states: string[] = [];
        let waiting: (() => void) | undefined;
        connection.onNotification('textDocument/publishDiagnostics', (each: Published) => (published.push(each), waiting?.()));
        connection.onNotification('migace/names', (each: { state: string }) => (states.push(each.state), waiting?.()));
        const until = async <T>(found: () => T | undefined): Promise<T> => {
            for (;;) {
                const result = found();
                if (result !== undefined) {
                    return result;
                }
                await new Promise<void>(resolve => { waiting = resolve; });
            }
        };
        const timed = async <T>(waits: number[], work: () => Promise<T>): Promise<T> => {
            const asked = performance.now();
            const result = await work();
            waits.push(Math.round(performance.now() - asked));
            return result;
        };
        const completion = async (line: number, character: number): Promise<string[]> =>
            (await connection.sendRequest<{ items: Array<{ label: string }> }>('textDocument/completion', { textDocument: { uri }, position: { line, character } })).items.map(item => item.label);
        connection.listen();
        await connection.sendRequest('initialize', { processId: process.pid, rootUri: pathToFileURL(folder).href, workspaceFolders: [{ uri: pathToFileURL(folder).href, name: 'bookshop' }], capabilities: {} });
        await connection.sendNotification('initialized', {});
        // A new copy of the bookshop has no state: the first database of the process is built, from the baseline.
        expect(fs.existsSync(path.join(folder, '.migace', 'state'))).toBe(false);
        await connection.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'migql', version: 1, text: text([]) } });
        // The first key of the author starts the names.
        await connection.sendNotification('textDocument/didChange', { textDocument: { uri, version: 2 }, contentChanges: [{ text: text([]) }] });
        await until(() => (states.includes('building') ? true : undefined));

        // The author types on, and the editor asks its small questions, again and again until the names are checked.
        const errors: number[] = [];
        const completions: number[] = [];
        const hovers: number[] = [];
        const messages = new Set<string>();
        const offered = new Set<string>();
        for (let round = 0; !states.includes('checked'); round++) {
            const { statement, at } = unfinished[round % unfinished.length]!;
            const error = await timed(errors, async () => {
                await connection.sendNotification('textDocument/didChange', { textDocument: { uri, version: round + 3 }, contentChanges: [{ text: text(['  - mark:', `      do: ${statement}`, '      ']) }] });
                return until(() => published.filter(each => isFile(each.uri, file)).at(-1)?.diagnostics.find(each => each.range.start.line === 6 && each.range.start.character === at));
            });
            messages.add(`${error.severity}: ${error.message}`);
            (await timed(completions, async () => [...await completion(7, 6), ...await completion(6, 10)])).forEach(label => offered.add(label));
            await timed(hovers, () => connection.sendRequest('textDocument/hover', { textDocument: { uri }, position: { line: 3, character: 6 } }));
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        await connection.sendRequest('shutdown');
        await connection.sendNotification('exit');

        const slowest = (waits: number[]): number => Math.max(...waits);
        process.stdout.write(`MEASURED answers of the language server while the state of a snippet was built: ${hovers.length} rounds, the slowest syntax error after ${slowest(errors)} ms, completion after ${slowest(completions)} ms, hover after ${slowest(hovers)} ms (limit 1000 ms each)\n`);
        expect(states.slice(0, 3)).toEqual(['waiting', 'building', 'checked']);
        expect(fs.readdirSync(path.join(folder, '.migace', 'state')).filter(name => name.endsWith('.state'))).toHaveLength(2);
        expect([...messages].sort()).toEqual(['1: Expected "=", but the value ends here.', '1: Expected a name, but the value ends here.', '1: Expected a value, but the value ends here.']);
        // The keys of a part and the keywords that start a statement.
        expect([...offered]).toEqual(expect.arrayContaining(['do:', 'when:', 'phase:', 'update', 'alter', 'insert']));
        // In the thread of the server, the first database alone keeps it from answering for more than a second.
        expect(hovers.length).toBeGreaterThan(5);
        happensWithin('a syntax error is shown while the state is built', slowest(errors), 1000);
        happensWithin('completion answers while the state is built', slowest(completions), 1000);
        happensWithin('hover answers while the state is built', slowest(hovers), 1000);
        expect(await ended).toBe(0);
    }, 120_000);

    // The owner, 24 December 2026: "What I don't want is full CPU load on file open. Suppose someone opens 10 or more files
    // looking for some snippet. They should open like regular file."
    test('opening ten snippets in a row builds nothing; the one that the author stays at gets its names after five seconds', async () => {
        const folder = bookshopCopy();
        const files = fs.readdirSync(path.join(folder, 'migrations')).filter(name => name.endsWith('.migql.yaml')).sort().map(name => path.join(folder, 'migrations', name));
        const server = spawn(process.execPath, [MIG, 'ls', '--stdio', `--clientProcessId=${process.pid}`], { cwd: folder, env: cleanEnvironment() });
        const ended = new Promise<number | null>(resolve => server.on('exit', code => resolve(code)));
        const connection = createMessageConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(server.stdin));
        const states: Array<{ uri: string, state: string, at: number }> = [];
        connection.onNotification('migace/names', (each: { uri: string, state: string }) => states.push({ ...each, at: performance.now() }));
        connection.listen();
        await connection.sendRequest('initialize', { processId: process.pid, rootUri: pathToFileURL(folder).href, workspaceFolders: [{ uri: pathToFileURL(folder).href, name: 'bookshop' }], capabilities: {} });
        await connection.sendNotification('initialized', {});
        const told = (file: string) => states.filter(each => isFile(each.uri, file)).map(each => each.state);
        const pause = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

        // The author goes through the snippets, a moment on each: the editor opens the file and asks what an editor asks for a file that it shows.
        expect(files).toHaveLength(10);
        const opened: number[] = [];
        for (const file of files) {
            const uri = pathToFileURL(file).href;
            const began = performance.now();
            await connection.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'migql', version: 1, text: fs.readFileSync(file, 'utf8') } });
            await connection.sendRequest('textDocument/foldingRange', { textDocument: { uri } });
            await connection.sendRequest('textDocument/documentSymbol', { textDocument: { uri } });
            opened.push(Math.round(performance.now() - began));
            await pause(200);
        }
        const stayed = performance.now();
        await pause(2500);
        const afterTheWalk = { states: files.map(told), state: fs.existsSync(path.join(folder, '.migace', 'state')) };
        // The author stays at the last one and reads.
        while (!states.some(each => each.state === 'checked')) {
            await pause(50);
        }
        const building = states.find(each => each.state === 'building')!;
        await connection.sendRequest('shutdown');
        await connection.sendNotification('exit');

        process.stdout.write(`MEASURED ten snippets opened in a row: the slowest open with its first answers ${Math.max(...opened)} ms; the names of the last one started ${Math.round(building.at - stayed)} ms after the author stayed there\n`);
        expect(afterTheWalk).toEqual({ states: files.map(() => ['waiting']), state: false });
        expect(building.at - stayed).toBeGreaterThan(4500);
        expect(files.map(told)).toEqual([...files.slice(0, -1).map(() => ['waiting']), ['waiting', 'building', 'checked']]);
        happensWithin('a snippet that is only opened answers without building a state', Math.max(...opened), 1000);
        expect(await ended).toBe(0);
    }, 120_000);

    // The owner, 24 December 2026: "changing snippet before can introduce error in the snippet after. But LS can't flag
    // these errors for closed or inactive files, right? Java LS should actually be able to do this. Maybe we also can?"
    test('an edit that takes away what a later snippet needs is reported in the file of that snippet, which is not open, and is gone when the edit is mended', async () => {
        const folder = bookshopCopy();
        const text = (name: string, uid: string, statement: string) => [`migration: ${name}`, `uid: ${uid}`, 'parts:', '  - change:', `      do: ${statement}`, ''].join('\n');
        const [file, later] = ['20261206-0900-order-note', '20261207-0900-fill-note'].map(name => path.join(folder, 'migrations', `${name}.migql.yaml`));
        const uri = pathToFileURL(file).href;
        const withNote = text('20261206-0900-order-note', '01JG0000000000000000000009', 'alter table orders add column note varchar(200)');
        fs.writeFileSync(file, withNote);
        fs.writeFileSync(later, text('20261207-0900-fill-note', '01JG000000000000000000000A', "update orders set note = 'none'"));
        const server = spawn(process.execPath, [MIG, 'ls', '--stdio', `--clientProcessId=${process.pid}`], { cwd: folder, env: cleanEnvironment() });
        const ended = new Promise<number | null>(resolve => server.on('exit', code => resolve(code)));
        const connection = createMessageConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(server.stdin));
        const published: Published[] = [];
        let waiting: (() => void) | undefined;
        connection.onNotification('textDocument/publishDiagnostics', (each: Published) => (published.push(each), waiting?.()));
        const shownInLater = async (fits: (messages: string[]) => boolean): Promise<Diagnostic[]> => {
            for (;;) {
                const last = published.filter(each => isFile(each.uri, later)).at(-1)?.diagnostics.filter(each => each.message.includes('when this part runs'));
                if (last && fits(last.map(each => each.message))) {
                    return last;
                }
                await new Promise<void>(resolve => { waiting = resolve; });
            }
        };
        connection.listen();
        await connection.sendRequest('initialize', { processId: process.pid, rootUri: pathToFileURL(folder).href, workspaceFolders: [{ uri: pathToFileURL(folder).href, name: 'bookshop' }], capabilities: {} });
        await connection.sendNotification('initialized', {});
        await connection.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'migql', version: 1, text: withNote } });

        // The author gives the column another name, and stops typing.
        const typed = performance.now();
        await connection.sendNotification('textDocument/didChange', { textDocument: { uri, version: 2 }, contentChanges: [{ text: withNote.replace('column note', 'column remark') }] });
        const [broken] = await shownInLater(messages => messages.length > 0);
        const after = Math.round(performance.now() - typed);
        await connection.sendNotification('textDocument/didChange', { textDocument: { uri, version: 3 }, contentChanges: [{ text: withNote }] });
        const mended = await shownInLater(messages => messages.length === 0);
        await connection.sendRequest('shutdown');
        await connection.sendNotification('exit');

        process.stdout.write(`MEASURED an edit that breaks a later snippet: the error stood in the file of the later snippet ${after} ms after the edit, with the first state of the process built on the way\n`);
        expect(broken).toMatchObject({ message: 'The table orders has no column note when this part runs.', severity: 1, range: { start: { line: 4, character: 28 } } });
        expect(mended).toEqual([]);
        // Nobody opened or changed the later snippet.
        expect(fs.readFileSync(later, 'utf8')).toContain("update orders set note = 'none'");
        expect(await ended).toBe(0);
    }, 120_000);

    test('reports what only the plan of the whole project finds, for the text that is typed and not yet in the file: a snippet without a uid', async () => {
        const folder = bookshopCopy();
        const file = path.join(folder, 'migrations', '20261206-0900-order-total.migql.yaml');
        const uri = pathToFileURL(file).href;
        const saved = BROKEN.replace('= ?', '= total_cents * 2');
        const typed = saved.replace('uid: 01JG0000000000000000000009\n', '');
        fs.writeFileSync(file, saved);
        const server = spawn(process.execPath, [MIG, 'ls', '--stdio', `--clientProcessId=${process.pid}`], { cwd: folder, env: cleanEnvironment() });
        const ended = new Promise<number | null>(resolve => server.on('exit', code => resolve(code)));
        const connection = createMessageConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(server.stdin));
        const published: Published[] = [];
        let waiting: (() => void) | undefined;
        connection.onNotification('textDocument/publishDiagnostics', (each: Published) => {
            published.push(each);
            waiting?.();
        });
        /** The findings that the editor shows for the file, once a publication fits. */
        const shown = async (fits: (diagnostics: Diagnostic[]) => boolean): Promise<Diagnostic[]> => {
            for (;;) {
                const last = published.filter(each => isFile(each.uri, file)).at(-1);
                if (last && fits(last.diagnostics)) {
                    return last.diagnostics;
                }
                await new Promise<void>(resolve => { waiting = resolve; });
            }
        };
        connection.listen();
        await connection.sendRequest('initialize', { processId: process.pid, rootUri: pathToFileURL(folder).href, workspaceFolders: [{ uri: pathToFileURL(folder).href, name: 'bookshop' }], capabilities: {} });
        await connection.sendNotification('initialized', {});

        await connection.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'migql', version: 1, text: typed } });
        const withoutUid = await shown(diagnostics => diagnostics.length > 0);

        expect(withoutUid.map(each => `${each.range.start.line + 1}:${each.range.start.character + 1}: ${each.message}`))
            .toEqual(['1:12: the snippet has no uid. Every snippet needs one; the ledger knows a snippet by it.']);
        expect(fs.readFileSync(file, 'utf8')).toBe(saved);
        // The author types the uid: the finding goes.
        await connection.sendNotification('textDocument/didChange', { textDocument: { uri, version: 2 }, contentChanges: [{ text: saved }] });
        expect(await shown(diagnostics => diagnostics.length === 0)).toEqual([]);

        await connection.sendRequest('shutdown');
        await connection.sendNotification('exit');
        expect(await ended).toBe(0);
    }, 60_000);

    test('without --stdio it says how an editor starts it, and ends with exit code 2', () => {
        const { code, stdout, stderr } = mig(['ls'], bookshopCopy());

        expect({ code, stdout }).toEqual({ code: 2, stdout: '' });
        expect(stderr).toBe('mig ls: the language server talks to an editor over its standard input and output. An editor starts it with: mig ls --stdio\n');
    });

    test('mig ls --help says what it is', () => {
        const { code, stdout } = mig(['ls', '--help'], bookshopCopy());

        expect(code).toBe(0);
        expect(stdout).toContain('Starts the language server of MigQL for an editor.');
        expect(stdout).toMatch(/^ {2}--stdio +\S/m);
    });
});
