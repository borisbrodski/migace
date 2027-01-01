import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

const page = () => docsPages().find(each => each.url === '/docs/generated-snippets/')?.text ?? '';

// M7.40-AC-02, M7.40-AC-03
describe('The candidates of a rename, on the page of generated snippets', () => {
    test('the page says what makes a column and a table a candidate, and that a rename with one more change is one', () => {
        const section = page().slice(page().indexOf('**A column that may have been renamed:**'), page().indexOf('**A test row that a check constraint refuses.**'));

        expect(section).toContain('A column that goes and a column that comes in one table are asked about when their types are of one family');
        expect(section).toContain('texts, whole numbers, numbers with a point, dates and times');
        expect(section).toContain('A table that goes and a table that comes are asked about when their names are equal without underscores and capitals, or when most of their columns fit each other');
        expect(section).toContain('The rename comes first, and what else changed follows as parts of their own');
    });

    test('the rows of the two todos say the same', () => {
        expect(page()).toContain('| `Decide whether the table …` | One table is gone and another one is new, and their names or most of their columns fit: a rename, or a drop and a create. |');
        expect(page()).toContain('| `Decide whether …` | One column of a table is gone and another one with a type of the same family is new: a rename, or a drop and an add. |');
    });
});
