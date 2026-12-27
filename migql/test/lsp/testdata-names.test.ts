import { describe, expect, test } from 'vitest';
import { expectCompletion } from 'langium/test';
import type { CompletionItem } from 'vscode-languageserver';
import { createMigql, lines } from '../support.js';

const { services, parse } = createMigql();
const completion = expectCompletion(services.migql);

const BEFORE = new Map([['review', new Map([['id', 'bigint'], ['stars', 'integer'], ['review_text', 'character varying(2000)']])]]);
const AFTER = new Map([['review', new Map([['id', 'bigint'], ['stars', 'integer'], ['review_text', 'character varying(2000)'], ['helpful', 'integer']])]]);
const objects = (mandatory: string[]) => ({ constraints: new Map(), indexes: new Map(), sequences: [], mandatory: new Map([['review', mandatory]]) });

let files = 0;
/** The start of a snippet with one part. Every snippet of a test has a slug of its own: a slug is used once in a project. */
const head = () => [`migration: 20260309-1400-review-helpful-${files}`, 'parts:', '  - add-helpful:', '      do: alter table review add column helpful integer'];

/** The URI of a snippet whose names are known: the state before it and the state behind it. */
function known(): string {
    const uri = `file:///testdata-${++files}/20260309-1400-review-helpful-${files}.migql.yaml`;
    services.migql.lsp.NamesOfParts.set(uri, {
        parts: [{ start: { line: 2, character: 2 }, end: { line: 3, character: 80 } }], before: [BEFORE],
        // Behind the snippet the stars may be empty, and the new column is mandatory.
        start: BEFORE, end: AFTER, startObjects: objects(['id', 'stars']), endObjects: objects(['id', 'helpful']),
    });
    return uri;
}

async function offered(...rows: string[]): Promise<CompletionItem[]> {
    let items: CompletionItem[] = [];
    const uri = known();
    await completion({
        text: lines(...head(), ...rows), index: 0, parseOptions: { documentUri: uri },
        assert: completions => { items = completions.items.filter(item => item.data === 'column'); },
    });
    return items;
}

async function shown(...rows: string[]): Promise<string[]> {
    const uri = known();
    const document = await parse(lines(...head(), ...rows), { documentUri: uri, validation: true });
    return (document.diagnostics ?? []).map(each => `${each.range.start.line + 1}:${each.range.start.character + 1} ${['', 'error', 'warning', 'information', 'hint'][each.severity ?? 0]}: ${each.message}`);
}

// M8.5-AC-06
describe('The columns of a row of test data', () => {
    test('in testdata completion offers the columns of the table as they are after the snippet, with their types', async () => {
        const items = await offered('testdata:', '  - table: review', '    fill: required', '    row: { <|> }');

        expect(items.map(item => `${item.label}: ${item.detail}`)).toEqual(['id: bigint', 'stars: integer', 'review_text: character varying(2000)', 'helpful: integer']);
    });

    test('in testdata-before completion offers them as they are before the snippet', async () => {
        const items = await offered('testdata-before:', '  - table: review', '    fill: required', '    row: { <|> }');

        expect(items.map(item => item.label)).toEqual(['id', 'stars', 'review_text']);
    });

    test('a column that the row has already is not offered again, in the long form of a row too', async () => {
        const items = await offered('testdata:', '  - table: review', '    fill: required', '    row:', '      stars: 5', '      <|>');

        expect(items.map(item => item.label)).toEqual(['id', 'review_text', 'helpful']);
    });

    test('a column that the table does not have at that point is an error at its name, with the names that are close', async () => {
        const all = await shown('testdata-before:', '  - table: review', '    fill: all', '    row: { stars: 5, helpful: 1 }',
            'testdata:', '  - table: review', '    fill: all', '    row: { stars: 5, helpfull: 1 }');

        expect(all.filter(line => line.includes(' error: '))).toEqual([
            '8:22 error: The table review has no column helpful before this snippet runs.',
            '12:22 error: The table review has no column helpfull after this snippet. Did you mean helpful?',
        ]);
    });

    test('a mandatory column without a default that the row leaves out is named in a hint: the proof fills it', async () => {
        // The hint stands at the dash of the row.
        expect(await shown('testdata:', '  - table: review', '    fill: required', '    row: { stars: 5 }')).toEqual([
            '6:3 hint: The row gives no value for id and helpful, which are mandatory and have no default. The proof fills them.',
        ]);
        expect(await shown('testdata-before:', '  - table: review', '    fill: required', '    row: { id: 7 }')).toEqual([
            '6:3 hint: The row gives no value for stars, which is mandatory and has no default. The proof fills it.',
        ]);
        expect(await shown('testdata-before:', '  - table: review', '    fill: all', '    row: { id: 7, stars: 5 }')).toEqual([]);
    });

    test('a table that is not there at that point gets no finding of this kind, and without names nothing is checked', async () => {
        expect(await shown('testdata:', '  - table: no_such_table', '    fill: all', '    row: { stars: 5 }')).toEqual([]);
        files++;
        const document = await parse(lines(...head(), 'testdata:', '  - table: review', '    fill: all', '    row: { nothing_like_it: 5 }'),
            { documentUri: `file:///testdata-${files}/20260309-1400-review-helpful-${files}.migql.yaml`, validation: true });
        expect((document.diagnostics ?? []).map(each => each.message).filter(message => /has no column|gives no value/.test(message))).toEqual([]);
    });
});
