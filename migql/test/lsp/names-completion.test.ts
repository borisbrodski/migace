import { describe, expect, test } from 'vitest';
import { expectCompletion } from 'langium/test';
import type { CompletionItem } from 'vscode-languageserver';
import { createMigql, lines } from '../support.js';

const { services } = createMigql();
const completion = expectCompletion(services.migql);

const ORDERS = new Map([['id', 'bigint'], ['total_cents', 'bigint'], ['note', 'character varying(200)']]);
const CUSTOMER = new Map([['id', 'bigint'], ['Full Name', 'text']]);
const BEFORE = new Map([['orders', ORDERS], ['customer', CUSTOMER], ['Order Item', new Map([['id', 'bigint']])]]);
const WITH_SHIP_BY = new Map([...BEFORE, ['orders', new Map([...ORDERS, ['ship_by', 'date']])]]);

const OBJECTS = {
    constraints: new Map([['orders', ['ck_orders_total', 'fk_orders_customer', 'orders_pkey']], ['customer', ['customer_pkey']], ['Order Item', ['Order Item_pkey']]]),
    indexes: new Map([['ix_orders_customer', 'orders'], ['orders_pkey', 'orders'], ['customer_pkey', 'customer']]),
    sequences: ['invoice_number', 'Order No'],
    mandatory: new Map([['orders', ['id', 'total_cents']]]),
};

let files = 0;

/** What is offered at the place marked with <|> in the statement of the second part of a snippet with two parts. */
async function offered(statement: string, known = true): Promise<CompletionItem[]> {
    const uri = `file:///names-${++files}/20260302-0900-x.migql.yaml`;
    if (known) {
        // The parts stand in the lines 2 to 3 and 4 to 5, counted from 0.
        services.migql.lsp.NamesOfParts.set(uri, {
            parts: [{ start: { line: 2, character: 2 }, end: { line: 3, character: 60 } }, { start: { line: 4, character: 2 }, end: { line: 5, character: 200 } }],
            before: [BEFORE, WITH_SHIP_BY],
            objects: [OBJECTS, OBJECTS],
        });
    }
    let items: CompletionItem[] = [];
    await completion({
        text: lines('migration: 20260302-0900-x', 'parts:', '  - add-ship-by:', '      do: alter table orders add column ship_by date', '  - second:', `      do: ${statement}`),
        index: 0,
        parseOptions: { documentUri: uri },
        assert: completions => {
            items = completions.items;
        },
    });
    return items;
}

const names = (items: CompletionItem[], kind: 'table' | 'column' | 'index' | 'constraint' | 'sequence') => items.filter(item => item.data === kind).map(item => item.label);
const detail = (items: CompletionItem[], label: string) => items.find(item => item.label === label)?.detail;

