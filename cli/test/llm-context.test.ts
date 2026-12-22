import type { PlanSnippet } from '@openbrod/migace-core';
import { describe, expect, test } from 'vitest';
import { contextBuilder, earlierDescriptions, schemaContext } from '../src/llm-context.js';
import { column, ID, model, table } from './make/models.js';

const fk = (name: string, columns: string[], target: string) => ({ name, columns, target, targetColumns: ['id'], onUpdate: 'no action', onDelete: 'no action' });
const CUSTOMER = table('customer', [ID, column('name', 'character varying', '100', { nullable: false, comment: 'The full name' })],
    { primaryKey: { name: 'customer_pkey', columns: ['id'] }, comment: 'People who buy books' });
const BOOK = table('book', [ID, column('price_cents', 'integer', undefined, { nullable: false, default: '0' })],
    { primaryKey: { name: 'book_pkey', columns: ['id'] }, checks: [{ name: 'ck_book_price', expression: '(price_cents >= 0)' }] });
const ORDERS = table('orders', [ID, column('customer_id', 'bigint', undefined, { nullable: false })],
    { primaryKey: { name: 'orders_pkey', columns: ['id'] }, foreignKeys: [fk('fk_orders_customer', ['customer_id'], 'customer')] });
const ITEM = table('order_item', [ID, column('order_id', 'bigint'), column('book_id', 'bigint')],
    { uniques: [{ name: 'uq_item', columns: ['order_id', 'book_id'] }], foreignKeys: [fk('fk_item_order', ['order_id'], 'orders'), fk('fk_item_book', ['book_id'], 'book')] });
const SHOP = model([BOOK, CUSTOMER, ITEM, ORDERS], {
    enums: [{ name: 'order_state', labels: ['new', 'paid'] }],
    domains: [{ name: 'positive', type: 'integer', nullable: true, checks: [{ name: 'positive_check', expression: 'CHECK ((VALUE > 0))' }] }],
});
const NONE = { writing: [], earlier: [] };

// M6.3-AC-01, M6.3-AC-02
describe('The context of the LLM', () => {
    test('has every table with its facts, the tables of the question first, then their neighbours step by step, then the rest by name', () => {
        expect(schemaContext(SHOP, ['orders'], { writing: ['Every order gets a state'], earlier: [{ name: '20260401-0830-orders-customer-index', doc: 'Orders of a customer are found fast' }] }, 8000))
            .toEqual({ over: false, text: [
                'The schema of the database:',
                '',
                'Table orders',
                '- id: bigint, not empty',
                '- customer_id: bigint, not empty',
                '- primary key orders_pkey: id',
                '- foreign key fk_orders_customer: customer_id references customer (id)',
                '',
                'Table customer: People who buy books',
                '- id: bigint, not empty',
                '- name: character varying(100), not empty. The full name',
                '- primary key customer_pkey: id',
                '',
                'Table order_item',
                '- id: bigint, not empty',
                '- order_id: bigint, may be empty',
                '- book_id: bigint, may be empty',
                '- unique uq_item: order_id, book_id',
                '- foreign key fk_item_order: order_id references orders (id)',
                '- foreign key fk_item_book: book_id references book (id)',
                '',
                'Table book',
                '- id: bigint, not empty',
                '- price_cents: integer, not empty, default 0',
                '- primary key book_pkey: id',
                '- check ck_book_price: (price_cents >= 0)',
                '',
                'Enum order_state: new, paid',
                'Domain positive: integer, CHECK ((VALUE > 0))',
                '',
                'The snippets that are being written:',
                '- Every order gets a state',
                '',
                'Earlier snippets on these tables, newest first:',
                '- 20260401-0830-orders-customer-index: Orders of a customer are found fast',
            ].join('\n') });
    });

    // M6.3-AC-05
    test('is the same for the same model, whatever the order of its tables, enums and domains', () => {
        const kind = { name: 'customer_kind', labels: ['private'] };
        const amount = { name: 'amount', type: 'numeric', nullable: true, checks: [] };
        const sorted = model(SHOP.tables, { enums: [kind, ...SHOP.enums], domains: [amount, ...SHOP.domains] });
        const shuffled = model([ORDERS, ITEM, CUSTOMER, BOOK], { enums: [...SHOP.enums, kind], domains: [...SHOP.domains, amount] });

        expect(schemaContext(shuffled, ['orders'], NONE, 8000)).toEqual(schemaContext(sorted, ['orders'], NONE, 8000));
        expect(schemaContext(shuffled, ['orders'], NONE, 8000).text).toContain('\n\nEnum customer_kind: private\nEnum order_state: new, paid\nDomain amount: numeric\nDomain positive: integer, CHECK ((VALUE > 0))');
    });

    test('of a table that the schema does not have is the schema in the order of its names', () => {
        expect(schemaContext(model([ORDERS, CUSTOMER]), ['wishlist'], NONE, 8000).text).toMatch(/^The schema of the database:\n\nTable customer[\s\S]*\n\nTable orders/);
    });
});

