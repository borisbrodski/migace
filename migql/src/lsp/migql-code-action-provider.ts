import { AstUtils, CstUtils, type LangiumDocument } from 'langium';
import { actionForStatement } from '../actions/from-statement.js';
import { type DoEntry, isChangedEntry, isDocEntry, isDoEntry, isNameEntry, isUidEntry, type Snippet } from '../generated/ast.js';
import type { CodeActionProvider } from 'langium/lsp';
import type { CodeAction, CodeActionParams, Command, Diagnostic, SnippetTextEdit, TextEdit } from 'vscode-languageserver';
import type { MigqlServices } from '../migql-module.js';
import { CodeActionKind } from 'vscode-languageserver';
import { LITERAL_BLOCK_ADVICE } from '../lexer/migql-lexer.js';
import { RELEASED_PART } from '../releases/project-guard.js';
import { IssueCodes } from '../validation/migql-validator.js';

/**
 * The command of a quick fix that leaves something to write: the editor puts the cursor at the place.
 * Its arguments are the address of the file and the place, with line and character from 0.
 */
export const CURSOR_TO = 'migql.cursorTo';

interface Fix {
    title: string;
    edit: TextEdit;
    command?: Command;
    /** The same edit with the place of the cursor in it, as a snippet of the protocol, for an editor that takes such edits. */
    withCursor?: string;
}

/** Quick fixes for problems whose solution needs no decision of the author. */
export class MigqlCodeActionProvider implements CodeActionProvider {

    /** Whether the editor has announced that an edit can say where the cursor goes (`snippetEditSupport`, protocol 3.18). */
    private cursorInEdits = false;

    constructor(services: MigqlServices) {
        services.shared.lsp.LanguageServer.onInitialize(params => {
            this.cursorInEdits = params.capabilities.workspace?.workspaceEdit?.snippetEditSupport === true;
        });
    }

    getCodeActions(document: LangiumDocument, params: CodeActionParams): CodeAction[] {
        return params.context.diagnostics.flatMap(diagnostic => {
            const fix = this.fixFor(diagnostic, document);
            return fix ? [{
                title: fix.title,
                kind: CodeActionKind.QuickFix,
                diagnostics: [diagnostic],
                isPreferred: true,
                ...this.editOf(fix, document),
            }] : [];
        });
    }

    /** The edit of a fix: with the place of the cursor where the editor can take it, else plain, with the command that names the place. */
    private editOf(fix: Fix, document: LangiumDocument): Pick<CodeAction, 'edit' | 'command'> {
        const { uri } = document.textDocument;
        if (fix.withCursor !== undefined && this.cursorInEdits) {
            const edit: SnippetTextEdit = { range: fix.edit.range, snippet: { kind: 'snippet', value: fix.withCursor } };
            return { edit: { documentChanges: [{ textDocument: { uri, version: null }, edits: [edit] }] } };
        }
        return { edit: { changes: { [uri]: [fix.edit] } }, ...(fix.command ? { command: fix.command } : {}) };
    }

    private actionInPlaceOfDo(diagnostic: Diagnostic, document: LangiumDocument): { title: string, edit: TextEdit } | undefined {
        const root = document.parseResult.value.$cstNode!;
        const leaf = CstUtils.findLeafNodeAtOffset(root, document.textDocument.offsetAt(diagnostic.range.start));
        const entry = AstUtils.getContainerOfType(leaf?.astNode, isDoEntry);
        const action = entry ? actionForStatement(entry.statement) : undefined;
        return entry && action?.lines ? { title: `Use the action "${action.action}"`, edit: replaceEntry(entry, action.lines) } : undefined;
    }

    /**
     * `changed:` for a released snippet that was edited, without a text: the reason is for the author to write.
     * The key goes behind the head of the snippet: its name, the uid where it follows, and the doc where it follows.
     */
    private changedForSnippet(document: LangiumDocument): Fix | undefined {
        const { entries } = document.parseResult.value as Snippet;
        if (entries.some(isChangedEntry)) {
            return undefined;
        }
        let last = entries.findIndex(isNameEntry);
        for (const follows of [isUidEntry, isDocEntry]) {
            last += last >= 0 && follows(entries[last + 1]) ? 1 : 0;
        }
        const line = last < 0 ? 0 : entries[last].$cstNode!.range.end.line + 1;
        const key = 'changed: ';
        return {
            title: 'Add "changed:" to the snippet',
            edit: { range: { start: { line, character: 0 }, end: { line, character: 0 } }, newText: `${key}\n` },
            command: { title: 'Write the reason', command: CURSOR_TO, arguments: [document.textDocument.uri, { line, character: key.length }] },
            withCursor: `${key}$0\n`,
        };
    }

    private fixFor(diagnostic: Diagnostic, document: LangiumDocument): Fix | undefined {
        const line = diagnostic.range.start.line;
        const text = document.textDocument.getText({ start: { line, character: 0 }, end: { line: line + 1, character: 0 } }).replace(/\r?\n$/, '');
        if (typeof diagnostic.message === 'string' && diagnostic.message.endsWith(LITERAL_BLOCK_ADVICE)) {
            return { title: 'Move the value into a literal block', edit: intoLiteralBlock(line, text) };
        }
        if (diagnostic.code === RELEASED_PART) {
            return this.changedForSnippet(document);
        }
        if (diagnostic.code === IssueCodes.DoHasAction) {
            return this.actionInPlaceOfDo(diagnostic, document);
        }
        if (diagnostic.code === IssueCodes.PlaceholderWithoutTodo) {
            const indentation = /^\s*/.exec(text)![0];
            return {
                title: 'Add "todo" to the part',
                edit: { range: { start: { line, character: 0 }, end: { line, character: 0 } }, newText: `${indentation}todo: Decide the value\n` },
            };
        }
        return undefined;
    }
}

/** The lines of an action in the place of a `do` entry, indented like the entry. */
function replaceEntry(entry: DoEntry, lines: string[]): TextEdit {
    const range = entry.$cstNode!.range;
    const indentation = ' '.repeat(range.start.character);
    return { range, newText: lines.map((line, index) => (index === 0 ? line : indentation + line)).join('\n') };
}

/** `key: value` becomes `key: |` with the value on the next line, indented below the key. */
function intoLiteralBlock(line: number, text: string): TextEdit {
    const entry = /^(\s*(?:-[ ]+)?)[\w-]+:[ ]+/.exec(text)!;
    const keyColumn = entry[1].length;
    const value = text.substring(entry[0].length).trimEnd();
    return {
        range: { start: { line, character: entry[0].length }, end: { line, character: text.length } },
        newText: `|\n${' '.repeat(keyColumn + 2)}${value}`,
    };
}
