import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Api } from '../../../src/extension.js';
import { holdsTheLimit } from '../../../../../tools/testing/time.js';
import { gitEnvironment, runGit } from '../../../../../tools/testing/git.js';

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

/** A third project, outside the workspace: it upgrades while older instances of the application run. */
const rolling = process.env.MIGACE_E2E_ROLLING!;

/** The names of a file that have a colour from the language server, each as line:character and its kind, counted from 0. */
async function coloursOf(uri: vscode.Uri): Promise<string> {
    const legend = await vscode.commands.executeCommand<vscode.SemanticTokensLegend | undefined>('vscode.provideDocumentSemanticTokensLegend', uri);
    const tokens = await vscode.commands.executeCommand<vscode.SemanticTokens | undefined>('vscode.provideDocumentSemanticTokens', uri);
    const found: string[] = [];
    let [line, character] = [0, 0];
    for (let index = 0; index < (tokens?.data.length ?? 0); index += 5) {
        const data = tokens!.data;
        character = data[index] === 0 ? character + data[index + 1] : data[index + 1];
        line += data[index];
        found.push(`${line}:${character} ${legend!.tokenTypes[data[index + 3]]}`);
    }
    return found.join(', ');
}

/** The quick fixes that the editor offers at a finding. */
const fixesAt = (uri: vscode.Uri, finding: vscode.Diagnostic) => vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', uri, finding.range);

/** Applies the quick fix with a title, as an author who chooses it in the light bulb. */
async function apply(uri: vscode.Uri, finding: vscode.Diagnostic, title: string): Promise<void> {
    const fixes = await fixesAt(uri, finding);
    const fix = fixes.find(each => each.title === title);
    assert.ok(fix, `The quick fix "${title}" is offered. Offered: ${fixes.map(each => each.title).join('; ')}`);
    assert.ok(await vscode.workspace.applyEdit(fix.edit!), `The quick fix "${title}" is applied.`);
    if (fix.command) {
        await vscode.commands.executeCommand(fix.command.command, ...(fix.command.arguments ?? []));
    }
}

/** Changes a file of the workspace for one test and puts it back afterwards, also in the editor. */
async function withFile(absolute: string, text: (before: string) => string, test: (editor: vscode.TextEditor) => Promise<void>): Promise<void> {
    const before = fs.existsSync(absolute) ? fs.readFileSync(absolute, 'utf8') : undefined;
    fs.writeFileSync(absolute, text(before ?? ''));
    try {
        await test(await open(absolute));
    } finally {
        await vscode.commands.executeCommand('workbench.action.files.revert');
        await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
        if (before === undefined) {
            fs.rmSync(absolute);
        } else {
            fs.writeFileSync(absolute, before);
        }
    }
}

const withMessage = (uri: vscode.Uri, part: string) => eventually(`a finding with "${part}"`, () => vscode.languages.getDiagnostics(uri).find(each => each.message.includes(part)));
const without = (uri: vscode.Uri, part: string) => eventually(`no finding with "${part}" any more`, () => !vscode.languages.getDiagnostics(uri).some(each => each.message.includes(part)))
    .catch((error: Error) => {
        // What is left, and who says it: the checks of the file, or the findings of the project.
        const left = vscode.languages.getDiagnostics(uri).map(each => `${each.source} ${String(typeof each.code === 'object' ? each.code.value : each.code)} ${each.range.start.line + 1}: ${each.message.split('\n')[0]}`);
        const files = fs.readdirSync(path.dirname(uri.fsPath)).filter(each => each.includes('customer-loyalty'));
        throw new Error(`${error.message}\nLeft: ${left.join(' | ')}\nFiles: ${files.join(', ')}\nEditor: ${JSON.stringify(vscode.workspace.textDocuments.map(each => each.uri.toString()).filter(each => each.includes('loyalty')))}`);
    });

