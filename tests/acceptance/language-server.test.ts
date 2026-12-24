import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import { bookshopCopy, cleanEnvironment, MIG, mig } from './support.js';

interface Diagnostic { message: string, severity: number, range: { start: { line: number, character: number } } }
interface Published { uri: string, diagnostics: Diagnostic[] }

const BROKEN = [
    'migration: 20261206-0900-order-total', 'uid: 01JG0000000000000000000009', 'parts:', '  - double-the-total:', '      do: update orders set total = ?', '',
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
            if (published.uri === uri && published.diagnostics.length > 0) {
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

    test('reports what only the plan of the whole project finds, for the text that is typed and not yet in the file: a snippet without a uid', async () => {
        const folder = bookshopCopy();
        const file = path.join(folder, 'migrations', '20261206-0900-order-total.migql.yaml');
        const uri = pathToFileURL(file).href;
        const saved = BROKEN.replace('= ?', '= total * 2');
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
                const last = published.filter(each => each.uri === uri).at(-1);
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
