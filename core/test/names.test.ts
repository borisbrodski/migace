import { describe, expect, test } from 'vitest';
import { closeNames, columnOf, type SchemaNames, tableOf, written } from '../src/index.js';

const NAMES: SchemaNames = new Map([
    ['orders', new Map([['id', 'bigint'], ['total_cents', 'bigint'], ['note', 'character varying(200)']])],
    ['Customer', new Map([['id', 'bigint'], ['price', 'numeric(12,2)']])],
]);

// M8.2-AC-03, M8.2-AC-04
describe('The names of a schema', () => {
    test('a table is found as SQL finds it: without quotes in small letters, with quotes as it is written', () => {
        expect(tableOf(NAMES, 'ORDERS')).toBe('orders');
        expect(tableOf(NAMES, 'orders')).toBe('orders');
        expect(tableOf(NAMES, '"orders"')).toBe('orders');
        expect(tableOf(NAMES, '"Customer"')).toBe('Customer');
        // Without quotes the database looks for "customer", which is another name than "Customer".
        expect(tableOf(NAMES, 'Customer')).toBeUndefined();
        expect(tableOf(NAMES, 'order_items')).toBeUndefined();
    });

    test('a column is found the same way, in its table, with its type', () => {
        expect(columnOf(NAMES, 'orders', 'NOTE')).toEqual({ name: 'note', type: 'character varying(200)' });
        expect(columnOf(NAMES, '"Customer"', 'price')).toEqual({ name: 'price', type: 'numeric(12,2)' });
        expect(columnOf(NAMES, 'orders', 'remark')).toBeUndefined();
        expect(columnOf(NAMES, 'nothing', 'id')).toBeUndefined();
    });

    test('a name as an author has to write it: in quotes where SQL would read it otherwise', () => {
        expect(written('orders')).toBe('orders');
        expect(written('Customer')).toBe('"Customer"');
        expect(written('order items')).toBe('"order items"');
        expect(written('2nd')).toBe('"2nd"');
    });
});

// M8.2-AC-03
describe('The names that are close to a wrong one', () => {
    const COLUMNS = ['ship_by', 'shipped_at', 'status', 'status_id', 'total_cents', 'id', 'created_at'];

    test('are those that differ by a slip of the hand, the nearest first', () => {
        expect(closeNames('shipby', COLUMNS)).toEqual(['ship_by']);
        // Two letters that changed places are one slip.
        expect(closeNames('statsu', COLUMNS)).toEqual(['status']);
        expect(closeNames('creatde_at', COLUMNS)).toEqual(['created_at']);
        expect(closeNames('total_cent', COLUMNS)).toEqual(['total_cents']);
    });

    test('and those that start with it or that it starts with', () => {
        expect(closeNames('ship', COLUMNS)).toEqual(['ship_by', 'shipped_at']);
        expect(closeNames('created_at_day', COLUMNS)).toEqual(['created_at']);
    });

    test('a name that is like none has none, and a short name is not close to every other short name', () => {
        expect(closeNames('weight', COLUMNS)).toEqual([]);
        expect(closeNames('ab', ['id', 'by', 'no'])).toEqual([]);
    });

    test('at most three are named, and capital letters do not count', () => {
        expect(closeNames('col', ['col_1', 'col_2', 'col_3', 'col_4'])).toEqual(['col_1', 'col_2', 'col_3']);
        expect(closeNames('STATUS_ID', COLUMNS)).toEqual(['status_id', 'status']);
    });
});
