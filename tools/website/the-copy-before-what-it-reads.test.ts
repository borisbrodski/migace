import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

// M7.40-AC-07
describe('The place of the todo that proposes a copy, on the page of moving columns', () => {
    test('the page says that the todo stands at the first part that takes away what the copy reads', () => {
        const page = docsPages().find(each => each.url === '/docs/moving-columns/')?.text ?? '';

        expect(page).toContain('The `todo` stands at the first part that takes away something that the proposed copy reads.');
        expect(page).toContain('Where a table is taken into the table that refers to it, that is the part which drops the reference, and the drop of the table follows it.');
    });
});
