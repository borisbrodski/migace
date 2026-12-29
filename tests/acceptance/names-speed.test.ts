import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import { cleanEnvironment, grownBookshop, isFile, MIG, mig } from './support.js';
import { holdsTheLimit } from '../../tools/testing/time.js';

const NAME = '20261206-0900-shelves';
const TABLES = 200;
/** One second from the key to checked names, on the computer of a developer (M8.2). A computer of the workflow holds three times that. */
const LIMIT = 1000;

/** A snippet of 200 lines with ten parts: five add a column to a shelf, five fill it with a statement of many lines. */
function snippet(lastColumn = 'note_5'): string {
    const lines = [`migration: ${NAME}`, 'uid: 01JG0000000000000000000009', 'doc: Ten parts on the shelves, for the measurement of the names in an editor', 'parts:'];
    for (let pair = 1; pair <= 5; pair++) {
        const shelf = `shelf_${String(pair * 20).padStart(3, '0')}`;
        lines.push(`  - add-note-${pair}:`, `      doc: Adds a note to ${shelf}`, `      do: alter table ${shelf} add column note_${pair} varchar(100)`);
        lines.push(`  - fill-note-${pair}:`, `      doc: Fills the note of ${shelf}`, '      do: |', `        update ${shelf}`, `        set ${pair === 5 ? lastColumn : `note_${pair}`} = case`);
        for (let line = 1; line <= (pair === 5 ? 28 : 27); line++) {
            lines.push(`              when price_cents < ${line * 100} and author is not null then 'below ${line}'`);
        }
        lines.push("              else 'above'", '            end', '        where title is not null', '          and added_on is not null');
    }
    return [...lines, ''].join('\n');
}

// M8.2-AC-09
describe('The names in an editor on a schema of 200 tables', () => {
    test('the snippet of the measurement has 200 lines and ten parts, and the build takes it', () => {
        const folder = grownBookshop(TABLES);
        fs.writeFileSync(path.join(folder, 'migrations', `${NAME}.migql.yaml`), snippet());

        const text = snippet().trimEnd().split('\n');
        const built = mig(['compile'], folder);

        expect(text).toHaveLength(200);
        expect(text.filter(line => /^ {2}- /.test(line))).toHaveLength(10);
        expect(built.stderr.split('\n').filter(line => line.includes(': error: '))).toEqual([]);
        expect(built.code).toBe(0);
        expect((fs.readFileSync(path.join(folder, 'baselines', '1.0.0', '1.0.0.sql'), 'utf8').match(/^CREATE TABLE /gm) ?? [])).toHaveLength(TABLES);
    });

    test('an edit in a snippet of 200 lines with ten parts gives checked names within one second, in the language server as an editor starts it', async () => {
        const folder = grownBookshop(TABLES);
        const file = path.join(folder, 'migrations', `${NAME}.migql.yaml`);
        const uri = pathToFileURL(file).href;
        fs.writeFileSync(file, snippet());
        const server = spawn(process.execPath, [MIG, 'ls', '--stdio', `--clientProcessId=${process.pid}`], { cwd: folder, env: cleanEnvironment() });
        const ended = new Promise<number | null>(resolve => server.on('exit', code => resolve(code)));
        const editor = createMessageConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(server.stdin));
        const published: Array<{ at: number, messages: string[] }> = [];
        const states: Array<{ state: string }> = [];
        let waiting: (() => void) | undefined;
        editor.onNotification('textDocument/publishDiagnostics', (each: { uri: string, diagnostics: Array<{ message: string }> }) => {
            if (isFile(each.uri, file)) {
                published.push({ at: performance.now(), messages: each.diagnostics.map(diagnostic => diagnostic.message) });
            }
            waiting?.();
        });
        editor.onNotification('migace/names', (each: { state: string }) => (states.push(each), waiting?.()));
        editor.listen();
        const until = async (found: () => boolean): Promise<void> => {
            while (!found()) {
                await new Promise<void>(resolve => { waiting = resolve; setTimeout(resolve, 20); });
            }
        };
        await editor.sendRequest('initialize', { processId: process.pid, rootUri: pathToFileURL(folder).href, workspaceFolders: [{ uri: pathToFileURL(folder).href, name: 'bookshop' }], capabilities: {} });
        await editor.sendNotification('initialized', {});
        let version = 1;
        const opened = performance.now();
        await editor.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'migql', version: 1, text: snippet() } });
        // The names start with the first edit.
        await editor.sendNotification('textDocument/didChange', { textDocument: { uri, version: ++version }, contentChanges: [{ text: snippet() }] });
        await until(() => states.some(each => each.state === 'checked'));
        const built = Math.round(performance.now() - opened);

        // The author mistypes the column in the last part, and corrects it: each time the names are checked anew.
        const took: number[] = [];
        for (let round = 1; round <= 3; round++) {
            for (const [column, wrong] of [[`note_${round}x`, true], ['note_5', false]] as const) {
                const fits = (each: { at: number, messages: string[] }) => each.at > typed && each.messages.some(message => message.includes(`has no column note_${round}x`)) === wrong;
                // An author reads the finding before the next key: the server has done with the edit before, its compile too.
                await new Promise(resolve => setTimeout(resolve, 500));
                const typed = performance.now();
                await editor.sendNotification('textDocument/didChange', { textDocument: { uri, version: ++version }, contentChanges: [{ text: snippet(column) }] });
                await until(() => published.some(fits));
                took.push(Math.round(published.find(fits)!.at - typed));
            }
        }
        const memory = Math.round(Number(/VmRSS:\s+(\d+)/.exec(fs.existsSync(`/proc/${server.pid}/status`) ? fs.readFileSync(`/proc/${server.pid}/status`, 'utf8') : '')?.[1] ?? 0) / 1024);
        await editor.sendRequest('shutdown');
        await editor.sendNotification('exit');

        process.stdout.write(`MEASURED names on ${TABLES} tables: checked ${built} ms after the snippet was opened; an edit gave checked names after ${took.join(', ')} ms`
            + `${memory > 0 ? `; the language server used ${memory} MB` : ''}\n`);
        // The slower of the two edits in the middle counts: a computer of the workflow that stops for a moment is no slow editor.
        holdsTheLimit(`an edit on a schema of ${TABLES} tables, until its names are checked`, [...took].sort((a, b) => a - b)[3], LIMIT);
        expect(states.filter(each => each.state === 'building')).toHaveLength(1);
        expect(await ended).toBe(0);
    }, 120_000);
});
