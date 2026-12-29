import { describe, expect, test } from 'vitest';
import { expectCompletion } from 'langium/test';
import type { CompletionItem } from 'vscode-languageserver';
import { CompletionItemKind } from 'vscode-languageserver';
import { createMigql, lines } from '../support.js';

const { services } = createMigql();
const completion = expectCompletion(services.migql);

let files = 0;

/** What is offered at the place marked with <|> in a snippet. */
async function offered(...text: string[]): Promise<CompletionItem[]> {
    let items: CompletionItem[] = [];
    await completion({
        text: lines('migration: 20260302-0900-x', 'parts:', ...text),
        index: 0,
        parseOptions: { documentUri: `file:///native-${++files}/20260302-0900-x.migql.yaml` },
        assert: completions => {
            items = completions.items;
        },
        disposeAfterCheck: true,
    });
    return items;
}
const labels = (items: CompletionItem[]) => items.map(item => item.label);

// M7.25-AC-09
describe('Completion in native SQL', () => {
    test('offers the keywords that the grammar of the database allows behind a complete piece, as keywords', async () => {
        const items = await offered('  - tune:', '      native:', '        postgresql: alter table orders <|>');

        expect(labels(items)).toEqual(expect.arrayContaining(['add', 'alter', 'drop', 'rename']));
        expect(items.every(item => item.kind === CompletionItemKind.Keyword)).toBe(true);
        // Nothing of MigQL belongs into the SQL of the database.
        expect(labels(items)).not.toContain('postgresql:');
        expect(labels(items)).not.toContain('column-rename:');
    });

    test('offers the words that start a statement at the start of the text, also of a text of several lines', async () => {
        expect(labels(await offered('  - tune:', '      native:', '        postgresql: <|>'))).toEqual(expect.arrayContaining(['alter', 'create', 'update']));
        expect(labels(await offered('  - tune:', '      native:', '        postgresql: |', '          <|>'))).toEqual(expect.arrayContaining(['alter', 'create', 'update']));
    });

    test('takes the word that is being typed as the start of what is offered, not as a part of the text before', async () => {
        const items = await offered('  - tune:', '      native:', '        postgresql: |', '          alter table orders', '            dr<|>');

        expect(labels(items)).toContain('drop');
        // The editor puts the word in place of what is typed.
        expect(items.find(item => item.label === 'drop')?.textEdit).toMatchObject({ newText: 'drop', range: { start: { line: 6, character: 12 }, end: { line: 6, character: 14 } } });
    });

    test('offers nothing where the text before does not parse, and nothing for the SQL of another database', async () => {
        expect(await offered('  - tune:', '      native:', '        postgresql: select id from <|>')).toEqual([]);
        expect(await offered('  - tune:', '      native:', '        oracle: alter table orders <|>')).toEqual([]);
    });

    test('offers the same in the SQL of an item of new-column', async () => {
        const items = await offered('  - rename:', '      column-rename: { table: orders, from: note, to: remark }', '      new-column:',
            '        - alter table orders add column remark varchar(200)', '        - postgresql: create <|>');

        expect(labels(items)).toEqual(expect.arrayContaining(['index', 'unique']));
    });

    test('ends with the text: a line behind it that is not indented deeper than its key belongs to the part again', async () => {
        const items = await offered('  - tune:', '      native:', '        postgresql: vacuum orders', '      <|>');

        expect(labels(items)).toContain('when:');
        expect(labels(items)).not.toContain('analyze');
    });

    test('leaves a statement of MigQL as it was: its own completion answers there', async () => {
        const items = await offered('  - fill:', '      do: <|>');

        expect(labels(items)).toEqual(expect.arrayContaining(['update', 'alter']));
        expect(labels(items)).not.toContain('vacuum');
    });
});