// M6.3-AC-03
describe('The context with a small budget', () => {
    test('leaves tables out from the end, whole, and names them', () => {
        const { text, over } = schemaContext(SHOP, ['orders'], NONE, 120);

        expect(over).toBe(false);
        expect(text).toContain('Table customer');
        expect(text).not.toContain('Table order_item');
        expect(text).not.toContain('Table book');
        expect(text.endsWith('Not shown: 2 tables (order_item, book).')).toBe(true);
    });

    test('names two tables that are left out and counts the rest', () => {
        expect(schemaContext(SHOP, ['orders'], NONE, 60).text.endsWith('Not shown: 3 tables (customer, order_item, …).')).toBe(true);
    });

    test('keeps the tables of the question when they alone are longer, and says so', () => {
        const { text, over } = schemaContext(SHOP, ['order_item', 'orders'], NONE, 20);

        expect(over).toBe(true);
        expect(text).toContain('Table order_item');
        expect(text).toContain('Table orders');
    });
});

describe('The context of the questions of one command', () => {
    test('is built with the budget of the command, and a context that is longer is warned about once', () => {
        const warnings: string[] = [];
        const context = contextBuilder(20, text => warnings.push(text));

        expect(context(SHOP, ['book'], NONE)).toBe(schemaContext(SHOP, ['book'], NONE, 20).text);
        expect(context(SHOP, ['orders'], NONE)).toContain('Table orders');
        expect(warnings).toEqual(['the context of the LLM is longer than llm.context-length, 20 tokens']);
    });

    test('that fits is not warned about', () => {
        const warnings: string[] = [];

        contextBuilder(8000, text => warnings.push(text))(SHOP, ['book'], NONE);

        expect(warnings).toEqual([]);
    });
});

describe('The descriptions in a small budget', () => {
    test('are left out when they do not fit, the shorter ones after them kept', () => {
        const small = model([CUSTOMER]);
        const { text } = schemaContext(small, ['customer'], { writing: ['x'.repeat(400), 'Short'], earlier: [{ name: 'a', doc: 'y'.repeat(400) }] }, 120);

        expect(text.endsWith('The snippets that are being written:\n- Short')).toBe(true);
    });
});

describe('The descriptions of earlier snippets', () => {
    const snippet = (name: string, doc: string | undefined, sql: string, testTable?: string): PlanSnippet => ({
        uid: name, name, slug: name.slice(14), ...(doc !== undefined ? { doc } : {}),
        parts: [{ name: 'p', checksum: 'v1:x', verifyBefore: [], verifyAfter: [], steps: [{ sql } as never] }],
        ...(testTable ? { testData: [{ moment: 'after', table: testTable, fill: 'all', values: {}, file: 'f', line: 1 } as never] } : {}),
    });

    test('are those of the snippets that touched the tables, newest first, with a doc', () => {
        expect(earlierDescriptions([
            snippet('20260302-0900-customer-loyalty', 'Every customer gets a loyalty level', 'alter table customer add column loyalty_level varchar(10)'),
            snippet('20260309-1400-review-table', 'Customers can review books', 'create table review (id bigint)'),
            snippet('20260401-0830-orders-customer-index', 'Orders of a customer are found fast', 'create index ix on Orders (customer_id)'),
            snippet('20260402-0900-no-doc', undefined, 'update customer set name = name'),
            snippet('20260403-0900-test-only', 'Only test rows', 'select 1', 'customer'),
            snippet('20260404-0900-customer-id', 'Not the table customer', 'update customer_id_map set x = 1'),
        ], ['customer', 'orders'])).toEqual([
            { name: '20260403-0900-test-only', doc: 'Only test rows' },
            { name: '20260401-0830-orders-customer-index', doc: 'Orders of a customer are found fast' },
            { name: '20260302-0900-customer-loyalty', doc: 'Every customer gets a loyalty level' },
        ]);
    });
});
