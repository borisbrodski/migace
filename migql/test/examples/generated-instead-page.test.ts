import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { GENERATED_INSTEAD, GENERATED_INSTEAD_PAGE } from '../../src/constructs/generated-instead.js';

// M7.17-AC-16: the texts are in one place, and the page has the same words
describe('What the author is told about a part that is generated in another form', () => {
    const page = fs.readFileSync(fileURLToPath(new URL('../../../website/src/pages/docs/zero-downtime.md', import.meta.url)), 'utf8');

    test('is, for every such operation, one or two sentences that the page of the documentation has word for word', () => {
        for (const text of Object.values(GENERATED_INSTEAD)) {
            expect(text).toMatch(/^In a project with rolling upgrades /);
            expect(page).toContain(text.replace(/"/g, '`'));
        }
    });

    test('names the place of the page where they stand: the page gives a heading its words in small letters with hyphens', () => {
        expect('## What MIG-Ace generates instead'.slice(3).toLowerCase().replace(/ /g, '-')).toBe(GENERATED_INSTEAD_PAGE.split('#')[1]);
        expect(page).toContain('\n## What MIG-Ace generates instead\n');
    });
});