const LOYALTY = 'migrations/20260302-0900-customer-loyalty.migql.yaml';
const BROKEN = 'migrations/20261206-0900-order-total.migql.yaml';
const BROKEN_TEXT = ['migration: 20261206-0900-order-total', 'uid: 01JG0000000000000000000009', 'parts:', '  - double-the-total:', '      do: update orders set total_cents = ?', ''].join('\n');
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

    // M8.1-AC-13
    ['the extension starts on the bookshop in under two seconds: from the first snippet that is opened to a language server that answers', async () => {
        const began = Date.now();
        const editor = await open(file(LOYALTY));
        await api().started(file(LOYALTY));
        const hover = await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', editor.document.uri, new vscode.Position(5, 6));
        const took = Date.now() - began;

        assert.ok(hover.length > 0, 'The language server answers a hover on the name of a part.');
        // The limit of M8.1 is two seconds, on the computer of a developer. The macOS computer of the workflow is at that
        // limit and often above it, so its ceiling is six times the limit and not three (question 160, M7.24-AC-18).
        holdsTheLimit('the start of the extension on the bookshop', took, 2000, { factor: process.platform === 'darwin' ? 6 : 3, say: line => console.log(line) });
    }],

    // M8.1-AC-13
    ['typing in a snippet of 200 lines gives findings within half a second', async () => {
        const parts = Array.from({ length: 49 }, (_, index) => [`  - step-${index + 1}:`, `      doc: Sets the status of the orders of customer ${index + 1}.`,
            `      do: update orders set status = 'CHECKED ${index + 1}' where customer_id = ${index + 1}`, ''].join('\n'));
        const text = ['migration: 20261207-0900-many-steps', 'uid: 01JG0000000000000000000200', 'doc: Many steps', 'parts:', ...parts].join('\n');
        assert.equal(text.split('\n').length, 200);
        await withFile(file('migrations/20261207-0900-many-steps.migql.yaml'), () => text, async editor => {
            const { uri } = editor.document;
            // The first check of the file, and the first compile of the project, are over before the author types.
            await sleep(3000);
            const before = vscode.languages.getDiagnostics(uri).length;
            const line = editor.document.getText().split('\n').findIndex(each => each.includes("'CHECKED 25'"));
            const value = editor.document.lineAt(line).text.indexOf("'CHECKED 25'");

            // Three keys, and the one in the middle counts: a computer of the workflow that stops for a moment is no slow editor.
            const times: number[] = [];
            for (let key = 1; key <= 3; key++) {
                const began = Date.now();
                await editor.edit(edit => edit.replace(new vscode.Range(line, value, line, value + "'CHECKED 25'".length), '?'));
                await eventually('the finding of the checks of the file', () => vscode.languages.getDiagnostics(uri).some(each => each.message.includes('todo')), 10);
                times.push(Date.now() - began);
                // What only the plan of the project finds comes after a pause in typing and a compile of the project, and
                // only for a project whose files have no error of their own: the value is back.
                await editor.edit(edit => edit.replace(new vscode.Range(line, value, line, value + 1), "'CHECKED 25'"));
                await without(uri, 'todo');
            }
            const took = [...times].sort((a, b) => a - b)[1];
            const planBegan = Date.now();
            await editor.edit(edit => edit.replace(new vscode.Range(1, 0, 2, 0), ''));
            await withMessage(uri, 'the snippet has no uid');
            const plan = Date.now() - planBegan;

            console.log(`MEASURED finding after a key in a snippet of 200 lines: ${times.join(', ')} ms, of which ${took} ms counts; a finding of the plan of the project: ${plan} ms; findings before: ${before}`);
            holdsTheLimit('a finding after typing in a snippet of 200 lines', took, 500, { say: line => console.log(line) });
        });
    }],

    // M8.1-AC-09
    ['the palette has the commands compile, test and make, and compile runs the mig of the project in a terminal of the editor', async () => {
        const commands = await vscode.commands.getCommands(true);
        assert.deepEqual(['migace.compile', 'migace.make', 'migace.test'].filter(command => !commands.includes(command)), []);

        // The command gives the exit code of mig when mig has ended. A limit, so that a command that never ends fails here.
        const code = await Promise.race([vscode.commands.executeCommand<number>('migace.compile'), sleep(60_000).then(() => 'no end within a minute')]);

        assert.equal(code, 0);
        assert.ok(fs.existsSync(file('build/migace/migration-script-pg.sql')), 'mig compile wrote the script of the project');
        assert.ok(vscode.window.terminals.some(terminal => terminal.name === 'mig compile'), 'The output stands in a terminal of the editor.');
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

    // M8.1-AC-05: one language server for each project
    ['a snippet that changes on the disk is reported once, by the language server of its own project only', async () => {
        const before = fs.readFileSync(file(LOYALTY), 'utf8');
        const uri = vscode.Uri.file(file(LOYALTY));
        try {
            // The other project, outside the workspace, has a snippet with the same slug and the same uid, and a server of its own.
            fs.writeFileSync(file(LOYALTY), before.replace('  - fill-existing:', '  - fill-the-existing:'));
            await withMessage(uri, 'was added to the released snippet');
            await sleep(3000);

            const found = vscode.languages.getDiagnostics(uri).map(each => each.message.split('\n')[0]);

            assert.deepEqual(found.filter(each => each.includes('also used by')), []);
            assert.equal(found.filter(each => each.includes('was added to the released snippet')).length, 1, found.join(' | '));
        } finally {
            fs.writeFileSync(file(LOYALTY), before);
        }
        await without(uri, 'released snippet');
    }],

    // M8.1-AC-06, M8.1-AC-07, M8.1-AC-11
    ['a snippet without a uid shows what only the plan of the project finds, and the quick fix gives it a uid', async () => {
        await withFile(file(BROKEN), () => BROKEN_TEXT.replace('uid: 01JG0000000000000000000009\n', '').replace('= ?', '= total_cents * 2'), async editor => {
            const { uri } = editor.document;
            const finding = await withMessage(uri, 'the snippet has no uid');

            await apply(uri, finding, 'Give the snippet a uid');

            assert.match(editor.document.lineAt(1).text, /^uid: [0-9A-HJKMNP-TV-Z]{26}$/);
            await without(uri, 'the snippet has no uid');
        });
    }],

    // M8.1-AC-07, M8.1-AC-11
    ['an edited released snippet is offered "changed:", and the cursor stands behind it', async () => {
        await withFile(file(LOYALTY), before => before.replace("loyalty_level = 'BRONZE'", "loyalty_level = 'SILVER'"), async editor => {
            const { uri } = editor.document;
            const finding = await withMessage(uri, 'differs from what');

            await apply(uri, finding, 'Add "changed:" to the snippet');

            const line = editor.document.getText().split('\n').findIndex(each => each.startsWith('changed:'));
            assert.equal(editor.document.lineAt(line).text, 'changed: ');
            await eventually('the cursor stands behind "changed: "', () => editor.selection.active.line === line && editor.selection.active.character === 'changed: '.length);
        });
    }],

    // M8.1-AC-07, M8.1-AC-11
    ['a part of a released snippet that got another name is offered "former-names", and nothing is left to report', async () => {
        await withFile(file(LOYALTY), before => before.replace('  - fill-existing:', '  - fill-the-existing:'), async editor => {
            const { uri } = editor.document;
            const finding = await withMessage(uri, 'was added to the released snippet');

            await apply(uri, finding, 'Keep the released name: add "former-names: fill-existing" to the part "fill-the-existing"');

            assert.ok(editor.document.getText().includes('  - fill-the-existing:\n      former-names: fill-existing\n'));
            await without(uri, 'released snippet');
        });
    }],

    // M8.1-AC-08, M8.1-AC-11
    ['with rolling upgrades a start part that drops a table gets a warning, and the quick fix moves it to the phase finish', async () => {
        const editor = await open(file('migrations/20261206-0900-drop-archive.migql.yaml', rolling));
        const { uri } = editor.document;
        const finding = await withMessage(uri, 'drops the table order_archive');

        assert.equal(finding.severity, vscode.DiagnosticSeverity.Warning);
        assert.match(finding.message, /"mig test" decides/);
        await apply(uri, finding, 'Move the part to the phase finish: add "phase: finish"');

        assert.ok(editor.document.getText().includes('      do: drop table order_archive\n      phase: finish\n'));
        await without(uri, 'drops the table order_archive');
        await vscode.commands.executeCommand('workbench.action.files.revert');
    }],

    // M8.1-AC-06, M8.1-AC-11
    ['a key is completed: an empty line of a snippet offers the keys of a snippet', async () => {
        await withFile(file(BROKEN), () => BROKEN_TEXT.replace('= ?', '= total_cents * 2') + '\n', async editor => {
            await api().started(file(BROKEN));
            const end = new vscode.Position(editor.document.lineCount - 1, 0);

            // The language server offers a key with its colon. VS Code itself offers the bare words of the snippets that
            // are open, "testdata" among them when such a snippet is open: those prove nothing about the server.
            const offered = await eventually('the keys of a snippet, from the language server', async () => {
                const list = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', editor.document.uri, end);
                const labels = list.items.map(item => (typeof item.label === 'string' ? item.label : item.label.label));
                return labels.includes('testdata:') ? labels : undefined;
            });

            assert.ok(offered.includes('doc:') && offered.includes('parts:') && offered.includes('testdata:'), offered.join(', '));
        });
    }],

    // M8.2-AC-01, M8.2-AC-03, M8.2-AC-04
    ['a column that does not exist at a part is an error with the name that is close, the status bar says when names are checked, and the columns are completed with their types', async () => {
        const text = (statement: string) => ['migration: 20261207-0900-order-note', 'uid: 01JG000000000000000000000A', 'parts:',
            '  - add-note:', '      do: alter table orders add column note varchar(200)', '  - fill-note:', `      do: ${statement}`, ''].join('\n');
        // A file that no test before this one has opened: the editor keeps a document for a while after its tab is closed.
        await withFile(file('migrations/20261207-0900-order-note.migql.yaml'), () => text("update orders set noet = 'none'"), async editor => {
            const { uri } = editor.document;
            const opened = Date.now();

            // A snippet that is only opened has basic support, and the status bar says so. The names come without an
            // edit when the author has looked at the snippet for five seconds: VS Code asks about the file that it shows.
            await eventually('basic support, in the status bar', () => api().status().text.endsWith(': basic support'));
            assert.equal(await coloursOf(uri), '');
            // The error itself can come sooner, from another side: a test before this one changed an earlier snippet on the
            // disk, and the walk behind that snippet finds the wrong column here. The names of this snippet are its own work.
            const finding = await withMessage(uri, 'no column noet');

            // The column of the first part is known in the second: it is the one that is close.
            assert.equal(finding.message, 'The table orders has no column noet when this part runs. Did you mean note?');
            assert.equal(finding.severity, vscode.DiagnosticSeverity.Error);
            assert.deepEqual([finding.range.start.line, finding.range.start.character, finding.range.end.character], [6, 28, 32]);
            const shown = await eventually('names that are checked, in the status bar', () => (api().status().tooltip.includes('Full support: the names of tables and columns are checked.') ? api().status() : undefined));
            const looked = Date.now() - opened;
            console.log(`MEASURED names of a snippet that is only looked at: checked ${looked} ms after it was opened (the look takes 5000 ms)`);
            assert.ok(looked > 4500, `the names were checked ${looked} ms after the snippet was opened`);
            assert.match(shown.text, /^MIG-Ace \S+( \(bundled\))?$/);
            // The names that are checked have colours: the table and the new column of the first part, the table of the second.
            assert.equal(await eventually('the colours of the names', async () => await coloursOf(uri) || undefined), '4:22 class, 4:40 property, 6:17 class');

            await editor.edit(edit => edit.replace(new vscode.Range(6, 0, 6, 100), '      do: update orders set '));
            await without(uri, 'when this part runs');
            const offered = await eventually('the columns of the table, from the language server', async () => {
                const list = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', uri, new vscode.Position(6, 28));
                const columns = list.items.filter(item => item.kind === vscode.CompletionItemKind.Field).map(item => `${typeof item.label === 'string' ? item.label : item.label.label}: ${item.detail}`);
                return columns.includes('note: character varying(200)') ? columns : undefined;
            });
            assert.ok(offered.includes('total_cents: bigint') && offered.includes('ship_by: date'), offered.join(', '));
        });
    }],

    // The owner, 24 December 2026: opening a file costs nothing, and the text shows how far its support is.
    ['an edit starts the names at once; a part behind a broken part is grey, and a snippet that the author passed by is not worked on', async () => {
        const text = (name: string, uid: string, first: string) => [`migration: ${name}`, `uid: ${uid}`, 'parts:',
            '  - add-note:', `      do: ${first}`, '  - fill-note:', "      do: update orders set status = 'new'", ''].join('\n');
        const passed = file('migrations/20261205-0900-passed-by.migql.yaml');
        await withFile(passed, () => text('20261205-0900-passed-by', '01JG0000000000000000000008', 'alter table orders add column remark varchar(200)'), async passedBy => {
            await withFile(file('migrations/20261208-0900-order-remark.migql.yaml'), () => text('20261208-0900-order-remark', '01JG000000000000000000000B', 'alter table orders add column note varchar(200)'), async editor => {
                const { uri } = editor.document;
                await eventually('basic support, in the status bar', () => api().status().text.endsWith(': basic support'));

                const typed = Date.now();
                await editor.edit(edit => edit.replace(new vscode.Range(4, 0, 4, 100), '      do: alter table ordrs add column note varchar(200)'));
                const wrong = await withMessage(uri, 'The table ordrs does not exist');
                console.log(`MEASURED names after the first edit of a snippet: ${Date.now() - typed} ms`);

                assert.equal(wrong.message, 'The table ordrs does not exist when this part runs. Did you mean orders?');
                const grey = await eventually('the part behind the broken one, grey', () => vscode.languages.getDiagnostics(uri).find(each => each.tags?.includes(vscode.DiagnosticTag.Unnecessary)));
                assert.equal(grey.message, 'The names of this part are not checked.');
                assert.deepEqual([grey.severity, grey.range.start.line, grey.range.end.line], [vscode.DiagnosticSeverity.Hint, 5, 6]);
                assert.equal(await coloursOf(uri), '');
                // An edit that takes away what a later snippet needs: the error stands in that snippet, which nobody has open.
                const later = file('migrations/20261209-0900-fill-note.migql.yaml');
                fs.writeFileSync(later, ['migration: 20261209-0900-fill-note', 'uid: 01JG000000000000000000000C', 'parts:', '  - fill-note:', "      do: update orders set note = 'none'", ''].join('\n'));
                try {
                    await editor.edit(edit => edit.replace(new vscode.Range(4, 0, 4, 100), '      do: alter table orders add column memo varchar(200)'));
                    const changed = Date.now();
                    const inLater = await withMessage(vscode.Uri.file(later), 'has no column note');
                    console.log(`MEASURED an edit that breaks a later snippet, which is not open: the error stood there after ${Date.now() - changed} ms`);
                    assert.equal(inLater.message, 'The table orders has no column note when this part runs.');
                    assert.equal(vscode.workspace.textDocuments.some(each => each.uri.fsPath === later), false);
                } finally {
                    fs.rmSync(later);
                }
                // The snippet that was opened first, and passed by, still has basic support: nobody worked on it.
                await vscode.window.showTextDocument(passedBy.document);
                assert.match(api().status().text, /: basic support$/);
                assert.equal(await coloursOf(passedBy.document.uri), '');
                await vscode.window.showTextDocument(editor.document);
            });
        });
    }],

    // M8.1-AC-06
    ['from the uid of a snippet in a release file, "go to definition" leads to the snippet', async () => {
        const editor = await open(file('releases/1.1.0.yaml'));
        const line = editor.document.getText().split('\n').findIndex(each => each.includes('01JF2A6QW3ZK8M4T7R9B5X0C1D'));

        const [target] = await vscode.commands.executeCommand<vscode.Location[]>('vscode.executeDefinitionProvider', editor.document.uri, new vscode.Position(line, 4));

        assert.ok(target.uri.fsPath.endsWith('20260302-0900-customer-loyalty.migql.yaml'), target.uri.fsPath);
        assert.equal(target.range.start.line, 1);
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

/** The tests of the packed extension, installed into a VS Code that has nothing else, with a sample project as its workspace. */
const IN_A_SAMPLE: Test[] = [
    // M8.1-AC-12
    ['the extension is the one that was installed from the packed file, in the version of the repository', async () => {
        const installedExtension = await eventually('the extension is known to VS Code', () => vscode.extensions.getExtension<Api>(EXTENSION));
        const same = (one: string) => (process.platform === 'win32' ? one.toLowerCase() : one);

        assert.equal(installedExtension.packageJSON.version, process.env.MIGACE_E2E_VERSION);
        assert.ok(same(installedExtension.extensionPath).startsWith(same(process.env.MIGACE_E2E_EXTENSIONS!)), installedExtension.extensionPath);
    }],

    // M8.1-AC-12
    ['it opens the snippet of the sample: the language server that it brings starts, has no error to report, and explains a part', async () => {
        const snippet = fs.readdirSync(file('src/main/migace/migrations')).find(each => each.endsWith('.migql.yaml'))!;
        const absolute = file(`src/main/migace/migrations/${snippet}`);
        const editor = await open(absolute);
        await api().started(absolute);
        const partLine = editor.document.getText().split('\n').findIndex(each => /^ {2}- [a-z]/.test(each));

        const hover = await eventually('the hover of a part', async () => {
            const found = await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', editor.document.uri, new vscode.Position(partLine, 6));
            return found.length > 0 ? found : undefined;
        });
        await sleep(3000);

        const server = api().serverFor(absolute)!;
        assert.equal(server.source, 'bundled');
        assert.equal(server.version, process.env.MIGACE_E2E_VERSION);
        assert.match(hover.flatMap(each => each.contents).map(each => (typeof each === 'string' ? each : each.value)).join('\n'), /For administrators/);
        assert.deepEqual(vscode.languages.getDiagnostics(editor.document.uri).filter(each => each.severity === vscode.DiagnosticSeverity.Error).map(each => each.message), []);
    }],
];

// M8.1-AC-10
IN_THE_BOOKSHOP.push(['an archived snippet is opened read-only, with a line that says why', async () => {
    const archived = file('archive/2025/20250101-0900-first-books.migql.yaml');
    fs.mkdirSync(path.dirname(archived), { recursive: true });
    const text = ['migration: 20250101-0900-first-books', 'uid: 01JA0000000000000000000000', 'parts:', '  - fill:', "      do: update book set title = 'none' where title is null", ''].join('\n');
    try {
        await withFile(archived, () => text, async editor => {
            const lenses = await eventually('the line at the top of the archived snippet', async () => {
                const found = await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', editor.document.uri, 1);
                return found.length > 0 ? found : undefined;
            });
            await sleep(300);
            await editor.edit(edit => edit.insert(new vscode.Position(0, 0), 'x'));
            await vscode.commands.executeCommand('default:type', { text: 'y' });

            assert.equal(lenses[0].command?.title, 'An archived snippet: every database has run it. It is read, and is no longer part of the migration script: MIG-Ace opens it read-only.');
            assert.equal(editor.document.languageId, 'migql');
            assert.equal(editor.document.getText(), text);
        });
    } finally {
        fs.rmSync(file('archive'), { recursive: true, force: true });
    }
}]);

// M8.1: validation in every file of MIG-Ace
IN_THE_BOOKSHOP.push(['a mistake in the project file shows in the project file when it is saved, with the text of the commands, and goes when it is corrected', async () => {
    const projectFile = file('migace.yaml');
    const uri = vscode.Uri.file(projectFile);
    const before = fs.readFileSync(projectFile, 'utf8');
    try {
        fs.writeFileSync(projectFile, `${before}ledger:\n  prefix: Mig\n`);

        const finding = await withMessage(uri, 'ledger.prefix takes the start of a name');

        assert.equal(finding.severity, vscode.DiagnosticSeverity.Error);
        assert.equal(finding.range.start.line, before.split('\n').length);
    } finally {
        fs.writeFileSync(projectFile, before);
    }
    await without(uri, 'ledger.prefix');
}]);

/**
 * M8.7: the workspace is a git repository with two branches. The branch feature has a table more in schema/ and the
 * snippet that creates it. Both branches have the snippet shelf-floor, whose table exists on feature alone.
 */
const SHELF_FLOOR = 'migrations/20261207-0900-shelf-floor.migql.yaml';
const SHELF = 'migrations/20261206-0900-shelf.migql.yaml';
const NO_SHELF = 'The table shelf does not exist when this part runs';

function repositoryWithTwoBranches(): (...args: string[]) => string {
    // The home of git is a folder beside the workspace, in the folder of the run, which the run removes.
    const env = gitEnvironment(path.join(workspace, '..', 'git-home'));
    const git = (...args: string[]) => runGit(workspace, env, ...args);
    const snippet = (name: string, uid: string, statement: string) => ['migration: ' + name, 'uid: ' + uid, 'parts:', '  - part-1:', '      do: ' + statement, ''].join('\n');
    git('init', '-q', '-b', 'main');
    fs.writeFileSync(file(SHELF_FLOOR), snippet('20261207-0900-shelf-floor', '01JG0000000000000000000010', 'alter table shelf add column floor integer'));
    git('add', '-A');
    git('commit', '-q', '-m', 'main');
    git('checkout', '-q', '-b', 'feature');
    fs.appendFileSync(file('schema/101-generated.sql'), '\ncreate table shelf (\n  id bigint not null,\n  floor integer,\n  primary key (id)\n);\n');
    fs.writeFileSync(file(SHELF), snippet('20261206-0900-shelf', '01JG0000000000000000000011', 'create table shelf (id bigint not null, constraint shelf_pkey primary key (id))')
        + 'testdata:\n  - table: shelf\n    fill: all\n  - table: shelf\n    fill: required\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'feature');
    git('checkout', '-q', 'main');
    return git;
}

/** The milliseconds until a check holds, or nothing when it does not within the seconds. */
async function millisecondsUntil(check: () => boolean, seconds: number): Promise<number | undefined> {
    const began = Date.now();
    while (Date.now() - began < seconds * 1000) {
        if (check()) {
            return Date.now() - began;
        }
        await sleep(25);
    }
    return undefined;
}

const IN_A_REPOSITORY: Test[] = [
    // M8.7-AC-01, M8.7-AC-12: a play that became a test. It holds what holds today, and prints what it measured.
    ['a branch is switched with git while a snippet is open: the findings and the completion follow the branch, by what VS Code itself reports', async () => {
        const git = repositoryWithTwoBranches();
        const uri = vscode.Uri.file(file(SHELF_FLOOR));
        const wrong = () => vscode.languages.getDiagnostics(uri).some(each => each.message.includes(NO_SHELF));
        const tables = async () => ((await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', uri, new vscode.Position(4, 22))).items
            .map(item => (typeof item.label === 'string' ? item.label : item.label.label)));
        await open(file(SHELF_FLOOR));
        // The names of a snippet that is only looked at start after five seconds.
        const first = await millisecondsUntil(wrong, 60);
        console.log('MEASURED in VS Code, on main: the finding about the table that does not exist ' + (first === undefined ? 'did not come within 60 s' : 'came ' + first + ' ms after the file was opened') + '; status: ' + api().status().text);
        assert.notEqual(first, undefined);
        assert.equal((await tables()).includes('shelf'), false);

        git('checkout', '-q', 'feature');
        const right = await millisecondsUntil(() => !wrong(), 60);
        console.log('MEASURED in VS Code, git checkout feature: the finding ' + (right === undefined ? 'is STILL THERE after 60 s' : 'is gone after ' + right + ' ms') + '; status: ' + api().status().text);
        assert.notEqual(right, undefined, 'The finding of the branch before goes when the branch is switched.');
        const offered = await millisecondsUntil(() => false, 0.2).then(() => tables());
        console.log('MEASURED in VS Code, on feature: completion offers shelf: ' + offered.includes('shelf'));
        assert.equal(offered.includes('shelf'), true);

        git('checkout', '-q', 'main');
        const back = await millisecondsUntil(wrong, 60);
        console.log('MEASURED in VS Code, git checkout main: the finding ' + (back === undefined ? 'is NOT BACK after 60 s' : 'is back after ' + back + ' ms') + '; status: ' + api().status().text);
        assert.notEqual(back, undefined, 'The finding of this branch comes back.');
    }],
    // M8.7-AC-01
    ['a snippet that is open and does not exist on the other branch: what VS Code shows after the switch', async () => {
        const env = gitEnvironment(path.join(workspace, '..', 'git-home'));
        const git = (...args: string[]) => runGit(workspace, env, ...args);
        git('checkout', '-q', 'feature');
        const uri = vscode.Uri.file(file(SHELF));
        await open(file(SHELF));
        await sleep(8_000);
        console.log('MEASURED in VS Code, on feature, the snippet shelf open for 8 s: findings ' + JSON.stringify(vscode.languages.getDiagnostics(uri).map(each => each.message.split('\n')[0])) + '; status: ' + api().status().text);

        git('checkout', '-q', 'main');
        await sleep(8_000);
        const tabs = vscode.window.tabGroups.all.flatMap(group => group.tabs).map(tab => tab.label);
        console.log('MEASURED in VS Code, 8 s after git checkout main, where the file is gone: the file exists on the disk: ' + fs.existsSync(file(SHELF)) + '; tabs: ' + JSON.stringify(tabs)
            + '; findings: ' + JSON.stringify(vscode.languages.getDiagnostics(uri).map(each => each.message.split('\n')[0])) + '; status: ' + api().status().text);
        assert.equal(fs.existsSync(file(SHELF)), false);
    }],
];

/**
 * M8.7: the workspace is one folder with several projects: shop-a and shop-b, two copies of the bookshop, of which
 * shop-b alone has the table shelf; a project with rolling upgrades inside the folder of shop-a; and a folder with a
 * snippet and no migace.yaml.
 */
const FLOOR_TEXT = ['migration: 20261207-0900-shelf-floor', 'uid: 01JG0000000000000000000010', 'parts:', '  - part-1:', '      do: alter table shelf add column floor integer', ''].join('\n');

const IN_SEVERAL_PROJECTS: Test[] = [
    // M8.7-AC-01, M8.7-AC-12: a play that became a test. It holds what holds today, and prints what it saw.
    ['two projects in one window: each has a language server of its own, and the same snippet has the findings and the names of its own project', async () => {
        const inA = file('shop-a/' + SHELF_FLOOR);
        const inB = file('shop-b/' + SHELF_FLOOR);
        fs.writeFileSync(inA, FLOOR_TEXT);
        fs.writeFileSync(inB, FLOOR_TEXT);
        const wrong = (uri: vscode.Uri) => vscode.languages.getDiagnostics(uri).some(each => each.message.includes(NO_SHELF));
        const tables = async (uri: vscode.Uri) => ((await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', uri, new vscode.Position(4, 22))).items
            .map(item => (typeof item.label === 'string' ? item.label : item.label.label)));

        const a = await open(inA);
        await api().started(inA);
        const first = await millisecondsUntil(() => wrong(a.document.uri), 60);
        console.log('MEASURED in VS Code, several projects: in shop-a the finding about shelf ' + (first === undefined ? 'did not come within 60 s' : 'came after ' + first + ' ms') + '; status: ' + api().status().text);
        const b = await open(inB);
        await api().started(inB);
        // The names of shop-b need their five seconds and their build; then the file must still be without the finding. A fixed
        // wait was too short on a slow computer, where the status still said that the names are not checked yet: the test waits
        // until the status says no such thing, and no less than the twelve seconds of before.
        await sleep(12_000);
        const named = await millisecondsUntil(() => !api().status().text.includes('names are not checked yet'), 120);
        console.log('MEASURED in VS Code, several projects: in shop-b the names were checked ' + (named === undefined ? 'not within 120 s more' : 'after ' + named + ' ms more') + ': findings ' + JSON.stringify(vscode.languages.getDiagnostics(b.document.uri).map(each => each.message.split('\n')[0]))
            + '; status: ' + api().status().text);

        assert.notEqual(first, undefined);
        assert.notEqual(named, undefined, 'The names of shop-b are checked.');
        assert.equal(wrong(b.document.uri), false, 'The table of shop-b is known in shop-b.');
        assert.equal(wrong(a.document.uri), true, 'The finding of shop-a stays while shop-b is looked at.');
        assert.equal((await tables(b.document.uri)).includes('shelf'), true);
        assert.equal((await tables(a.document.uri)).includes('shelf'), false, 'A table of shop-b is not offered in shop-a.');
        const [serverA, serverB] = [api().serverFor(inA), api().serverFor(inB)];
        console.log('MEASURED in VS Code, several projects: the servers of shop-a and shop-b: ' + JSON.stringify([serverA?.source, serverB?.source]) + '; the same object: ' + (serverA === serverB));
        assert.notEqual(serverA, undefined);
        assert.notEqual(serverB, undefined);
    }],
    // M8.7-AC-01
    ['a project inside the folder of another, and a folder that is no project: what each file gets', async () => {
        const inner = file('shop-a/tools/inner/migrations/20261206-0900-drop-old.migql.yaml');
        const loose = file('loose/migrations/20261206-0900-alone.migql.yaml');

        const first = await open(inner);
        await api().started(inner).catch(() => undefined);
        await sleep(8_000);
        console.log('MEASURED in VS Code, a project inside shop-a, with rolling upgrades: findings ' + JSON.stringify(vscode.languages.getDiagnostics(first.document.uri).map(each => each.message.split('\n')[0].slice(0, 110)))
            + '; status: ' + api().status().text + '; server: ' + JSON.stringify(api().serverFor(inner)?.source));
        const second = await open(loose);
        await sleep(8_000);
        console.log('MEASURED in VS Code, a snippet in a folder without migace.yaml: language ' + second.document.languageId + '; findings '
            + JSON.stringify(vscode.languages.getDiagnostics(second.document.uri).map(each => each.message.split('\n')[0].slice(0, 110))) + '; status: ' + api().status().text + '; server: ' + JSON.stringify(api().serverFor(loose)?.source));
        // The snippet of the inner project drops a table in the phase start: only a project with rolling upgrades warns, and shop-a has none.
        const ofTheInnerProject = vscode.languages.getDiagnostics(first.document.uri).map(each => each.message);
        assert.equal(ofTheInnerProject.some(each => /phase|rolling|finish/.test(each)), true, 'The inner project has its own rules.');
        // M8.7-AC-09: the server of shop-a, in whose folder the inner project lies, says nothing about it. Each finding is there once.
        assert.deepEqual(ofTheInnerProject, [...new Set(ofTheInnerProject)]);
    }],
];

const SUITES: Record<string, Test[]> = { bookshop: IN_THE_BOOKSHOP, other: IN_ANOTHER_PROJECT, sample: IN_A_SAMPLE, branches: IN_A_REPOSITORY, several: IN_SEVERAL_PROJECTS };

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
