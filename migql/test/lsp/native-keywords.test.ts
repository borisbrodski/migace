import { describe, expect, test } from 'vitest';
import { nativeKeywords } from '../../src/lsp/native-keywords.js';

const after = (text: string) => nativeKeywords('postgresql', text);

// M7.25-AC-09: keywords in native SQL, from what the grammar of the database allows at the place.
describe('The keywords that may follow in native SQL', () => {
    test('at the start of a statement are the words that start one', async () => {
        const offered = await after('');

        expect(offered).toEqual(expect.arrayContaining(['alter', 'create', 'delete', 'do', 'drop', 'insert', 'select', 'update', 'with']));
        expect(offered).not.toContain('where');
        expect(offered).not.toContain('index');
        expect(await after('   \n  ')).toEqual(offered);
    });

    test('behind the first word of a statement are the words that the statement goes on with', async () => {
        expect(await after('create ')).toEqual(expect.arrayContaining(['index', 'table', 'sequence', 'unique']));
        expect(await after('create ')).not.toContain('select');
        expect(await after('drop ')).toEqual(expect.arrayContaining(['index', 'table']));
    });

    test('behind a complete piece are the words that can follow it', async () => {
        expect(await after('alter table orders ')).toEqual(expect.arrayContaining(['add', 'alter', 'drop', 'rename']));
        expect(await after('delete from orders where id = 1 ')).toEqual(expect.arrayContaining(['and', 'or', 'returning']));
        // The list is loose: the tables of the parser merge places that look alike. It still leaves out what cannot follow.
        expect(await after('alter table orders ')).not.toContain('from');
        expect(await after('alter table orders ')).not.toContain('index');
    });

    test('are sorted, each once, in small letters', async () => {
        // Behind "drop" the grammar names its words in another order than the alphabet.
        const offered = await after('drop ');

        expect(offered).toEqual([...new Set(offered)].sort());
        expect(offered.every(word => /^[a-z_]+$/.test(word))).toBe(true);
    });

    test('are none where the text before the place does not parse: the grammar knows nothing there', async () => {
        // An unfinished piece: the reading has lost its place, or put in a word that is not there.
        expect(await after('select id from ')).toEqual([]);
        expect(await after('update orders set total_cents = 1 where ')).toEqual([]);
        expect(await after('alter table orders add column note text not ')).toEqual([]);
        // A mistake before the place.
        expect(await after('select id form orders ')).toEqual([]);
        expect(await after("update orders set note = 'unfinished ")).toEqual([]);
    });

    test('are none for a database that has no grammar here', async () => {
        expect(await nativeKeywords('oracle', 'alter table orders ')).toEqual([]);
    });
});
