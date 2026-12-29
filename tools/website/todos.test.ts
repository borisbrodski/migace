import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { TODO } from '../../cli/src/make/todos.js';

const page = () => fs.readFileSync(fileURLToPath(new URL('../../website/src/pages/docs/generated-snippets.md', import.meta.url)), 'utf8');
/** The rows of the table of the kinds: the words that a todo starts with, in code, what `mig make` met, and what to do. */
const rows = () => [...page().matchAll(/^\| `([^`]+?)(?: …)?` \| (.+) \| (.+) \|$/gm)].map(([, starts, , advice]) => ({ starts, advice }));

// M7.25-AC-06
describe('The kinds of todo on the page of generated snippets', () => {
    test('are those that mig make writes, each by the words that it starts with', () => {
        expect(rows().map(row => row.starts).sort()).toEqual(Object.values(TODO).map(kind => kind.starts).sort());
    });

    test('each say what to do, in a sentence', () => {
        for (const row of rows()) {
            expect(row.advice, row.starts).toMatch(/^[A-Z].{30,}\.$/);
        }
    });
});
