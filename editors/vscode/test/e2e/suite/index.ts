import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Api } from '../../../src/extension.js';

const EXTENSION = 'openbrod.migace';
/** The folder that VS Code has open: a copy of the bookshop, or a project that has nothing of MIG-Ace. */
const workspace = process.env.MIGACE_E2E_WORKSPACE!;
/** A second copy of the bookshop, outside the workspace, which has the npm package of MIG-Ace installed. */
const installed = process.env.MIGACE_E2E_INSTALLED!;

const sleep = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

/** Waits until a check gives something, and gives it back. */
async function eventually<T>(what: string, check: () => T | undefined | false | Promise<T | undefined | false>, seconds = 30): Promise<T> {
    const end = Date.now() + seconds * 1000;
    for (;;) {
        const result = await check();
        if (result !== undefined && result !== false) {
            return result;
        }
        if (Date.now() > end) {
            throw new Error(`Waited ${seconds} seconds for: ${what}`);
        }
        await sleep(50);
    }
}

const file = (relative: string, folder = workspace) => path.join(folder, ...relative.split('/'));
const open = async (absolute: string) => vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(absolute)));
const extension = () => vscode.extensions.getExtension<Api>(EXTENSION)!;
const api = () => extension().exports;
const findings = (uri: vscode.Uri) => eventually('the findings of the file', () => {
    const found = vscode.languages.getDiagnostics(uri);
    return found.length > 0 ? found : undefined;
});

const BROKEN = 'migrations/20261206-0900-order-total.migql.yaml';
const BROKEN_TEXT = ['migration: 20261206-0900-order-total', 'uid: 01JG0000000000000000000009', 'parts:', '  - double-the-total:', '      do: update orders set total = ?', ''].join('\n');
const RELEASE = 'releases/1.2.0.yaml';

type Test = [string, () => Promise<void>];

/** The tests in a workspace that is a project of MIG-Ace: a copy of the bookshop. */
const IN_THE_BOOKSHOP: Test[] = [
    // M8.1-AC-05
    ['in a project of MIG-Ace the extension is there, and no language server runs before a file of MIG-Ace is opened', async () => {
        await eventually('the extension is active', () => extension().isActive);
        const sql = await open(file('schema/101-generated.sql'));

        assert.notEqual(sql.document.languageId, 'migql');
        assert.equal(api().serverFor(file('schema/101-generated.sql')), undefined);
        assert.equal(api().serverFor(file(BROKEN)), undefined);
    }],

    // M8.1-AC-09
    ['the palette has the commands compile, test and make, and compile runs the mig of the project in a terminal of the editor', async () => {
        const commands = await vscode.commands.getCommands(true);
        assert.deepEqual(['migace.compile', 'migace.make', 'migace.test'].filter(command => !commands.includes(command)), []);
        const ended = new Promise<number | undefined>(resolve => vscode.tasks.onDidEndTaskProcess(event => {
            if (event.execution.task.name === 'mig compile') {
                resolve(event.exitCode);
            }
        }));

        await vscode.commands.executeCommand('migace.compile');

        assert.equal(await ended, 0);
        assert.ok(fs.existsSync(file('build/migace/migration-script-pg.sql')), 'mig compile wrote the script of the project');
    }],

    // M8.1-AC-06, M8.1-AC-11
    ['a broken snippet shows the finding of mig compile, from the language server that the extension brings', async () => {
        fs.writeFileSync(file(BROKEN), BROKEN_TEXT);
        const editor = await open(file(BROKEN));
        await api().started(file(BROKEN));

        const found = await findings(editor.document.uri);

        assert.equal(editor.document.languageId, 'migql');
        assert.match(found.map(each => each.message).join('\n'), /todo/);
        assert.equal(api().serverFor(file(BROKEN))?.source, 'bundled');
        fs.rmSync(file(BROKEN));
    }],

    // M8.1, choice 2
    ['a project that has the npm package installed gets the language server of that package', async () => {
        fs.writeFileSync(file(BROKEN, installed), BROKEN_TEXT);
        const editor = await open(file(BROKEN, installed));
        await api().started(file(BROKEN, installed));

        const found = await findings(editor.document.uri);

        const server = api().serverFor(file(BROKEN, installed))!;
        // Windows writes the letter of a drive now large and now small.
        const same = (one: string) => (process.platform === 'win32' ? one.toLowerCase() : one);
        assert.match(found.map(each => each.message).join('\n'), /todo/);
        assert.equal(server.source, 'project');
        assert.equal(server.version, (JSON.parse(fs.readFileSync(file('node_modules/migace/package.json', installed), 'utf8')) as { version: string }).version);
        assert.equal(same(server.module), same(file('node_modules/migace/bin/mig.mjs', installed)));
    }],

    // M8.1-AC-10
    ['a release file is opened read-only, with a line that says why', async () => {
        const editor = await open(file(RELEASE));
        const before = editor.document.getText();

        const lenses = await eventually('the line at the top of the release file', async () => {
            const found = await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', editor.document.uri, 1);
            return found.length > 0 ? found : undefined;
        });
        // An edit of an extension and a key of the author: neither changes the file.
        await sleep(300);
        await editor.edit(edit => edit.insert(new vscode.Position(0, 0), 'x'));
        await vscode.commands.executeCommand('default:type', { text: 'y' });

        assert.equal(lenses[0].command?.title, 'A release file is written by "mig release" and is never edited: MIG-Ace opens it read-only.');
        assert.equal(lenses[0].range.start.line, 0);
        assert.equal(editor.document.getText(), before);
        assert.equal(editor.document.isDirty, false);
    }],
];

/** The tests in a workspace of another project: nothing of MIG-Ace is in it. */
const IN_ANOTHER_PROJECT: Test[] = [
    // M8.1-AC-05
    ['opening a YAML file of another project starts nothing', async () => {
        const editor = await open(file('deploy/values.yaml'));
        await sleep(2000);

        assert.equal(editor.document.languageId, 'yaml');
        assert.equal(extension().isActive, false);
    }],
];

const SUITES: Record<string, Test[]> = { bookshop: IN_THE_BOOKSHOP, other: IN_ANOTHER_PROJECT };

/** VS Code calls this in its extension host. A failure ends the run of the tests with an error. */
export async function run(): Promise<void> {
    const tests = SUITES[process.env.MIGACE_E2E_SUITE!];
    const failures: string[] = [];
    for (const [name, test] of tests) {
        try {
            await test();
            console.log(`  ✓ ${name}`);
        } catch (error) {
            failures.push(name);
            console.log(`  × ${name}\n${error instanceof Error ? error.stack : String(error)}`);
        }
    }
    console.log(`Tests in VS Code, ${process.env.MIGACE_E2E_SUITE}: ${tests.length - failures.length} passed, ${failures.length} failed.`);
    if (failures.length > 0) {
        throw new Error(`${failures.length} of ${tests.length} tests in VS Code failed: ${failures.join('; ')}`);
    }
}
