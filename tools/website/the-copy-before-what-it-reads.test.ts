import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

// M7.40-AC-07
describe('The place of the todo that proposes a copy, on the page of moving columns', () => {
    test('the page says that the todo stands at the first part that takes away what the copy reads', () => {
        const page = docsPages().find(each => each.url === '/docs/moving-columns/')?.text ?? '';

        expect(page).toContain('The `todo` stands at the first part that takes away something that the proposed copy reads.');
        expect(page).toContain('Where a table is taken into the table that refers to it, that is the part which drops the reference, and the drop of the table follows it.');
    });

    // M7.40-AC-06
    test('the page says what the todo adds where a table loses columns to several tables, and that the other columns go behind the copies', () => {
        const page = docsPages().find(each => each.url === '/docs/moving-columns/')?.text ?? '';

        expect(page).toContain('a copy of every row into each of them is hardly meant');
        expect(page).toContain('A column that leaves the table and moves nowhere goes in a part behind the copies');
        expect(page).toContain("insert into card (id, digits) select id, digits from payment where dtype = 'Card'");
    });
});
