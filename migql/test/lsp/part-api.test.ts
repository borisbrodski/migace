import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { expectCompletion, expectHover } from 'langium/test';
import { QUESTIONS } from '../../src/questions.js';
import { createMigql, lines } from '../support.js';

const { services } = createMigql();
const completion = expectCompletion(services.migql);
const hover = expectHover(services.migql);
const NAME = 'migration: 20260302-0900-x';
let count = 0;

async function items(text: string) {
    let found: import('vscode-languageserver').CompletionItem[] = [];
    await completion({
        text, index: 0,
        parseOptions: { documentUri: `file:///part-api-${++count}/20260302-0900-x.migql.yaml` },
        assert: completions => {
            found = completions.items;
        },
    });
    return found;
}

// M4.8-AC-21
describe('The questions of the part API in the editor', () => {
    test('are described as in the note Functions', () => {
        const note = fs.readFileSync(fileURLToPath(new URL('../../../MIG-Ace-vault/migql/functions.md', import.meta.url)), 'utf8');
        const rows = new Map([...note.matchAll(/^\| `([^`]+)` \| ([^|]+) \|/gm)].map(row => [row[1], row[2].trim()]));

        expect(QUESTIONS.map(question => [question.example, question.description]))
            .toEqual(QUESTIONS.map(question => [question.example, rows.get(question.example)]));
        expect(QUESTIONS).toHaveLength(8);
    });

    test('are offered where a condition starts, each with its form and its description', async () => {
        const offer = await items(lines(NAME, 'parts:', '  - p:', '      when: <|>', '      do: delete from t'));
        const questions = offer.filter(item => item.label.includes('…'));

        expect(questions.map(item => [item.label, item.detail])).toEqual(expect.arrayContaining(QUESTIONS.map(question => [question.form, question.description])));
        expect(questions.find(item => item.label === 'table … has rows')?.insertText).toBe('table ${1:table} has rows');
    });

    test('are not offered where a statement names a table', async () => {
        const offer = await items(lines(NAME, 'parts:', '  - p:', '      do: delete from <|>'));

        expect(offer.filter(item => item.label.includes('…'))).toEqual([]);
    });

    test.each([
        ['when: tab<|>le review has rows', 'table … has rows'],
        ['when: column book.isbn is not null<|>able', 'column … is nullable'],
        ['when: column book.price has ty<|>pe numeric(10, 2)', 'column … has type …'],
        ['when: seq<|>uence book_seq exists', 'sequence … exists'],
        ['when: constraint book.book_price_positive exi<|>sts', 'constraint … exists'],
        ['when: tab<|>le review exists', 'table … exists'],
    ])('show their description on hover: %s', async (condition, form) => {
        const question = QUESTIONS.find(each => each.form === form)!;
        await hover({
            text: lines(NAME, 'parts:', '  - p:', `      ${condition}`, '      do: delete from t'), index: 0,
            hover: `**${question.form}**\n\n${question.description}`,
            parseOptions: { documentUri: `file:///part-api-${++count}/20260302-0900-x.migql.yaml` },
        });
    });
});
