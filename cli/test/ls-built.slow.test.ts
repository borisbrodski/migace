import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from 'vitest';
import { createMessageConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import { bookshopCopy } from './support.js';

const MIG = fileURLToPath(new URL('../bin/mig.mjs', import.meta.url));

// M7.27-AC-01: the build of the workspace is two folders deeper than the sources, and found no grammar from there.
test('the language server of the built workspace colours native SQL: the words of a statement, and those of PL/pgSQL in a do block', async () => {
    const bookshop = bookshopCopy();
    const file = path.join(bookshop, 'migrations', '20261206-0910-open-orders.migql.yaml');
    const text = ['migration: 20261206-0910-open-orders', 'uid: 01JG0000000000000000000010', 'parts:', '  - count:', '      native:', '        postgresql: |', '          do $$', '          begin',
        "              perform count(*) from orders where status = 'OPEN';", '          end', '          $$', ''].join('\n');
    fs.writeFileSync(file, text);
    const server = spawn(process.execPath, [MIG, 'ls', '--stdio'], { cwd: bookshop });
    const connection = createMessageConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(server.stdin));
    connection.listen();
    try {
        const { capabilities } = await connection.sendRequest<{ capabilities: { semanticTokensProvider: { legend: { tokenTypes: string[] } } } }>('initialize',
            { processId: process.pid, rootUri: pathToFileURL(bookshop).href, workspaceFolders: [{ uri: pathToFileURL(bookshop).href, name: 'bookshop' }], capabilities: {} });
        await connection.sendNotification('initialized', {});
        await connection.sendNotification('textDocument/didOpen', { textDocument: { uri: pathToFileURL(file).href, languageId: 'migql', version: 1, text } });

        const { data } = await connection.sendRequest<{ data: number[] }>('textDocument/semanticTokens/full', { textDocument: { uri: pathToFileURL(file).href } });

        const kinds = capabilities.semanticTokensProvider.legend.tokenTypes;
        const found: string[] = [];
        let [line, character] = [0, 0];
        for (let index = 0; index < data.length; index += 5) {
            character = data[index] === 0 ? character + data[index + 1] : data[index + 1];
            line += data[index];
            found.push(`${text.split('\n')[line].slice(character, character + data[index + 2])}: ${kinds[data[index + 3]]}`);
        }
        expect(found).toEqual(expect.arrayContaining(['do: keyword', 'begin: keyword', 'perform: keyword', 'from: keyword', 'orders: variable', "'OPEN': string", 'end: keyword']));
        await connection.sendRequest('shutdown');
        await connection.sendNotification('exit');
    } finally {
        // The folder of the test is the working folder of the server: Windows removes it only when the process has ended.
        const ended = new Promise(resolve => server.once('exit', resolve));
        if (server.exitCode === null && server.signalCode === null) {
            server.kill();
            await ended;
        }
    }
}, 120_000);
