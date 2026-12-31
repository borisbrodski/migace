import { describe, expect, test } from 'vitest';
import type { SchemaModel } from '@openbrod/migace-core';
import { droppedColumns, lostValuesText, probeRowsBehind } from '../src/values-between-the-phases.js';

const model = (tables: Record<string, string[]>) => ({ tables: Object.entries(tables).map(([name, columns]) => ({ name, columns: columns.map(column => ({ name: column })) })) }) as unknown as SchemaModel;

// M7.35-AC-01
describe('The columns that an upgrade drops', () => {
    test('are those that the release has and schema/ has not: of a table that stays, and every column of a table that goes', () => {
        expect(droppedColumns(model({ orders: ['id', 'ship_by', 'status'], note: ['id', 'text'], book: ['id'] }), model({ orders: ['id', 'status', 'carrier'], book: ['id'] }))).toEqual([
            { table: 'orders', column: 'ship_by' }, { table: 'note', column: 'id' }, { table: 'note', column: 'text' },
        ]);
        expect(droppedColumns(model({ orders: ['id'] }), model({ orders: ['id'], shipment: ['order_id'] }))).toEqual([]);
    });
});

describe('The finding of a walk about a value that the older version writes between the phases', () => {
    const PAGES = '  The pages: https://migace.openbrod.org/docs/moving-columns/ and https://migace.openbrod.org/docs/zero-downtime/';

    test('names the column, the part that carried its values and where they arrived, says what did not arrive, why, and the two ways', () => {
        expect(lostValuesText([{ table: 'orders', column: 'ship_by', part: '20270111-0900-shipment, part shipment-copy-ship-by', arrived: ['shipment.ship_by'], missing: ['added', 'changed'] }], '1.2.1')).toEqual([
            '✗ orders.ship_by: 20270111-0900-shipment, part shipment-copy-ship-by carries the values of this column to shipment.ship_by, and the upgrade drops the column.',
            '  The value of a row that was there before the phase start arrived. Of what an application of the release 1.2.1 wrote after the phase start, these did not: the value of a row that it added, the value that it changed in a row.',
            '  Instances of the release 1.2.1 run between the two phases and still write this column. A part that reads it once in the phase start does not see what they write afterwards.',
            '  Read the column once more in the phase finish, before it goes, where the new version does not change what was copied; otherwise a trigger of schema/ has to keep both places the same between the phases.',
            PAGES,
        ]);
    });

    test('says one thing where one thing is missing, names several places, and says so where no part of a phase was the first to carry the value', () => {
        const lines = lostValuesText([
            { table: 'orders', column: 'ship_by', arrived: ['shipment.note', 'shipment.ship_by'], missing: ['changed'] },
            { table: 'book', column: 'stock', part: '20270112-0900-stock, part copy', arrived: ['stock.amount'], missing: ['added'] },
        ], '1.3.0');
        expect(lines[0]).toBe('✗ orders.ship_by: the upgrade carries the values of this column to shipment.note and shipment.ship_by, and drops the column.');
        expect(lines[1]).toBe('  The value of a row that was there before the phase start arrived. Of what an application of the release 1.3.0 wrote after the phase start, this did not: the value that it changed in a row.');
        expect(lines[2]).toBe('✗ book.stock: 20270112-0900-stock, part copy carries the values of this column to stock.amount, and the upgrade drops the column.');
        expect(lines[3]).toContain('this did not: the value of a row that it added.');
        // What to do is said once, behind the last column.
        expect(lines.slice(4)).toHaveLength(3);
        expect(lines.at(-1)).toBe(PAGES);
    });
});

describe('The note below a part of a walk that failed in a table into which the proof wrote its own rows', () => {
    test('names the tables that the failure names, and is nothing where it names none of them', () => {
        const failure = { label: 'x, part copy', statement: 'insert into shipment (order_id, ship_by) select id, ship_by from orders', message: 'new row for relation "shipment" violates check constraint "ck_soon"' };
        expect(probeRowsBehind(failure, ['book', 'orders'])).toEqual([
            'note: for each column that this upgrade drops, the proof wrote rows of its own into the table, with a value that occurs nowhere else: a far day, a large number, a word like mgp000z. '
            + 'The statement names orders. If it failed at such a row, the part reads a column that goes, and a rule of the place where it writes refuses the value.',
        ]);
        expect(probeRowsBehind({ ...failure, statement: 'update book_orders set a = 1', message: 'division by zero' }, ['book', 'orders'])).toEqual([]);
    });
});
