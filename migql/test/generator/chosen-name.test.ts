import { describe, expect, test } from 'vitest';
import { chosenName } from '../../generators/postgresql/chosen-name.js';

describe('The name that PostgreSQL chooses for an index or a constraint without one', () => {
    test('is the table, the columns and a label', () => {
        expect(chosenName('shop_book', ['note', 'name', 'id'], 'idx')).toBe('shop_book_note_name_id_idx');
        expect(chosenName('shop_book', ['name'], 'key')).toBe('shop_book_name_key');
        expect(chosenName('shop_book', ['name'], 'check')).toBe('shop_book_name_check');
    });

    test('of a primary key is the table and its label, without the columns', () => {
        expect(chosenName('shop_book', ['id', 'name'], 'pkey')).toBe('shop_book_pkey');
    });

    test('is shortened to 63 characters as PostgreSQL shortens it: the longer of the two names loses first', () => {
        const table = 'shop_book_with_a_name_of_forty_characters';
        const column = 'a_column_with_thirty_two_letters';

        expect(chosenName(table, [column], 'idx')).toBe('shop_book_with_a_name_of_fort_a_column_with_thirty_two_lett_idx');
        expect(chosenName(table, ['note', column, 'größe'], 'idx')).toBe('shop_book_with_a_name_of_fort_note_a_column_with_thirty_two_idx');
        expect(chosenName(`${table}_and_twenty_three_more_letters`, [], 'pkey')).toBe('shop_book_with_a_name_of_forty_characters_and_twenty_three_pkey');
    });
});
