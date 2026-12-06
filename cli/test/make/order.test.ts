import { describe, expect, test } from 'vitest';
import { snippetsOf } from '../../src/make/order.js';
import type { GeneratedPart } from '../../src/make/parts.js';

/** A part that only has what the order looks at. */
const part = (owner: string, partName: string, provides: string[] = [], requires: string[] = []): GeneratedPart =>
    ({ owner, name: partName, sign: '+', summary: '', kind: '', objects: [], doc: '', body: { do: '' }, provides, requires });

const names = (snippets: ReturnType<typeof snippetsOf>) => snippets.map(snippet => [snippet.name, snippet.parts.map(each => each.name)]);

// M6.1-AC-27
describe('The order of the parts', () => {
    test('puts every part after what it needs, and keeps the order of the changes otherwise', () => {
        const parts = [
            part('orders', 'orders-add-fk', [], ['table:orders', 'table:order_status', 'column:orders.status_id']),
            part('orders', 'orders-add-column-status-id', ['column:orders.status_id'], ['table:orders']),
            part('order_status', 'order-status-create-table', ['table:order_status']),
            part('orders', 'orders-set-not-null', [], ['filled:orders.status_id']),
            part('orders', 'orders-fill', ['filled:orders.status_id'], ['column:orders.status_id']),
        ];

        expect(names(snippetsOf(parts, { single: true }))).toEqual([['orders', [
            'orders-add-column-status-id', 'order-status-create-table', 'orders-add-fk', 'orders-fill', 'orders-set-not-null',
        ]]]);
    });

    test('drops a foreign key, and a table that points to another, before the table it points to', () => {
        const parts = [
            part('book', 'book-drop-table', [], ['gone-references:book']),
            part('review', 'review-drop-fk', ['gone-references:book']),
            part('author', 'author-drop-table', [], ['gone-references:author']),
            part('book_author', 'book-author-drop-table', ['gone-references:author', 'gone-references:book']),
        ];

        expect(names(snippetsOf(parts, { single: true }))[0][1]).toEqual(['review-drop-fk', 'book-author-drop-table', 'book-drop-table', 'author-drop-table']);
    });

    test('keeps the order of the changes where two parts need each other, and no part is lost', () => {
        const parts = [part('a', 'a-1', ['x'], ['y']), part('a', 'a-2', ['y'], ['x']), part('a', 'a-3', [], ['x'])];

        expect(names(snippetsOf(parts, { single: true }))[0][1]).toEqual(['a-1', 'a-2', 'a-3']);
        // a-1 needs what a-2 provides only later, so it cannot join an earlier snippet of its table.
        expect(names(snippetsOf([part('a', 'a-0'), part('b', 'b-0'), ...parts], {}))).toEqual([['a', ['a-0']], ['b', ['b-0']], ['a-2', ['a-1', 'a-2', 'a-3']]]);
    });

    test('of no change is no snippet', () => {
        expect(snippetsOf([], { single: true })).toEqual([]);
        expect(snippetsOf([], { name: 'x' })).toEqual([]);
        expect(snippetsOf([], {})).toEqual([]);
    });
});

// M6.1-AC-25, M6.1-AC-26, M6.1-AC-27
describe('The snippets of the parts', () => {
    const parts = [
        part('order_status', 'order-status-create-table', ['table:order_status']),
        part('orders', 'orders-add-column-status-id', ['column:orders.status_id'], ['table:orders']),
        part('orders', 'orders-add-fk', [], ['table:order_status', 'column:orders.status_id']),
    ];

    test('are one per table without a name, named after the table, in the order of what they need', () => {
        expect(names(snippetsOf([parts[1], parts[2], parts[0]], {}))).toEqual([
            ['orders', ['orders-add-column-status-id']],
            ['order-status', ['order-status-create-table']],
            // The foreign key needs both tables, so it comes after both.
            ['orders-2', ['orders-add-fk']],
        ]);
        expect(names(snippetsOf(parts, {}))).toEqual([['order-status', ['order-status-create-table']], ['orders', ['orders-add-column-status-id', 'orders-add-fk']]]);
    });

    test('are one, named after the first table, with --single-snippet, or one with the name of the author', () => {
        expect(names(snippetsOf(parts, { single: true }))).toEqual([['order-status', ['order-status-create-table', 'orders-add-column-status-id', 'orders-add-fk']]]);
        expect(names(snippetsOf(parts, { name: 'order-status-table' }))).toEqual([['order-status-table', ['order-status-create-table', 'orders-add-column-status-id', 'orders-add-fk']]]);
    });

    test('a part joins an earlier snippet of its table when what it needs is there already', () => {
        const parts = [
            part('orders', 'orders-add-column-note', ['column:orders.note']),
            part('customer', 'customer-add-column-level', ['column:customer.level']),
            part('orders', 'orders-add-ix-note', [], ['table:orders', 'column:orders.note']),
        ];

        expect(names(snippetsOf(parts, {}))).toEqual([['orders', ['orders-add-column-note', 'orders-add-ix-note']], ['customer', ['customer-add-column-level']]]);
    });

    test('a cycle of foreign keys: each foreign key after both tables', () => {
        const cycle = [
            part('a', 'a-create-table', ['table:a']),
            part('a', 'a-add-fk-b', [], ['table:a', 'table:b']),
            part('b', 'b-create-table', ['table:b']),
            part('b', 'b-add-fk-a', [], ['table:b', 'table:a']),
        ];

        expect(names(snippetsOf(cycle, {}))).toEqual([['a', ['a-create-table']], ['b', ['b-create-table', 'b-add-fk-a']], ['a-2', ['a-add-fk-b']]]);
    });
});
