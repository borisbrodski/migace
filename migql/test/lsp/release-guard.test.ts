import * as fs from 'node:fs';
import * as path from 'node:path';
import { URI } from 'langium';
import { NodeFileSystem } from 'langium/node';
import { afterEach, describe, expect, test } from 'vitest';
import { TextDocument } from 'vscode-languageserver-textdocument';
import type { CodeAction, Diagnostic } from 'vscode-languageserver';
import { DiagnosticSeverity } from 'vscode-languageserver';
import { createMigqlServices } from '../../src/migql-module.js';
import { loadProject } from '../../src/project.js';
import { toRelease } from '../../src/releases/guard.js';
import { guardSnippets, RELEASED_PART } from '../../src/releases/project-guard.js';
import { writeReleaseFile } from '../../src/releases/release-file.js';
import { ReleaseSet } from '../../src/releases/guard.js';
import { lines } from '../support.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';

const folders: string[] = [];

afterEach(() => {
    for (const folder of folders.splice(0)) {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});

const NAME = '20260518-1000-order-status';
const FILE = `migrations/${NAME}.migql.yaml`;
const HEAD = [`migration: ${NAME}`, 'uid: 01JG1D5R8Y3B6F9J2L4N7Q0T3W'];
const part = (statement: string) => ['parts:', '  - link-status:', `      do: ${statement}`];

/** A project with a project file, whose snippet is released as `before` and then gets the text `after`. */
async function edited(before: string, after: string): Promise<string> {
    const folder = temporaryFolder('migql-lsp-guard-');
    folders.push(folder);
    fs.mkdirSync(path.join(folder, 'migrations'));
    fs.mkdirSync(path.join(folder, 'releases'));
    fs.writeFileSync(path.join(folder, 'migace.yaml'), 'dialects: [postgresql]\n');
    fs.writeFileSync(path.join(folder, FILE), before);
    const project = await loadProject(path.join(folder, 'migrations'));
    fs.writeFileSync(path.join(folder, 'releases/1.2.0.yaml'), writeReleaseFile({ release: '1.2.0', date: '2026-03-20', ...toRelease(guardSnippets(project.snippets), new ReleaseSet([])) }));
    fs.writeFileSync(path.join(folder, FILE), after);
    return folder;
}

/** What a language server shows for the snippet file of the folder, and the quick fixes it offers there. */
async function inEditor(folder: string, snippetEditSupport?: boolean | 'not said', file = FILE): Promise<{ diagnostics: Diagnostic[], actions: CodeAction[], fixed: string }> {
    const { shared, migql } = createMigqlServices(NodeFileSystem);
    if (snippetEditSupport !== undefined) {
        // What an editor announces when it starts the language server.
        await shared.lsp.LanguageServer.initialize({ processId: null, rootUri: null, capabilities: snippetEditSupport === 'not said' ? {} : { workspace: { workspaceEdit: { snippetEditSupport } } } });
    }
    const document = await shared.workspace.LangiumDocuments.getOrCreateDocument(URI.file(path.join(folder, file)));
    await shared.workspace.DocumentBuilder.build([document], { validation: true });
    const diagnostics = document.diagnostics ?? [];
    const actions = diagnostics.length === 0 ? [] : await migql.lsp.CodeActionProvider!.getCodeActions(document, {
        textDocument: { uri: document.textDocument.uri },
        range: diagnostics[0].range,
        context: { diagnostics },
    }) as CodeAction[];
    const fixed = TextDocument.applyEdits(document.textDocument, actions[0]?.edit?.changes?.[document.textDocument.uri] ?? []);
    return { diagnostics, actions, fixed };
}

describe('The language server and a released snippet', () => {
    // M7.1-AC-10
    test('shows an edited part as a warning at the name of the part', async () => {
        const folder = await edited(lines(...HEAD, ...part('delete from orders')), lines(...HEAD, ...part('delete from orders where id > 7')));

        const { diagnostics } = await inEditor(folder);

        expect(diagnostics.map(each => ({ severity: each.severity, code: each.code, range: each.range, start: String(each.message).slice(0, 26) }))).toEqual([{
            severity: DiagnosticSeverity.Warning, code: RELEASED_PART, start: 'The part "link-status" of ',
            range: { start: { line: 3, character: 4 }, end: { line: 3, character: 15 } },
        }]);
    });

    test('shows nothing for a snippet that is as it was released', async () => {
        const text = lines(...HEAD, ...part('delete from orders'));

        expect((await inEditor(await edited(text, text))).diagnostics).toEqual([]);
    });

    // M7.1-AC-18
    test('offers to add "changed:" without a text, behind the uid, and says where the cursor goes', async () => {
        const folder = await edited(lines(...HEAD, ...part('delete from orders')), lines(...HEAD, '', ...part('delete from orders where id > 7')));

        const { actions, fixed } = await inEditor(folder);

        expect(actions.map(action => action.title)).toEqual(['Add "changed:" to the snippet']);
        expect(fixed).toBe(lines(...HEAD, 'changed: ', '', ...part('delete from orders where id > 7')));
        expect(actions[0].command).toEqual({ title: 'Write the reason', command: 'migql.cursorTo', arguments: [URI.file(path.join(folder, FILE)).toString(), { line: 2, character: 9 }] });
    });

    // M7.5-AC-08
    test('puts the cursor behind "changed: " with the edit itself, for an editor that has announced edits with a place for the cursor', async () => {
        const folder = await edited(lines(...HEAD, ...part('delete from orders')), lines(...HEAD, '', ...part('delete from orders where id > 7')));

        const { actions } = await inEditor(folder, true);

        expect(actions.map(action => action.title)).toEqual(['Add "changed:" to the snippet']);
        expect(actions[0].command).toBeUndefined();
        expect(actions[0].edit).toEqual({ documentChanges: [{
            textDocument: { uri: URI.file(path.join(folder, FILE)).toString(), version: null },
            edits: [{ range: { start: { line: 2, character: 0 }, end: { line: 2, character: 0 } }, snippet: { kind: 'snippet', value: 'changed: $0\n' } }],
        }] });
    });

    // M7.5-AC-08
    test('gives the plain edit and the command to an editor that has said it cannot, or has said nothing', async () => {
        const folder = await edited(lines(...HEAD, ...part('delete from orders')), lines(...HEAD, '', ...part('delete from orders where id > 7')));

        const { actions, fixed } = await inEditor(folder, false);
        const silent = await inEditor(folder, 'not said');

        expect(fixed).toBe(lines(...HEAD, 'changed: ', '', ...part('delete from orders where id > 7')));
        expect(actions[0].command?.command).toBe('migql.cursorTo');
        // An editor that says nothing about such edits is taken as one that cannot.
        expect(silent.actions[0].command?.command).toBe('migql.cursorTo');
        expect(silent.fixed).toBe(fixed);
    });

    // M7.1-AC-18
    test('puts "changed:" behind the doc of the snippet, also when the doc is a block', async () => {
        const doc = ['doc: |', '  Orders get their status', '  from a table'];
        const folder = await edited(lines(...HEAD, ...doc, ...part('delete from orders')), lines(...HEAD, ...doc, ...part('delete from orders where id > 7')));

        const { fixed, actions } = await inEditor(folder);

        expect(fixed).toBe(lines(...HEAD, ...doc, 'changed: ', ...part('delete from orders where id > 7')));
        expect(actions[0].command?.arguments?.[1]).toEqual({ line: 5, character: 9 });
    });

    // M7.1-AC-18
    test('puts "changed:" behind the name of a snippet whose uid stands further down', async () => {
        const folder = await edited(lines(HEAD[0], ...part('delete from orders'), HEAD[1]), lines(HEAD[0], ...part('delete from orders where id > 7'), HEAD[1]));

        expect((await inEditor(folder)).fixed).toBe(lines(HEAD[0], 'changed: ', ...part('delete from orders where id > 7'), HEAD[1]));
    });

    // M7.1-AC-17, M7.1-AC-18: the key alone is still the finding, and there is nothing more to add
    test('still shows the warning after the quick fix, with the reason as what is missing, and offers nothing more', async () => {
        const folder = await edited(lines(...HEAD, ...part('delete from orders')), lines(...HEAD, 'changed: ', ...part('delete from orders where id > 7')));

        const { diagnostics, actions } = await inEditor(folder);

        expect(diagnostics.map(each => `${each.severity} ${each.code} ${String(each.message).split('\n')[0].slice(-68)}`)).toEqual([`${DiagnosticSeverity.Warning} ${RELEASED_PART} The reason is missing: write it behind "changed:", or undo the edit.`]);
        expect(actions).toEqual([]);
    });

    test('shows nothing once the reason is written', async () => {
        const folder = await edited(lines(...HEAD, ...part('delete from orders')), lines(...HEAD, 'changed: Old orders stay', ...part('delete from orders where id > 7')));

        expect((await inEditor(folder)).diagnostics).toEqual([]);
    });

    // M7.7-AC-02, M7.7-AC-06
    test('shows a released snippet with another name as a warning at its first line, and offers to add "changed:"', async () => {
        const text = lines(...HEAD, ...part('delete from orders'));
        const folder = await edited(text, text);
        const moved = 'migrations/20260101-0900-order-status.migql.yaml';
        fs.renameSync(path.join(folder, FILE), path.join(folder, moved));
        fs.writeFileSync(path.join(folder, moved), text.replace('20260518-1000', '20260101-0900'));

        const { diagnostics, actions, fixed } = await inEditor(folder, undefined, moved);

        expect(diagnostics.map(each => ({ severity: each.severity, code: each.code, line: each.range.start.line, start: String(each.message).slice(0, 49) }))).toEqual([{
            severity: DiagnosticSeverity.Warning, code: RELEASED_PART, line: 0, start: 'The released snippet 20260101-0900-order-status (',
        }]);
        expect(actions.map(action => action.title)).toEqual(['Add "changed:" to the snippet']);
        expect(fixed).toBe(lines('migration: 20260101-0900-order-status', HEAD[1], 'changed: ', ...part('delete from orders')));
    });

    // M8.1-AC-07
    describe('a part of a released snippet that got another name', () => {
        const RENAMED = ['parts:', '  - link-the-status:', '      do: delete from orders'];
        /** Every finding of the file with the quick fixes that are offered for it, and the text after the first fix of the first finding. */
        async function offered(folder: string): Promise<{ findings: Array<{ line: number, start: string, titles: string[] }>, fixed: string }> {
            const { shared, migql } = createMigqlServices(NodeFileSystem);
            const document = await shared.workspace.LangiumDocuments.getOrCreateDocument(URI.file(path.join(folder, FILE)));
            await shared.workspace.DocumentBuilder.build([document], { validation: true });
            const actionsFor = async (diagnostic: Diagnostic) => await migql.lsp.CodeActionProvider!.getCodeActions(document, {
                textDocument: { uri: document.textDocument.uri }, range: diagnostic.range, context: { diagnostics: [diagnostic] },
            }) as CodeAction[];
            const findings = [];
            for (const diagnostic of document.diagnostics ?? []) {
                findings.push({ line: diagnostic.range.start.line, start: String(diagnostic.message).slice(0, 30), titles: (await actionsFor(diagnostic)).map(action => action.title) });
            }
            findings.sort((one, other) => one.line - other.line);
            const [first] = document.diagnostics?.length ? await actionsFor(document.diagnostics[0]) : [];
            return { findings, fixed: TextDocument.applyEdits(document.textDocument, first?.edit?.changes?.[document.textDocument.uri] ?? []) };
        }
        const FORMER = 'Keep the released name: add "former-names: link-status" to the part "link-the-status"';
        const CHANGED = 'Add "changed:" to the snippet';

        test('is offered "former-names" with the released name, at both findings, before "changed:"', async () => {
            const folder = await edited(lines(...HEAD, ...part('delete from orders')), lines(...HEAD, ...RENAMED));

            const { findings, fixed } = await offered(folder);

            expect(findings).toEqual([
                { line: 0, start: 'The part "link-status" is miss', titles: [FORMER, CHANGED] },
                { line: 3, start: 'The part "link-the-status" was', titles: [FORMER, CHANGED] },
            ]);
            expect(fixed).toBe(lines(...HEAD, 'parts:', '  - link-the-status:', '      former-names: link-status', '      do: delete from orders'));
        });

        test('with the fix the snippet is as it was released: no finding is left', async () => {
            const folder = await edited(lines(...HEAD, ...part('delete from orders')), lines(...HEAD, ...RENAMED));
            fs.writeFileSync(path.join(folder, FILE), (await offered(folder)).fixed);

            expect((await offered(folder)).findings).toEqual([]);
        });

        test('two parts with other names at once: nobody can say which was which, so only "changed:" is offered', async () => {
            const two = (one: string, other: string) => ['parts:', `  - ${one}:`, '      do: delete from orders', `  - ${other}:`, '      do: delete from customer'];
            const folder = await edited(lines(...HEAD, ...two('first', 'second')), lines(...HEAD, ...two('one', 'two')));

            expect((await offered(folder)).findings.flatMap(each => each.titles)).toEqual([CHANGED, CHANGED, CHANGED, CHANGED]);
        });

        test('a part that was only added, or only removed, is offered "changed:" alone', async () => {
            const more = ['  - one-more:', '      do: delete from customer'];
            const added = await edited(lines(...HEAD, ...part('delete from orders')), lines(...HEAD, ...part('delete from orders'), ...more));
            const removed = await edited(lines(...HEAD, ...part('delete from orders'), ...more), lines(...HEAD, ...part('delete from orders')));

            expect((await offered(added)).findings.flatMap(each => each.titles)).toEqual([CHANGED]);
            expect((await offered(removed)).findings.flatMap(each => each.titles)).toEqual([CHANGED]);
        });
    });
});
