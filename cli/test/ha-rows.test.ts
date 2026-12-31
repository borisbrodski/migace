import { describe, expect, test } from 'vitest';
import type { PlanSnippet, SchemaModel, Table } from '@openbrod/migace-core';
import { writtenByTheNewVersion } from '../src/ha-proof.js';

const table = (name: string, columns: Array<[name: string, nullable: boolean]>): Table => ({
    name, columns: columns.map(([column, nullable]) => ({ name: column, type: 'bigint', nullable })), uniques: [], foreignKeys: [], checks: [], indexes: [], triggers: [],
});
const SCHEMA = { tables: [table('book', [['id', false], ['title', false], ['in_stock', false], ['publisher_id', true]])] } as unknown as SchemaModel;
const snippet = (uid: string) => ({ uid, name: `20260302-0900-${uid}` }) as PlanSnippet;

// M7.32-AC-20: between the phases a walk writes the test rows of the later snippets as the new version writes them.
describe('The columns that a row of a walk gets a value for', () => {
    const [early, late, unknown] = [snippet('early'), snippet('late'), snippet('unknown')];
    // The early snippet ran before the column of the publisher came, and before stock got its new name.
    const had = new Map([[early.uid, new Set(['book.id', 'book.title', 'book.stock'])], [late.uid, new Set(['book.id', 'book.title', 'book.in_stock', 'book.publisher_id'])]]);
    const knows = writtenByTheNewVersion(SCHEMA, had);

    test('are those of schema/: a column that only the older version has gets none', () => {
        expect(knows('book', 'stock', late)).toBe(false);
        expect(knows('book', 'title', late)).toBe(true);
    });

    test('a column that a later snippet added is left empty in the row of an earlier one, where it may be empty: fill: all means the columns of the snippet', () => {
        expect(knows('book', 'publisher_id', early)).toBe(false);
        expect(knows('book', 'publisher_id', late)).toBe(true);
    });

    test('a column that takes no empty value gets one in every row, also where the snippet of the row did not have it: a column with a new name', () => {
        expect(knows('book', 'in_stock', early)).toBe(true);
    });

    test('a snippet of which nothing is known is written with every column of schema/, and a table that schema/ does not have is left to the database', () => {
        expect(knows('book', 'publisher_id', unknown)).toBe(true);
        expect(knows('shelf', 'anything', early)).toBe(true);
    });
});
