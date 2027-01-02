import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { linkedFiles, numberProblems, questionNumbers } from './vault.mjs';

const VAULT = fileURLToPath(new URL('../../MIG-Ace-vault', import.meta.url));

function notes(folder = ''): string[] {
    return fs.readdirSync(path.join(VAULT, folder), { withFileTypes: true }).flatMap(entry => {
        const file = folder === '' ? entry.name : `${folder}/${entry.name}`;
        return entry.isDirectory() ? (entry.name.startsWith('.') ? [] : notes(file)) : entry.name.endsWith('.md') ? [file] : [];
    });
}

// M7.23-AC-01: the checks that a push of the vault alone runs.
describe('The links of a note', () => {
    test('are the files that it names, without the place in them', () => {
        expect(linkedFiles('See [the spec](../specs/m1.md#goal), [the list](questions.md) and [a picture](attachments/a%20b.png "title").'))
            .toEqual(['../specs/m1.md', 'questions.md', 'attachments/a b.png']);
    });

    test('are not the links to the web, to a page of the website, to a place of the same note, or what stands in code', () => {
        expect(linkedFiles('[web](https://example.org/a.md) [page](/docs/host/) [mail](mailto:a@example.org) [here](#goal) `[code](no.md)`\n```md\n[block](no.md)\n```\n[real](yes.md)')).toEqual(['yes.md']);
    });

    test('of the vault all lead to a file that exists', () => {
        const broken = notes().flatMap(note => linkedFiles(fs.readFileSync(path.join(VAULT, note), 'utf8'))
            .filter(target => !fs.existsSync(path.resolve(VAULT, path.dirname(note), target))).map(target => `${note}: ${target}`));

        expect(broken).toEqual([]);
        // It reads every note of the vault: a slow computer of the workflow needs more than the five seconds of a test.
    }, 120_000);
});

describe('The numbers of the questions', () => {
    test('are those of the numbered list, in the order of the file', () => {
        expect(questionNumbers('# Questions\n\n1. First. See 3. below\n2. *Closed:* yes.\n   4. no question\n3. **Third?**\n')).toEqual([1, 2, 3]);
    });

    test('must each stand once, and none behind a larger one', () => {
        expect(numberProblems([1, 2, 3, 5])).toEqual([]);
        expect(numberProblems([1, 2, 2, 3])).toEqual(['the number 2 stands twice']);
        expect(numberProblems([1, 3, 2])).toEqual(['the number 2 stands behind 3']);
    });

    test('of the list of open questions are in order', () => {
        const numbers = questionNumbers(fs.readFileSync(path.join(VAULT, 'questions/open-questions.md'), 'utf8'));

        expect(numbers.length).toBeGreaterThan(100);
        expect(numberProblems(numbers)).toEqual([]);
    });
});
