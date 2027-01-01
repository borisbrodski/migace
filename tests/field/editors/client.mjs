// client.mjs — an editor without a screen: it speaks to "mig ls --stdio" as VS Code does, types, and notes what is shown and when.
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
export class Editor {
    constructor(folders, mig = process.env.MIG ?? path.resolve(import.meta.dirname, '../../../cli/bin/mig.mjs'), cwd) {
        this.folders = [folders].flat().map(each => path.resolve(each)); this.mig = mig; this.cwd = cwd ?? this.folders[0];
        this.next = 1; this.open = new Map(); this.waiting = new Map(); this.found = new Map(); this.events = []; this.said = ''; this.log = [];
    }
    async start(options = {}) {
        this.child = spawn(process.execPath, [...(options.node ?? []), this.mig, 'ls', '--stdio'], { cwd: this.cwd, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...options.env } });
        this.child.stderr.on('data', data => { this.said += data; }); this.child.on('exit', (code, signal) => { this.ended = { code, signal }; for (const [, [, reject]] of this.waiting) { reject(new Error(`the server ended: ${code ?? signal} ${this.said.slice(-500)}`)); } });
        let buffer = Buffer.alloc(0);
        this.child.stdout.on('data', data => {
            buffer = Buffer.concat([buffer, data]);
            for (;;) {
                const end = buffer.indexOf('\r\n\r\n'); if (end < 0) { return; } const length = Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0, end).toString())[1]);
                if (buffer.length < end + 4 + length) { return; } const message = JSON.parse(buffer.subarray(end + 4, end + 4 + length).toString()); buffer = buffer.subarray(end + 4 + length); this.#take(message);
            }
        });
        const folders = this.folders.map(each => ({ uri: pathToFileURL(each).href, name: path.basename(each) }));
        this.can = (await this.ask('initialize', { processId: process.pid, rootUri: folders[0].uri, workspaceFolders: folders, initializationOptions: options.initializationOptions, capabilities: {
            workspace: { workspaceFolders: true, configuration: true, applyEdit: true, workspaceEdit: { documentChanges: true }, didChangeWatchedFiles: { dynamicRegistration: true }, semanticTokens: { refreshSupport: true } }, window: { workDoneProgress: true, showMessage: {} },
            textDocument: { synchronization: { didSave: true }, completion: { completionItem: { snippetSupport: true, documentationFormat: ['markdown'] }, contextSupport: true }, hover: { contentFormat: ['markdown'] }, publishDiagnostics: { versionSupport: true, tagSupport: { valueSet: [1, 2] } },
                codeAction: { codeActionLiteralSupport: { codeActionKind: { valueSet: ['quickfix', 'refactor', 'source'] } }, dataSupport: true, resolveSupport: { properties: ['edit'] } }, semanticTokens: { requests: { full: true }, tokenTypes: ['class', 'property', 'keyword', 'comment'], tokenModifiers: [], formats: ['relative'] }, definition: {} } } })).capabilities;
        this.tell('initialized', {}); return this;
    }
    #send(message) { const text = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...message })); this.child.stdin.write(`Content-Length: ${text.length}\r\n\r\n`); this.child.stdin.write(text); }
    #take(message) {
        if (message.id !== undefined && message.method === undefined) { const [resolve, reject] = this.waiting.get(message.id) ?? []; this.waiting.delete(message.id); if (message.error) { reject?.(new Error(message.error.message)); } else { resolve?.(message.result); } return; }
        this.events.push({ at: performance.now(), method: message.method, params: message.params });
        if (message.method === 'textDocument/publishDiagnostics') { this.found.set(message.params.uri, { at: performance.now(), version: message.params.version, list: message.params.diagnostics }); }
        if (message.id !== undefined) { this.#send({ id: message.id, result: message.method === 'workspace/configuration' ? message.params.items.map(() => null) : message.method === 'workspace/applyEdit' ? { applied: true } : null }); }
    }
    ask(method, params) { const id = this.next++; return new Promise((resolve, reject) => { this.waiting.set(id, [resolve, reject]); this.#send({ id, method, params }); }); }
    tell(method, params) { this.#send({ method, params }); }
    uri(file) { return pathToFileURL(file).href; }
    show(file, text = fs.readFileSync(file, 'utf8')) { const uri = this.uri(file); this.open.set(file, { text, version: 1 }); this.tell('textDocument/didOpen', { textDocument: { uri, languageId: 'migql', version: 1, text } }); return uri; }
    change(file, text) { const held = this.open.get(file); held.text = text; held.version++; held.at = performance.now(); this.tell('textDocument/didChange', { textDocument: { uri: this.uri(file), version: held.version }, contentChanges: [{ text }] }); }
    close(file) { this.open.delete(file); this.tell('textDocument/didClose', { textDocument: { uri: this.uri(file) } }); }
    save(file) { fs.writeFileSync(file, this.open.get(file).text); this.tell('textDocument/didSave', { textDocument: { uri: this.uri(file) } }); this.touched([file]); }
    /** What the editor's watcher reports: type 1 created, 2 changed, 3 deleted. */
    touched(files, type = 2) { this.tell('workspace/didChangeWatchedFiles', { changes: files.map(file => ({ uri: this.uri(file), type })) }); }
    place(text, offset) { const before = text.slice(0, offset).split('\n'); return { line: before.length - 1, character: before.at(-1).length }; }
    async complete(file, offset = this.open.get(file).text.length) { const said = await this.ask('textDocument/completion', { textDocument: { uri: this.uri(file) }, position: this.place(this.open.get(file).text, offset), context: { triggerKind: 1 } }); return Array.isArray(said) ? said : said?.items ?? []; }
    async hover(file, offset) { const said = await this.ask('textDocument/hover', { textDocument: { uri: this.uri(file) }, position: this.place(this.open.get(file).text, offset) }); return said?.contents?.value ?? said?.contents ?? null; }
    async fixes(file, diagnostic) { return await this.ask('textDocument/codeAction', { textDocument: { uri: this.uri(file) }, range: diagnostic.range, context: { diagnostics: [diagnostic] } }) ?? []; }
    /** The findings of the newest text, once nothing has come for a while. */
    async settled(file, quiet = 1500, limit = 60000) { const uri = this.uri(file), begun = performance.now(); for (;;) { const last = Math.max(this.found.get(uri)?.at ?? 0, this.open.get(file)?.at ?? begun, begun); const now = performance.now(); if (now - last > quiet || now - begun > limit) { return this.found.get(uri)?.list ?? []; } await wait(50); } }
    async type(file, added, { pause = 60, each } = {}) { for (const letter of added) { this.change(file, this.open.get(file).text + letter); await wait(pause); if (each) { await each(letter); } } }
    memory() { try { return Math.round(Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${this.child.pid}/status`, 'utf8'))[1]) / 1024); } catch { return 0; } }
    async stop() { if (this.ended) { return; } try { await Promise.race([this.ask('shutdown', null), wait(5000)]); this.tell('exit', null); } catch { /* it is gone */ } for (let i = 0; i < 100 && !this.ended; i++) { await wait(50); } if (!this.ended) { this.child.kill('SIGKILL'); this.ended = 'killed'; } return this.ended; }
}
export const line = finding => `${finding.range.start.line + 1}:${finding.range.start.character + 1}-${finding.range.end.character + 1} ${['', 'error', 'warning', 'info', 'hint'][finding.severity]}: ${finding.message.split('\n')[0].slice(0, 170)}`;
