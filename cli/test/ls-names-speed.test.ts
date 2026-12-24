import * as fs from 'node:fs';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { PGLITE } from '@openbrod/migace-postgresql';
import { startServer, uriOfFile } from '@openbrod/migace-migql/server';
import { afterAll, describe, expect, test } from 'vitest';
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import { ProjectsOfAnEditor, showProjectFindings } from '../src/ls-findings.js';
import { NamesOfAnEditor, showNames } from '../src/ls-names.js';
import { grownBookshop, mig, temporaryFolder } from './support.js';

const NAME = '20261206-0900-shelves';
const TABLES = 200;
/** One second from the key to checked names, on the computers of the workflow. */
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

const names: NamesOfAnEditor[] = [];
afterAll(() => Promise.all(names.map(each => each.close())));

// M8.2-AC-09
describe('The names in an editor on a schema of 200 tables', () => {
    test('the snippet of the measurement has 200 lines and ten parts, and the proof takes it', async () => {
        const folder = grownBookshop(TABLES);
        fs.writeFileSync(path.join(folder, 'migrations', `${NAME}.migql.yaml`), snippet());

        const text = snippet().trimEnd().split('\n');
        const proof = await mig(['compile'], { cwd: folder });

        expect(text).toHaveLength(200);
        expect(text.filter(line => /^ {2}- /.test(line))).toHaveLength(10);
        expect(proof.stderr.split('\n').filter(line => line.includes(': error: '))).toEqual([]);
        expect((fs.readFileSync(path.join(folder, 'baselines', '1.0.0', '1.0.0.sql'), 'utf8').match(/^CREATE TABLE /gm) ?? [])).toHaveLength(TABLES);
    });

    test('an edit in a snippet of 200 lines with ten parts gives checked names within one second', async () => {
        const folder = grownBookshop(TABLES);
        const file = path.join(folder, 'migrations', `${NAME}.migql.yaml`);
        fs.writeFileSync(file, snippet());
        const toServer = new PassThrough();
        const fromServer = new PassThrough();
        const server = startServer(toServer, fromServer);
        const projects = new ProjectsOfAnEditor(PGLITE, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() });
        const ofEditor = new NamesOfAnEditor(PGLITE, projects, { memory: () => 0 });
        names.push(ofEditor);
        // As the program starts them, with its pauses.
        showProjectFindings(server, projects);
        showNames(server, ofEditor);
        const editor = createMessageConnection(new StreamMessageReader(fromServer), new StreamMessageWriter(toServer));
        const published: Array<{ at: number, messages: string[] }> = [];
        const states: Array<{ state: string }> = [];
        let waiting: (() => void) | undefined;
        editor.onNotification('textDocument/publishDiagnostics', (each: { uri: string, diagnostics: Array<{ message: string }> }) => {
            if (each.uri === uriOfFile(file)) {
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
        await editor.sendRequest('initialize', { processId: process.pid, rootUri: uriOfFile(folder), workspaceFolders: [{ uri: uriOfFile(folder), name: 'bookshop' }], capabilities: {} });
        await editor.sendNotification('initialized', {});
        await editor.sendNotification('textDocument/didOpen', { textDocument: { uri: uriOfFile(file), languageId: 'migql', version: 1, text: snippet() } });
        const opened = performance.now();
        await until(() => states.some(each => each.state === 'checked'));
        const built = Math.round(performance.now() - opened);

        // The author mistypes the column in the last part, and corrects it: each time the names are checked anew.
        const took: number[] = [];
        let version = 1;
        for (let round = 1; round <= 3; round++) {
            for (const [column, wrong] of [[`note_${round}x`, true], ['note_5', false]] as const) {
                const typed = performance.now();
                await editor.sendNotification('textDocument/didChange', { textDocument: { uri: uriOfFile(file), version: ++version }, contentChanges: [{ text: snippet(column) }] });
                await until(() => published.some(each => each.at > typed && each.messages.some(message => message.includes(`has no column note_${round}x`)) === wrong));
                took.push(Math.round(published.find(each => each.at > typed && each.messages.some(message => message.includes(`has no column note_${round}x`)) === wrong)!.at - typed));
            }
        }

        process.stdout.write(`MEASURED names on ${TABLES} tables: the state of the snippet was there after ${built} ms; an edit gave checked names after ${took.join(', ')} ms (limit ${LIMIT} ms)\n`);
        expect(Math.max(...took)).toBeLessThan(LIMIT);
        expect(states.filter(each => each.state === 'building')).toHaveLength(1);
    }, 120_000);
});
