import { describe, expect, test } from 'vitest';
import type { Table } from '@openbrod/migace-core';
import { plainColumns, questionFor, rowsOf, SYSTEM } from '../src/llm-rows.js';

const BOOK: Table = {
    name: 'book', comment: 'A book of the shop',
    columns: [
        { name: 'id', type: 'bigint', nullable: false },
        { name: 'title', type: 'character varying', typeDetails: '200', nullable: false, comment: 'As printed on the cover' },
        { name: 'author_id', type: 'bigint', nullable: true },
        { name: 'price_cents', type: 'integer', nullable: false },
        { name: 'subtitle', type: 'text', nullable: true },
        { name: 'price_eur', type: 'numeric', typeDetails: '10,2', nullable: true },
    ],
    primaryKey: { name: 'book_pkey', columns: ['id'] },
    uniques: [],
    foreignKeys: [{ name: 'fk_book_author', columns: ['author_id'], target: 'author', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'no action' }],
    checks: [{ name: 'ck_book_price', expression: 'CHECK ((price_cents >= 0))' }],
    indexes: [], triggers: [],
};

// M5.4-AC-07
describe('The plain columns of a table', () => {
    test('are no part of the primary key, no part of a foreign key, and not computed by the database', () => {
        expect(plainColumns(BOOK, new Set(['book.price_eur'])).map(column => column.name)).toEqual(['title', 'price_cents', 'subtitle']);
    });

    test('of a table without a primary key are all columns outside its foreign keys', () => {
        expect(plainColumns({ ...BOOK, primaryKey: undefined }, new Set(['book.price_eur'])).map(column => column.name)).toEqual(['id', 'title', 'price_cents', 'subtitle']);
    });
});

// M5.4-AC-06, M5.4-AC-08
describe('The question for a table', () => {
    test('names the table, its comment, its plain columns with their facts, the tables it references, and the number of rows', () => {
        expect(questionFor(BOOK, new Set(['book.price_eur']), 5)).toBe([
            'Table: book',
            'Comment: A book of the shop',
            'Columns:',
            '- title: character varying(200), not empty. As printed on the cover',
            '- price_cents: integer, not empty',
            '- subtitle: text, may be empty',
            'Checks: CHECK ((price_cents >= 0))',
            'It references: author',
            'Write 5 rows as a JSON array of objects with exactly these keys: title, price_cents, subtitle.',
        ].join('\n'));
        expect(SYSTEM).toMatch(/^You write test rows for a database\./);
    });
});

// M5.4-AC-10, M5.4-AC-11
describe('An answer', () => {
    const plain = plainColumns(BOOK, new Set());

    test('gives the objects of the first JSON array, also in a fenced block with text around it; a key of no plain column is ignored', () => {
        const answer = 'Here are the rows:\n```json\n[{"title": "Emma", "price_cents": 1290, "colour": "red"}, {"title": "Persuasion"}]\n```\nEnjoy [not this].';

        expect(rowsOf(answer, plain)).toEqual({ rows: [{ title: 'Emma', price_cents: 1290 }, { title: 'Persuasion' }], ignored: ['colour'] });
    });

    test('without a JSON array is an error', () => {
        expect(() => rowsOf('I cannot help with that.', plain)).toThrow('The answer has no JSON array.');
        expect(() => rowsOf('[1, 2', plain)).toThrow('The answer has no JSON array.');
    });

    test('an element that is no object is left out', () => {
        expect(rowsOf('[{"title": "Emma"}, 3, "x", null]', plain).rows).toEqual([{ title: 'Emma' }]);
    });
});
