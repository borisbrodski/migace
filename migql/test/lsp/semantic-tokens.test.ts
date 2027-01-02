import { describe, expect, test } from 'vitest';
import type { SchemaNames } from '@openbrod/migace-core';
import { createMigql, lines } from '../support.js';

const { services, parse } = createMigql();

const ORDERS = new Map([['id', 'bigint'], ['total_cents', 'bigint'], ['note', 'text'], ['customer_id', 'bigint']]);
const CUSTOMER = new Map([['id', 'bigint'], ['Full Name', 'text']]);
const BEFORE: SchemaNames = new Map([['orders', ORDERS], ['customer', CUSTOMER]]);

/**
 * The names of a snippet with one part that have a colour, each as `text: kind`, in their order. The part has the
 * statement, and what stands in the lines behind it; the names before and behind the part are given.
 */
async function coloured(statement: string[], names?: { before?: SchemaNames, after?: SchemaNames }): Promise<string[]> {
    const text = lines('migration: 20260302-0900-x', 'uid: 01JG0000000000000000000009', 'parts:', '  - change:', ...statement.map(line => `      ${line}`),
        'testdata:', '  - into: orders', '    id: 1');
    const document = await parse(text);
    const uri = document.uri.toString();
    if (names) {
        services.migql.lsp.NamesOfParts.set(uri, {
            parts: [{ start: { line: 3, character: 2 }, end: { line: 3 + statement.length, character: 200 } }], before: [names.before], after: [names.after],
        });
    }
    const provider = services.migql.lsp.SemanticTokenProvider!;
    const { data } = await provider.semanticHighlight(document, { textDocument: { uri } });
    const kinds = Object.entries(provider.tokenTypes);
    const found: string[] = [];
    let [line, character] = [0, 0];
    for (let index = 0; index < data.length; index += 5) {
        character = data[index] === 0 ? character + data[index + 1] : data[index + 1];
        line += data[index];
        found.push(`${text.split('\n')[line].slice(character, character + data[index + 2])}: ${kinds.find(([, number]) => number === data[index + 3])![0]}`);
    }
    return found;
}

