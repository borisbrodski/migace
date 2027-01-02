import { describe, expect, test } from 'vitest';
import type { Column, Domain, ForeignKey, SchemaModel, Table } from '../src/index.js';
import { connected, insertOrder, type Referring, referringTables, ringsOf, ringText } from '../src/index.js';

/** Tables written as `a: b, c?`: a points to b, and to c with a foreign key that can wait. */
function tables(...lines: string[]): Referring[] {
    return lines.map(line => {
        const [name, targets] = line.split(':').map(each => each.trim());
        return { name, references: (targets ?? '').split(',').map(each => each.trim()).filter(each => each !== '').map(each => {
            const target = each.replace('?', '');
            return { name: `fk_${name}_${target}`, target, waits: each.endsWith('?') };
        }) };
    });
}

// M6.4-AC-14
describe('The rings of foreign keys', () => {
    test('are the tables that reach each other, in the order of the tables; a table that points to itself is one', () => {
        expect(ringsOf(tables('a: b', 'b: c', 'c: a', 'd: a', 'e: e', 'f:'))).toEqual([['a', 'b', 'c'], ['e']]);
    });

    test('two rings with a way from one to the other stay two; two rings with a common table are one', () => {
        expect(ringsOf(tables('a: b', 'b: a, c', 'c: d', 'd: c'))).toEqual([['a', 'b'], ['c', 'd']]);
        expect(ringsOf(tables('a: b', 'b: a, c', 'c: b'))).toEqual([['a', 'b', 'c']]);
    });

    test('a foreign key to a table that is not there counts for nothing', () => {
        expect(ringsOf(tables('a: gone'))).toEqual([]);
    });

    test('are found for anything that needs each other', () => {
        expect(connected([new Set([1]), new Set([0]), new Set([0])])).toEqual([[0, 1], [2]]);
    });
});

describe('The order in which tables get their rows', () => {
    test('is the given one, but every table stands after the tables that it points to, also with a foreign key that can wait', () => {
        expect(insertOrder(tables('review: book, customer', 'book: shelf?', 'customer:', 'shelf:', 'author:'))).toEqual({ tables: ['customer', 'shelf', 'book', 'review', 'author'] });
    });

    // M6.4-AC-15
    test('in a ring, only a foreign key that can wait points to a later table', () => {
        expect(insertOrder(tables('box: shelf', 'shelf: box?', 'label: box?'))).toEqual({ tables: ['shelf', 'box', 'label'] });
        expect(insertOrder(tables('a: b?', 'b: a?', 'aa: b?'))).toEqual({ tables: ['a', 'b', 'aa'] });
        expect(insertOrder(tables('category: category?'))).toEqual({ tables: ['category'] });
    });

    // Found by the tester on 2 January 2027: a tree whose root is its own parent. Such a row can be the first, because it refers to itself.
    test('a table whose foreign key to itself cannot wait has an order all the same: its first row is its own parent', () => {
        expect(insertOrder(tables('category: category'))).toEqual({ tables: ['category'] });
        expect(insertOrder(tables('item: category', 'category: category'))).toEqual({ tables: ['category', 'item'] });
    });

    // M6.4-AC-18
    test('does not exist for a ring in which no foreign key can wait: the tables and foreign keys of that ring', () => {
        expect(insertOrder(tables('a: b, d', 'b: a', 'c: a', 'd:'))).toEqual({ ring: { tables: ['a', 'b'], foreignKeys: ['fk_a_b', 'fk_b_a'] } });
        // The way over c can wait, the one between a and b cannot.
        expect(insertOrder(tables('a: b, c?', 'b: a', 'c: a'))).toEqual({ ring: { tables: ['a', 'b'], foreignKeys: ['fk_a_b', 'fk_b_a'] } });
    });

    // M6.4-AC-18
    test('is missed in a message that names them', () => {
        expect(ringText({ tables: ['a', 'b'], foreignKeys: ['fk_a_b', 'fk_b_a'] })).toBe('the tables a, b refer to each other with the foreign keys fk_a_b, fk_b_a, ' +
            'which can neither be empty nor be checked at the end of a transaction. No row can be the first. Let a column of one of them be empty, or make one deferrable');
        expect(ringText({ tables: ['a'], foreignKeys: ['fk_a_a'] })).toBe('the table a refers to itself with the foreign key fk_a_a, ' +
            'which can neither be empty nor be checked at the end of a transaction. No row can be the first. Let a column of it be empty, or make it deferrable');
    });
});

describe('The foreign keys of a model', () => {
    const column = (name: string, nullable: boolean, type = 'bigint'): Column => ({ name, type, nullable });
    const key = (name: string, columns: string[], more: Partial<ForeignKey> = {}): ForeignKey =>
        ({ name, columns, target: 'shop', targetColumns: columns, onUpdate: 'no action', onDelete: 'no action', ...more });
    const model = (table: Partial<Table>, domains: Domain[] = []): SchemaModel => ({
        tables: [{ name: 'book', columns: [], uniques: [], foreignKeys: [], checks: [], indexes: [], triggers: [], ...table }],
        sequences: [], views: [], materializedViews: [], routines: [], enums: [], domains, extensions: [],
    });

    test('can wait when one of their columns may be empty, or when they are deferrable', () => {
        const columns = [column('a', true), column('b', false)];
        const foreignKeys = [key('empty', ['a']), key('mandatory', ['b']), key('both', ['a', 'b']), key('later', ['b'], { deferrable: 'initially immediate' })];

        expect(referringTables(model({ columns, foreignKeys }))).toEqual([{ name: 'book', references: [
            { name: 'empty', target: 'shop', waits: true }, { name: 'mandatory', target: 'shop', waits: false },
            { name: 'both', target: 'shop', waits: true }, { name: 'later', target: 'shop', waits: true },
        ] }]);
    });

    test('cannot wait when the domain of the column takes no empty value', () => {
        const domain: Domain = { name: 'shop_key', type: 'bigint', nullable: false, checks: [] };

        expect(referringTables(model({ columns: [column('a', true, 'shop_key')], foreignKeys: [key('fk', ['a'])] }, [domain]))[0].references[0].waits).toBe(false);
    });
});
