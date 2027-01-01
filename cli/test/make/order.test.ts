import { describe, expect, test } from 'vitest';
import { inOrderOfNeeds, snippetsOf } from '../../src/make/order.js';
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

    // M7.40-AC-07: found by the tester on 1 January 2027, with a table that is taken into the one that refers to it.
    test('puts the todo of a copy at the first part that takes away a column which the copy reads', () => {
        const parts: GeneratedPart[] = [
            { ...part('address', 'address-drop-table', [], ['unreferenced:address']), dropsData: true, todo: 'Copy the rows first', copyReads: ['address.id', 'customer.home_id'], copiesTo: ['customer'] },
            { ...part('customer', 'customer-drop-column-note'), dropsData: true, drops: 'customer.note' },
            { ...part('customer', 'customer-drop-column-home-id', ['unreferenced:address']), dropsData: true, drops: 'customer.home_id' },
            part('customer', 'customer-add-column-street'),
        ];

        const [[, order]] = names(snippetsOf(parts, { single: true }));
        const written = snippetsOf(parts, { single: true })[0].parts;

        expect(order).toEqual(['customer-add-column-street', 'customer-drop-column-note', 'customer-drop-column-home-id', 'address-drop-table']);
        expect(written.map(each => each.todo)).toEqual([undefined, undefined, 'Copy the rows first', undefined]);
        // The tables of the copy stay one snippet by the part that had the todo.
        expect(written[3].copiesTo).toEqual(['customer']);
    });

    // M7.40-AC-06
    test('puts the removal of a column that moves nowhere behind the copies of its table, which may need it to choose the rows', () => {
        const parts: GeneratedPart[] = [
            { ...part('payment', 'payment-drop-column-dtype', [], ['copied:payment']), dropsData: true, drops: 'payment.dtype' },
            { ...part('payment', 'payment-drop-column-digits', ['copied:payment']), dropsData: true, drops: 'payment.digits', todo: 'Copy the rows first', copyReads: ['payment.id'], copiesTo: ['card'] },
            { ...part('payment', 'payment-drop-column-till', ['copied:payment']), dropsData: true, drops: 'payment.till', todo: 'Copy the rows first', copyReads: ['payment.id'], copiesTo: ['cash'] },
        ];

        expect(names(snippetsOf(parts, { single: true }))[0][1]).toEqual(['payment-drop-column-digits', 'payment-drop-column-till', 'payment-drop-column-dtype']);
    });

    test('leaves the todo of a copy where it is when nothing before it takes away what the copy reads, or when that part has a todo of its own', () => {
        const drop = { ...part('shipment', 'shipment-drop-table'), dropsData: true, todo: 'Copy the rows first', copyReads: ['shipment.order_id', 'orders.id'], copiesTo: ['orders'] };
        const other = { ...part('orders', 'orders-drop-column-note'), dropsData: true, drops: 'orders.note' };
        const own = { ...part('orders', 'orders-drop-column-id'), dropsData: true, drops: 'orders.id', todo: 'Decide whether' };

        expect(snippetsOf([other, drop], { single: true })[0].parts.map(each => each.todo)).toEqual([undefined, 'Copy the rows first']);
        expect(snippetsOf([own, drop], { single: true })[0].parts.map(each => each.todo)).toEqual(['Decide whether', 'Copy the rows first']);
    });

    test('keeps the order of the changes where two parts need each other, and no part is lost', () => {
        const parts = [part('a', 'a-1', ['x'], ['y']), part('a', 'a-2', ['y'], ['x']), part('a', 'a-3', [], ['x'])];

        expect(names(snippetsOf(parts, { single: true }))[0][1]).toEqual(['a-1', 'a-2', 'a-3']);
        expect(names(snippetsOf([part('a', 'a-0'), part('b', 'b-0'), ...parts], {}))).toEqual([['a', ['a-0', 'a-1', 'a-2', 'a-3']], ['b', ['b-0']]]);
    });

    // M7.28-AC-06: a part that removes data stands behind every part that it does not have to come before.
    test('puts a part that removes a column or a table behind the parts that create, so that rows can be copied between them', () => {
        const drops = (owner: string, name: string, provides: string[] = [], requires: string[] = []): GeneratedPart => ({ ...part(owner, name, provides, requires), dropsData: true });
        const parts = [
            drops('customer', 'customer-drop-column-street'),
            part('customer', 'customer-add-column-phone'),
            drops('old_report', 'old-report-drop-table', ['free:report']),
            part('report', 'report-create-table', [], ['free:report']),
            part('address', 'address-create-table'),
        ];

        expect(names(snippetsOf(parts, { single: true }))[0][1]).toEqual([
            'customer-add-column-phone', 'address-create-table', 'customer-drop-column-street', 'old-report-drop-table', 'report-create-table',
        ]);
    });

    test('a snippet with a removal comes behind the snippets without one, and still behind what it needs', () => {
        const drops = (owner: string, name: string, requires: string[] = []): GeneratedPart => ({ ...part(owner, name, [], requires), dropsData: true });
        const parts = [
            part('customer', 'customer-add-column-phone'),
            drops('customer', 'customer-drop-column-street'),
            drops('book', 'book-drop-column-shelf'),
            part('address', 'address-create-table', ['table:address']),
            part('review', 'review-add-column-note', [], ['gone:x']),
            drops('old_note', 'old-note-drop-table'),
        ];

        expect(names(snippetsOf(parts, {})).map(([name]) => name)).toEqual(['address', 'review', 'customer', 'book', 'old-note']);
    });

    // M7.28-AC-06: the test rows of a snippet are inserted behind it. Between two snippets they would stand in the way of the copy.
    test('a table that loses columns and the table that may get their values are one snippet, named after the first, with the removal last', () => {
        const parts = [
            { ...part('orders', 'orders-drop-column-ship-by'), dropsData: true, copiesTo: ['shipment'] },
            part('shipment', 'shipment-create-table', ['table:shipment']),
            part('book', 'book-add-column-shelf'),
            part('shipment', 'shipment-add-fk', [], ['table:shipment']),
        ];

        expect(names(snippetsOf(parts, {}))).toEqual([['book', ['book-add-column-shelf']], ['shipment', ['shipment-create-table', 'shipment-add-fk', 'orders-drop-column-ship-by']]]);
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
        const expected = [['order-status', ['order-status-create-table']], ['orders', ['orders-add-column-status-id', 'orders-add-fk']]];

        // The foreign key needs the other table, so the snippet of that table comes first, whatever the order of the changes.
        expect(names(snippetsOf([parts[1], parts[2], parts[0]], {}))).toEqual(expected);
        expect(names(snippetsOf(parts, {}))).toEqual(expected);
    });

    test('are one, named after the first table, with --single-snippet, or one with the name of the author', () => {
        expect(names(snippetsOf(parts, { single: true }))).toEqual([['order-status', ['order-status-create-table', 'orders-add-column-status-id', 'orders-add-fk']]]);
        expect(names(snippetsOf(parts, { name: 'order-status-table' }))).toEqual([['order-status-table', ['order-status-create-table', 'orders-add-column-status-id', 'orders-add-fk']]]);
    });

    test('that need nothing of each other keep the order of the changes, each with all parts of its table', () => {
        const parts = [
            part('orders', 'orders-add-column-note', ['column:orders.note']),
            part('customer', 'customer-add-column-level', ['column:customer.level']),
            part('orders', 'orders-add-ix-note', [], ['table:orders', 'column:orders.note']),
        ];

        expect(names(snippetsOf(parts, {}))).toEqual([['orders', ['orders-add-column-note', 'orders-add-ix-note']], ['customer', ['customer-add-column-level']]]);
    });

    test('a cycle of foreign keys: the tables are one snippet, named after the first, each foreign key after both tables', () => {
        const cycle = [
            part('customer', 'customer-add-column-level'),
            part('shelf', 'shelf-create-table', ['table:shelf']),
            part('shelf', 'shelf-add-fk-box', [], ['table:shelf', 'table:box']),
            part('box', 'box-create-table', ['table:box']),
            part('box', 'box-add-fk-shelf', [], ['table:box', 'table:shelf']),
            part('label', 'label-create-table', ['table:label']),
            part('label', 'label-add-fk-box', [], ['table:box']),
        ];

        // The test rows of a table are inserted after its snippet: only in one snippet can a row of each table point to the other.
        expect(names(snippetsOf(cycle, {}))).toEqual([
            ['customer', ['customer-add-column-level']],
            ['shelf', ['shelf-create-table', 'box-create-table', 'shelf-add-fk-box', 'box-add-fk-shelf']],
            ['label', ['label-create-table', 'label-add-fk-box']],
        ]);
    });

    // M6.4-AC-19
    test('the tables of a ring that change together are one snippet, also when their parts do not need each other', () => {
        const parts = [part('a', 'a-1'), part('b', 'b-1'), part('c', 'c-1'), part('d', 'd-1')];

        expect(names(snippetsOf(parts, { rings: [['c', 'x', 'a'], ['d']] }))).toEqual([['a', ['a-1', 'c-1']], ['b', ['b-1']], ['d', ['d-1']]]);
    });

    test('a table between two tables of a ring joins them: it needs one, and the other needs it', () => {
        const parts = [part('a', 'a-1', ['a']), part('b', 'b-1', ['b'], ['a']), part('c', 'c-1', [], ['b'])];

        expect(names(snippetsOf(parts, { rings: [['a', 'c']] }))).toEqual([['a', ['a-1', 'b-1', 'c-1']]]);
    });

    test('a ring of three tables is one snippet too', () => {
        const ring = [part('a', 'a-1', ['a'], ['c']), part('b', 'b-1', ['b'], ['a']), part('c', 'c-1', ['c'], ['b']), part('d', 'd-1', [], ['a'])];

        expect(names(snippetsOf(ring, {}))).toEqual([['a', ['a-1', 'b-1', 'c-1']], ['d', ['d-1']]]);
    });

    test('what several parts give is needed from all of them: a materialized view comes after every table', () => {
        const parts = [
            part('mv_stock', 'mv-stock-create', [], ['tables']),
            part('book', 'book-add-column', ['tables']),
            part('review', 'review-add-column', ['tables']),
        ];

        expect(names(snippetsOf(parts, {}))).toEqual([['book', ['book-add-column']], ['review', ['review-add-column']], ['mv-stock', ['mv-stock-create']]]);
    });

    test('get a number when a snippet has the name already: one that exists, or one written with it', () => {
        const parts = [part('order_status', 'a'), part('Order Status', 'b'), part('orders', 'c')];

        expect(names(snippetsOf(parts, { taken: ['order-status', 'order-status-2', 'review'] }))).toEqual([['order-status-3', ['a']], ['order-status-4', ['b']], ['orders', ['c']]]);
        expect(names(snippetsOf(parts, { single: true, taken: ['order-status'] }))).toEqual([['order-status-2', ['a', 'b', 'c']]]);
        // The author chose the name: the command refuses one that exists before it comes here.
        expect(names(snippetsOf(parts, { name: 'order-status', taken: ['order-status'] }))).toEqual([['order-status', ['a', 'b', 'c']]]);
    });
});

describe('Snippets in the order of what they need', () => {
    const snippet = (name: string, ...parts: GeneratedPart[]) => ({ name, parts });

    test('each after the snippets that give what its parts need; the others keep their order', () => {
        const [a, b, c] = [snippet('a', part('x', 'a-1', [], ['c'])), snippet('b', part('x', 'b-1')), snippet('c', part('x', 'c-1', ['c']))];

        expect(inOrderOfNeeds([a, b, c])).toEqual({ ordered: [b, c, a] });
    });

    test('that need each other have no order: they are named', () => {
        const [a, b, c] = [snippet('a', part('x', 'a-1', ['a'], ['b'])), snippet('b', part('x', 'b-1', ['b'], ['a'])), snippet('c', part('x', 'c-1'))];

        expect(inOrderOfNeeds([c, a, b])).toEqual({ cycle: [a, b] });
    });
});