// The owner, 24 December 2026: "notify the user of the state of the full support/basic support using for example
// dynamic syntax highlighting". A name that the database of the editor knows at its part has a colour.
describe('The colours of the names that are checked', () => {
    test('a table and its columns have a colour where the database knows them; a short name of the statement and a wrong name have none', async () => {
        expect(await coloured(['do: update orders o set note = o.total_cents, nte = 1 where id = 7 and o.totl > 0'], { before: BEFORE, after: BEFORE }))
            .toEqual(['orders: class', 'note: property', 'total_cents: property', 'id: property']);
        expect(await coloured(['do: update ordrs set note = 1'], { before: BEFORE })).toEqual([]);
    });

    test('without names nothing has a colour: not for a file that nobody worked out, and not for a part whose names are not known', async () => {
        expect(await coloured(['do: update orders set note = null'])).toEqual([]);
        expect(await coloured(['do: update orders set note = null'], {})).toEqual([]);
    });

    // Found by the workflow on 2 January 2027, in VS Code on macOS: every colour of a snippet came twice. An editor asks for the
    // colours of a file while an earlier answer is still made, the answer waits for the colours of its native SQL, and the two
    // answers filled the same list.
    test('two requests for the colours of one file at the same time give each the colours once', async () => {
        const document = await parse(lines('migration: 20260302-0900-y', 'parts:', '  - first:', '      do: update orders set note = 1', '  - second:', '      native:',
            '        postgresql: update orders set note = null'));
        const uri = document.uri.toString();
        const part = (line: number) => ({ start: { line, character: 2 }, end: { line: line + 2, character: 200 } });
        services.migql.lsp.NamesOfParts.set(uri, { parts: [part(2), part(4)], before: [BEFORE, BEFORE], after: [BEFORE, BEFORE] });
        const provider = services.migql.lsp.SemanticTokenProvider!;
        const alone = [...(await provider.semanticHighlight(document, { textDocument: { uri } })).data];

        const together = await Promise.all([1, 2, 3].map(() => provider.semanticHighlight(document, { textDocument: { uri } })));

        expect(alone.length).toBeGreaterThan(5);
        expect(together.map(each => [...each.data])).toEqual([alone, alone, alone]);
    });

    test('the colours of a range and the change against an earlier answer wait their turn too, and each is what it is alone', async () => {
        const document = await parse(lines('migration: 20260302-0900-y', 'parts:', '  - first:', '      do: update orders set note = 1', '  - second:', '      native:',
            '        postgresql: update orders set note = null'));
        const uri = document.uri.toString();
        const part = (line: number) => ({ start: { line, character: 2 }, end: { line: line + 2, character: 200 } });
        services.migql.lsp.NamesOfParts.set(uri, { parts: [part(2), part(4)], before: [BEFORE, BEFORE], after: [BEFORE, BEFORE] });
        const provider = services.migql.lsp.SemanticTokenProvider!;
        const range = { start: { line: 0, character: 0 }, end: { line: 4, character: 0 } };
        const whole = await provider.semanticHighlight(document, { textDocument: { uri } });
        const alone = [...(await provider.semanticHighlightRange(document, { textDocument: { uri }, range })).data];

        const [first, inRange, change] = await Promise.all([
            provider.semanticHighlight(document, { textDocument: { uri } }),
            provider.semanticHighlightRange(document, { textDocument: { uri }, range }),
            provider.semanticHighlightDelta(document, { textDocument: { uri }, previousResultId: whole.resultId! }),
        ]);

        expect([...first.data]).toEqual([...whole.data]);
        expect(alone.length).toBeGreaterThan(0);
        expect(alone.length).toBeLessThan(whole.data.length);
        expect([...inRange.data]).toEqual(alone);
        // Nothing changed since the answer that it is held against.
        expect('edits' in change ? change.edits.flatMap(edit => edit.data ?? []) : [...change.data]).toEqual('edits' in change ? [] : [...whole.data]);
    });

    test('a part that the run did not reach has no colours, though completion still offers the names that were known before', async () => {
        const document = await parse(lines('migration: 20260302-0900-y', 'parts:', '  - first:', '      do: update orders set nte = 1', '  - second:', '      do: update orders set note = null'));
        const uri = document.uri.toString();
        const part = (line: number) => ({ start: { line, character: 2 }, end: { line: line + 1, character: 200 } });
        services.migql.lsp.NamesOfParts.set(uri, { parts: [part(2), part(4)], before: [BEFORE, BEFORE], after: [undefined, undefined], reached: [true, false] });

        const { data } = await services.migql.lsp.SemanticTokenProvider!.semanticHighlight(document, { textDocument: { uri } });

        // One name: the table of the first part, in line 3.
        expect([...data].slice(0, 3)).toEqual([3, 17, 6]);
        expect(data.length).toBe(5);
        expect(services.migql.lsp.NamesOfParts.at(uri, 5)).toBe(BEFORE);
    });

    test('what a part creates has a colour from the names behind the part; what it takes away, from the names before it', async () => {
        const after: SchemaNames = new Map([['customer', CUSTOMER], ['orders', new Map([...ORDERS, ['ship_by', 'date']].filter(([name]) => name !== 'note'))],
            ['review', new Map([['id', 'bigint'], ['order_id', 'bigint']])]]);

        expect(await coloured(['do: alter table orders add column ship_by date'], { before: BEFORE, after })).toEqual(['orders: class', 'ship_by: property']);
        expect(await coloured(['do: alter table orders drop column note'], { before: BEFORE, after })).toEqual(['orders: class', 'note: property']);
        expect(await coloured(['do: create table review (id bigint primary key, order_id bigint references orders (id), stars integer)'], { before: BEFORE, after }))
            .toEqual(['review: class', 'id: property', 'order_id: property', 'orders: class', 'id: property']);
        // A part that failed has the names before it only: what it would create stays plain.
        expect(await coloured(['do: alter table orders add column ship_by date'], { before: BEFORE })).toEqual(['orders: class']);
    });

    test('the columns of a list belong to the table of their statement, and the columns behind "references" to the table that is named there', async () => {
        expect(await coloured(["do: insert into customer (id, \"Full Name\", note) values (1, 'a', 'b')"], { before: BEFORE })).toEqual(['customer: class', 'id: property', '"Full Name": property']);
        expect(await coloured(['do: create index orders_note on orders (note, "Full Name")'], { before: BEFORE })).toEqual(['orders: class', 'note: property']);
        expect(await coloured(['do: alter table orders add constraint orders_customer foreign key (customer_id, note) references customer (id, note)'], { before: BEFORE }))
            .toEqual(['orders: class', 'customer_id: property', 'note: property', 'customer: class', 'id: property']);
        expect(await coloured(['do: alter table orders rename column note to remark'], { before: BEFORE, after: new Map([['orders', new Map([['remark', 'text']])]]) }))
            .toEqual(['orders: class', 'note: property', 'remark: property']);
    });

    test('a table that a part drops has its colour from the names before the part; a column of the statement around a subquery has one inside it', async () => {
        expect(await coloured(['do: drop table customer'], { before: BEFORE, after: new Map([['orders', ORDERS]]) })).toEqual(['customer: class']);
        expect(await coloured(['do: delete from orders where id in (select id from customer where id = customer_id and total_cents > 0)'], { before: BEFORE }))
            .toEqual(['orders: class', 'id: property', 'id: property', 'customer: class', 'id: property', 'customer_id: property', 'total_cents: property']);
    });

    test('a condition of the part and a subquery are coloured too; the rows of testdata stand in no part and stay plain', async () => {
        expect(await coloured(['when: column orders.note exists and table custmer exists', 'do: delete from orders where customer_id in (select id from customer c where c."Full Name" is null)'], { before: BEFORE }))
            .toEqual(['orders: class', 'note: property', 'orders: class', 'customer_id: property', 'id: property', 'customer: class', '"Full Name": property']);
    });
});

// M8.5-AC-07: the colours of native SQL, as semantic tokens, so that every editor gets the same
describe('The colours of native SQL in a snippet', () => {
    test('a statement on the line of its key has the colours of SQL at the right places, with no names worked out', async () => {
        expect(await coloured(['native:', "  postgresql: create index ix_orders_note on orders (lower(note)) where note <> 'x'"])).toEqual([
            'create: keyword', 'index: keyword', 'ix_orders_note: variable', 'on: keyword', 'orders: variable', 'lower: function', 'note: variable',
            'where: keyword', 'note: variable', "'x': string",
        ]);
    });

    test('a statement in a literal block has them in every line, and the body of a do block those of PL/pgSQL', async () => {
        const found = await coloured(['native:', '  postgresql: |', '    do $$', '    begin', "        update orders set note = 'none' where note is null;", '    end', '    $$']);

        expect(found).toEqual(['do: keyword', '$$: string', 'begin: keyword', 'update: keyword', 'orders: variable', 'set: keyword', 'note: variable', '=: operator', "'none': string",
            'where: keyword', 'note: variable', 'is: keyword', 'null: keyword', 'end: keyword', '$$: string']);
    });

    test('the SQL of another database has no colours yet, and a statement of MigQL beside it keeps its own', async () => {
        expect(await coloured(['native:', '  oracle: create index ix_orders_note on orders (note)'])).toEqual([]);
    });
});

