import { describe, expect, test } from 'vitest';
import { closeNames } from '../src/index.js';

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
        expect(closeNames('ip', ['id', 'by', 'no'])).toEqual([]);
        expect(closeNames('nte', ['note', 'id'])).toEqual(['note']);
    });

    test('at most three are named, and capital letters do not count', () => {
        expect(closeNames('col', ['col_1', 'col_2', 'col_3', 'col_4'])).toEqual(['col_1', 'col_2', 'col_3']);
        expect(closeNames('STATUS_ID', COLUMNS)).toEqual(['status_id', 'status']);
    });
});
