import { describe, expect, test } from 'vitest';
import { scriptWith } from './support.js';

/** The lines of the script from the first line that contains the text, and the given number of lines after it. */
function linesFrom(script: string, text: string, count: number): string[] {
    const lines = script.split('\n');
    const start = lines.findIndex(line => line.includes(text));
    expect(start).toBeGreaterThan(-1);
    return lines.slice(start, start + count);
}

// M5.6-AC-05
describe('The descriptions in the script', () => {
    test('stand before the first statement of the snippet and of each part: the name, then the doc, one comment line per line', async () => {
        const script = await scriptWith({
            '20260302-0900-a': ['doc: |', '  Adds the note of an order.', '  Old orders keep no note.', 'parts:',
                '  - add-note:', '      doc: Adds the column; takes a short lock on orders.', '      do: alter table customer add column note text',
                '  - fill:', '      do: update customer set note = \'\''],
        });

        expect(linesFrom(script, '-- snippet 20260302-0900-a', 4)).toEqual([
            '-- snippet 20260302-0900-a',
            '--   Adds the note of an order.',
            '--   Old orders keep no note.',
            expect.stringMatching(/^select pg_temp\.migace_known\('UID1'/),
        ]);
        expect(linesFrom(script, '-- part add-note', 3)).toEqual([
            '-- part add-note',
            '--   Adds the column; takes a short lock on orders.',
            expect.stringMatching(/^select pg_temp\.migace_begin\('UID1', '20260302-0900-a', 'add-note'/),
        ]);
        expect(linesFrom(script, '-- part fill', 2)).toEqual([
            '-- part fill',
            expect.stringMatching(/^select pg_temp\.migace_begin\('UID1', '20260302-0900-a', 'fill'/),
        ]);
    });

    test('come once for each snippet and part, right after the marker of its first statement', async () => {
        const script = await scriptWith({
            '20260302-0900-a': ['parts:', '  - p:', '      do: alter table customer add column a integer', '  - q:', '      retired: Not needed.', '      do: delete from customer'],
            '20260303-0900-b': ['retired: Replaced.', 'parts:', '  - r:', '      do: delete from customer'],
        });
        const lines = script.split('\n');
        const comments = lines.map((line, index) => [line, lines[index - 1]]).filter(([line]) => /^-- (snippet|part) /.test(line));

        expect(comments.map(([line]) => line)).toEqual(['-- snippet 20260302-0900-a', '-- part p', '-- part q', '-- snippet 20260303-0900-b']);
        expect(comments.every(([, before]) => before.startsWith('-- @migace statement'))).toBe(true);
    });
});
