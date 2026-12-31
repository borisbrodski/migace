import { describe, expect, test } from 'vitest';
import type { ForeignKey, Table } from '@openbrod/migace-core';
import { generatedRows } from '../src/generated-rows.js';
import { column, CUSTOMER, model, table } from './make/models.js';

const key = (columns: string[], target: string, targetColumns = ['id']): ForeignKey => ({ name: `fk_${columns.join('_')}`, columns, target, targetColumns, onUpdate: 'no action', onDelete: 'no action' });
const mandatory = (name: string) => column(name, 'bigint', undefined, { nullable: false });
const PROFILE = table('customer_profile', [mandatory('customer_id'), column('about', 'text')],
    { primaryKey: { name: 'customer_profile_pkey', columns: ['customer_id'] }, foreignKeys: [key(['customer_id'], 'customer')] });
const rowsOf = (...tables: Table[]) => {
    const generated = generatedRows(model([CUSTOMER, ...tables]));
    return 'ring' in generated ? [] : generated.rows;
};

describe('The rows that every table of a baseline gets', () => {
    test('are a full and a minimal row, and only a full one for a table without a column that may be empty', () => {
        const stock = table('stock', [mandatory('id')], { primaryKey: { name: 'stock_pkey', columns: ['id'] } });

        expect(rowsOf(stock)).toEqual([
            { table: 'customer', fill: 'all', values: {} }, { table: 'customer', fill: 'required', values: {} }, { table: 'stock', fill: 'all', values: {} },
        ]);
    });

    // M7.28-AC-05: found with the round trip of mig make on a table that exists.
    test('the second row of a table whose key is a foreign key gets a row of the parent of its own: the first row takes the first row of the parent', () => {
        expect(rowsOf(PROFILE).slice(2)).toEqual([
            { table: 'customer_profile', fill: 'all', values: {} },
            { table: 'customer', fill: 'required', name: 'customer_1', values: {} },
            { table: 'customer_profile', fill: 'required', values: { customer_id: { row: 'customer_1', column: 'id' } } },
        ]);
    });

    test('a parent whose own key is a foreign key gets a row of its parent first, for every row that is not its first', () => {
        const note = table('profile_note', [mandatory('profile_id'), column('note', 'text')], { primaryKey: { name: 'profile_note_pkey', columns: ['profile_id'] }, foreignKeys: [key(['profile_id'], 'customer_profile', ['customer_id'])] });

        expect(rowsOf(PROFILE, note).slice(5).map(row => `${row.table} ${row.fill}${row.name ? ` as ${row.name}` : ''} ${JSON.stringify(row.values)}`)).toEqual([
            'profile_note all {}',
            'customer required as customer_2 {}',
            'customer_profile required as customer_profile_1 {"customer_id":{"row":"customer_2","column":"id"}}',
            'profile_note required {"profile_id":{"row":"customer_profile_1","column":"customer_id"}}',
        ]);
    });

    test('a table with a mandatory unique foreign key and no column that may be empty has one row, and needs no other', () => {
        const card = table('loyalty_card', [mandatory('id'), mandatory('customer_id')], { primaryKey: { name: 'loyalty_card_pkey', columns: ['id'] }, uniques: [{ name: 'uq', columns: ['customer_id'] }], foreignKeys: [key(['customer_id'], 'customer')] });

        expect(rowsOf(card).slice(2)).toEqual([{ table: 'loyalty_card', fill: 'all', values: {} }]);
    });
});