// M8.2-AC-04
describe('Completion of the names of a schema', () => {
    test('at the place of a table the tables are offered, each with its columns in the detail', async () => {
        const items = await offered('update <|>');

        expect(names(items, 'table')).toEqual(['orders', 'customer', 'Order Item']);
        expect(detail(items, 'orders')).toBe('table: id, total_cents, note, ship_by');
        expect(names(items, 'column')).toEqual([]);
    });

    test('at every place of a table: delete, insert, alter table, an index, a foreign key', async () => {
        for (const statement of ['delete from <|>', 'insert into <|>', 'alter table <|>', 'create index ix on <|>', 'alter table orders add foreign key (id) references <|>']) {
            expect(names(await offered(statement), 'table'), statement).toEqual(['orders', 'customer', 'Order Item']);
        }
    });

    test('at the place of a column the columns of the table of the statement are offered, with their types in the detail', async () => {
        const items = await offered('update orders set <|>');

        expect(names(items, 'column')).toEqual(['id', 'total_cents', 'note', 'ship_by']);
        expect(items.filter(item => item.data === 'column').map(item => item.detail)).toEqual(['bigint', 'bigint', 'character varying(200)', 'date']);
        expect(names(items, 'table')).toEqual([]);
    });

    test('a part meets the names before it: the column of the first part is not offered in the first part', async () => {
        const uri = `file:///names-${++files}/20260302-0900-x.migql.yaml`;
        services.migql.lsp.NamesOfParts.set(uri, { parts: [{ start: { line: 2, character: 2 }, end: { line: 3, character: 60 } }], before: [BEFORE] });
        let labels: string[] = [];
        await completion({
            text: lines('migration: 20260302-0900-x', 'parts:', '  - first:', '      do: update orders set <|>'), index: 0, parseOptions: { documentUri: uri },
            assert: completions => {
                labels = completions.items.filter(item => item.data === 'column').map(item => item.label);
            },
        });

        expect(labels).toEqual(['id', 'total_cents', 'note']);
    });

    test('at every place of a column: drop and alter a column, the columns of an insert and of an index', async () => {
        for (const statement of ['alter table orders drop column <|>', 'alter table orders alter column <|>', 'insert into orders (<|>', 'insert into orders (id, <|>) values (1, 2)', 'create index ix on orders (<|>)']) {
            expect(names(await offered(statement), 'column'), statement).toEqual(['id', 'total_cents', 'note', 'ship_by']);
        }
    });

    test('where a value stands, the columns of the tables of the statement are offered next to the functions', async () => {
        const assigned = await offered('update orders set note = <|>');
        const condition = await offered('delete from customer where <|>');

        expect(names(assigned, 'column')).toEqual(['id', 'total_cents', 'note', 'ship_by']);
        expect(assigned.map(item => item.label)).toContain('upper');
        expect(names(condition, 'column')).toEqual(['id', 'Full Name']);
    });

    test('in a query inside a statement, the columns of both tables are offered, and the detail says whose a column is', async () => {
        const items = await offered('update orders set note = (select c.id from customer c where <|>)');

        expect(names(items, 'column')).toEqual(['id', 'Full Name', 'id', 'total_cents', 'note', 'ship_by']);
        expect(items.filter(item => item.data === 'column').map(item => item.detail).slice(0, 3)).toEqual(['bigint, of customer', 'text, of customer', 'bigint, of orders']);
    });

    test('behind the name of a table or its short name and a dot, the columns of that table', async () => {
        expect(names(await offered('update orders o set note = o.<|>'), 'column')).toEqual(['id', 'total_cents', 'note', 'ship_by']);
        expect(names(await offered('delete from customer where customer.<|>'), 'column')).toEqual(['id', 'Full Name']);
        expect(names(await offered('delete from customer where nothing.<|>'), 'column')).toEqual([]);
    });

    test('a name that MigQL reads otherwise without quotes is inserted in quotes', async () => {
        const table = (await offered('delete from <|>')).find(item => item.label === 'Order Item');
        const column = (await offered('delete from customer where <|>')).find(item => item.label === 'Full Name');

        expect(table?.textEdit?.newText ?? table?.insertText).toBe('"Order Item"');
        expect(column?.textEdit?.newText ?? column?.insertText).toBe('"Full Name"');
    });

    test('a table that the schema does not have has no columns to offer, and without known names nothing is offered', async () => {
        expect(names(await offered('update nothing set <|>'), 'column')).toEqual([]);
        expect((await offered('update orders set <|>', false)).filter(item => item.data !== undefined)).toEqual([]);
        expect((await offered('update <|>', false)).filter(item => item.data !== undefined)).toEqual([]);
    });
});

describe('The names of the parts of a file', () => {
    test('are those of the part in whose lines a place stands, and gone when the file has none any more', () => {
        const store = services.migql.lsp.NamesOfParts;
        store.set('file:///a', { parts: [{ start: { line: 2, character: 2 }, end: { line: 3, character: 9 } }, { start: { line: 5, character: 2 }, end: { line: 8, character: 9 } }], before: [BEFORE, undefined] });

        expect(store.at('file:///a', 2)).toBe(BEFORE);
        expect(store.at('file:///a', 3)).toBe(BEFORE);
        expect(store.at('file:///a', 4)).toBeUndefined();
        expect(store.at('file:///a', 6)).toBeUndefined();
        expect(store.at('file:///b', 2)).toBeUndefined();
        store.set('file:///a', undefined);
        expect(store.at('file:///a', 2)).toBeUndefined();
    });
});

// M8.5-AC-05
describe('Completion of the indexes, constraints and sequences of a schema', () => {
    /** What is offered at the place marked with <|> in the condition of the second part. */
    async function inCondition(condition: string): Promise<CompletionItem[]> {
        const uri = `file:///names-${++files}/20260302-0900-x.migql.yaml`;
        services.migql.lsp.NamesOfParts.set(uri, {
            parts: [{ start: { line: 2, character: 2 }, end: { line: 3, character: 60 } }, { start: { line: 4, character: 2 }, end: { line: 6, character: 200 } }],
            before: [BEFORE, WITH_SHIP_BY], objects: [OBJECTS, OBJECTS],
        });
        let items: CompletionItem[] = [];
        await completion({
            text: lines('migration: 20260302-0900-x', 'parts:', '  - add-ship-by:', '      do: alter table orders add column ship_by date', '  - second:', `      when: ${condition}`,
                '      do: delete from orders'),
            index: 0, parseOptions: { documentUri: uri }, assert: completions => { items = completions.items; },
        });
        return items;
    }

    test('after drop index the indexes are offered, each with its table in the detail, and no table', async () => {
        const items = await offered('drop index <|>');

        expect(names(items, 'index')).toEqual(['ix_orders_customer', 'orders_pkey', 'customer_pkey']);
        expect(detail(items, 'ix_orders_customer')).toBe('index on orders');
        expect(names(items, 'table')).toEqual([]);
    });

    test('in the question whether an index exists the indexes are offered', async () => {
        expect(names(await inCondition('index <|> exists'), 'index')).toEqual(['ix_orders_customer', 'orders_pkey', 'customer_pkey']);
    });

    test('in the question whether a constraint exists the constraints of its table are offered behind the dot, and the tables before it', async () => {
        const items = await inCondition('constraint orders.<|> exists');

        expect(names(items, 'constraint')).toEqual(['ck_orders_total', 'fk_orders_customer', 'orders_pkey']);
        expect(detail(items, 'ck_orders_total')).toBe('constraint of orders');
        expect(names(await inCondition('constraint <|>'), 'table')).toEqual(['orders', 'customer', 'Order Item']);
    });

    // M8.5-AC-05, question 164
    test('after drop constraint the constraints of the table of the statement are offered, and those of no other table', async () => {
        const items = await offered('alter table orders drop constraint <|>');

        expect(names(items, 'constraint')).toEqual(['ck_orders_total', 'fk_orders_customer', 'orders_pkey']);
        expect(detail(items, 'fk_orders_customer')).toBe('constraint of orders');
        expect(names(items, 'table')).toEqual([]);
        expect(names(await offered('alter table "Order Item" drop constraint <|>'), 'constraint')).toEqual(['Order Item_pkey']);
        expect(names(await offered('alter table orders drop column <|>'), 'constraint')).toEqual([]);
    });

    test('where a statement or a question takes a sequence the sequences are offered, a name with a space in quotes', async () => {
        const inQuestion = await inCondition('sequence <|> exists');

        expect(names(inQuestion, 'sequence')).toEqual(['invoice_number', 'Order No']);
        expect(inQuestion.find(item => item.label === 'Order No')?.insertText).toBe('"Order No"');
        expect(names(await offered('insert into orders (id) values (next value for <|>)'), 'sequence')).toEqual(['invoice_number', 'Order No']);
    });

    test('where a new index gets its name, and where the word index is a name in a statement, no index is offered', async () => {
        expect(names(await offered('create index <|>'), 'index')).toEqual([]);
        expect(names(await offered('update orders set note = index <|>'), 'index')).toEqual([]);
    });

    test('without the objects of the schema none of them is offered', async () => {
        const items = await offered('drop index <|>', false);

        expect(names(items, 'index')).toEqual([]);
    });
});
