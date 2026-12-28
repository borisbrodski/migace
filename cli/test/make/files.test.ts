import { describe, expect, test } from 'vitest';
import { fileName, newUid, snippetText, stampsFor, testEntries } from '../../src/make/files.js';
import type { GeneratedSnippet } from '../../src/make/order.js';
import type { GeneratedPart } from '../../src/make/parts.js';

const at = (year: number, month: number, day: number, hour: number, minute: number) => new Date(year, month - 1, day, hour, minute, 42);

// M6.1-AC-29
describe('The time stamps of new snippets', () => {
    test('are now in local time, one minute apart for snippets written together', () => {
        expect(stampsFor(at(2026, 12, 6, 9, 5), ['20260302-0900'], 3)).toEqual(['20261206-0905', '20261206-0906', '20261206-0907']);
    });

    test('are one minute after the latest snippet when now is not later, across the hour and the day', () => {
        expect(stampsFor(at(2026, 1, 1, 0, 0), ['20261231-2359', '20260302-0900'], 2)).toEqual(['20270101-0000', '20270101-0001']);
        expect(stampsFor(at(2026, 12, 6, 9, 5), ['20261206-0905'], 1)).toEqual(['20261206-0906']);
    });

    test('give the file name', () => {
        expect(fileName('20261206-0905', 'order-item')).toBe('20261206-0905-order-item.migql.yaml');
    });
});

// M6.1-AC-32
describe('A new uid', () => {
    test('is a ULID: the time in milliseconds, then 80 random bits, in Crockford base 32', () => {
        expect(newUid(1469918176385, () => new Uint8Array(10))).toBe('01ARYZ6S410000000000000000');
        expect(newUid(0, () => new Uint8Array(10).fill(255))).toBe('0000000000ZZZZZZZZZZZZZZZZ');
    });

    test('without a source of its own takes the clock and random bytes', () => {
        expect(newUid()).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
        expect(newUid()).not.toBe(newUid());
    });
});

const part = (name: string, summary: string, body: GeneratedPart['body'], extra: Partial<GeneratedPart> = {}): GeneratedPart =>
    ({ owner: 'customer', name, sign: '+', summary, kind: 'add column', objects: ['customer'], doc: `${summary} The lock is short.`, body, provides: [], requires: [], ...extra });

// M6.1-AC-30
describe('The text of a snippet', () => {
    test('has migration, uid, a doc that lists what changes, the parts in the profile of the bookshop, and the test data entries', () => {
        const snippet: GeneratedSnippet = { name: 'customer', parts: [
            part('customer-add-column-loyalty-level', 'Adds the column customer.loyalty_level.', { do: 'alter table customer add column loyalty_level varchar(10)' }, { testTable: 'customer' }),
            part('customer-fill-loyalty-level', 'Fills the empty rows of the column customer.loyalty_level.', { do: 'update customer set loyalty_level = ? where loyalty_level is null' },
                { todo: 'Choose a value for the rows of customer that exist' }),
            part('customer-set-not-null-loyalty-level', 'Makes the column customer.loyalty_level mandatory.',
                { action: 'column-set-not-null', parameters: [['table', 'customer'], ['column', 'loyalty_level']] }, { testTable: 'customer' }),
        ] };

        expect(snippetText(snippet, '20261206-0905-customer', '01ARYZ6S410000000000000000')).toBe([
            'migration: 20261206-0905-customer',
            'uid: 01ARYZ6S410000000000000000',
            'doc: Adds the column customer.loyalty_level; fills the empty rows of the column customer.loyalty_level; makes the column customer.loyalty_level mandatory',
            '',
            'parts:',
            '  - customer-add-column-loyalty-level:',
            '      doc: Adds the column customer.loyalty_level. The lock is short.',
            '      do: alter table customer add column loyalty_level varchar(10)',
            '',
            '  - customer-fill-loyalty-level:',
            '      doc: Fills the empty rows of the column customer.loyalty_level. The lock is short.',
            '      todo: Choose a value for the rows of customer that exist',
            '      do: update customer set loyalty_level = ? where loyalty_level is null',
            '',
            '  - customer-set-not-null-loyalty-level:',
            '      doc: Makes the column customer.loyalty_level mandatory. The lock is short.',
            '      column-set-not-null: { table: customer, column: loyalty_level }',
            '',
            'testdata:',
            '  - table: customer',
            '    fill: all',
            '  - table: customer',
            '    fill: required',
            '',
        ].join('\n'));
    });

    test('writes a statement of several lines, native SQL, and a value that YAML would read otherwise, as literal blocks', () => {
        const snippet: GeneratedSnippet = { name: 'review', parts: [
            part('review-create-table', 'Creates the table review.', { do: 'create table review (\n  id bigint not null\n)' }),
            part('review-note', "Sets the comment: it's new.", { native: "comment on table review is 'a: b'" }),
            part('review-mv', 'Creates mv.', { native: 'create materialized view mv as\n SELECT 1' }),
        ] };

        expect(snippetText(snippet, '20261206-0905-review', 'U').split('\n').slice(2, 4)).toEqual([
            'doc: |',
            "  Creates the table review; sets the comment: it's new; creates mv",
        ]);
        expect(snippetText(snippet, '20261206-0905-review', 'U').split('\n').slice(6)).toEqual([
            '  - review-create-table:',
            '      doc: Creates the table review. The lock is short.',
            '      do: |',
            '        create table review (',
            '          id bigint not null',
            '        )',
            '',
            '  - review-note:',
            '      doc: |',
            "        Sets the comment: it's new. The lock is short.",
            '      native:',
            '        postgresql: |',
            "          comment on table review is 'a: b'",
            '',
            '  - review-mv:',
            '      doc: Creates mv. The lock is short.',
            '      native:',
            '        postgresql: |',
            '          create materialized view mv as',
            '           SELECT 1',
            '',
        ]);
    });

    test('writes the parameters of an action in block form when they do not fit on one line or hold a list or an expression; a name in quotes stays on its line', () => {
        const snippet: GeneratedSnippet = { name: 'review', parts: [
            part('review-add-check', 'Adds a check.', { action: 'constraint-add-check', parameters: [['name', 'ck'], ['table', 'review'], ['check', '(stars IN (1, 2))']] }),
            part('review-add-fk', 'Adds a key.', { action: 'constraint-add-foreign-key', parameters: [['name', 'fk'], ['table', 'review'], ['columns', '[book_id, "where"]'], ['references', '"Price List"']] }),
            part('review-rename', 'Renames a column.', { action: 'column-rename', parameters: [['table', 'review'], ['from', '"where"'], ['to', 'place']] }),
        ] };

        expect(snippetText(snippet, 'm', 'U').split('\n').slice(5)).toEqual([
            '  - review-add-check:',
            '      doc: Adds a check. The lock is short.',
            '      constraint-add-check:',
            '        name: ck',
            '        table: review',
            '        check: (stars IN (1, 2))',
            '',
            '  - review-add-fk:',
            '      doc: Adds a key. The lock is short.',
            // A flow map takes no list: the parameters stand one per line.
            '      constraint-add-foreign-key:',
            '        name: fk',
            '        table: review',
            '        columns: [book_id, "where"]',
            '        references: "Price List"',
            '',
            '  - review-rename:',
            '      doc: Renames a column. The lock is short.',
            '      column-rename: { table: review, from: "where", to: place }',
            '',
        ]);
    });

    // M7.21-AC-10
    test('writes the description of a renamed column as a list under new-column, with a literal block for a statement that YAML would read another way', () => {
        const snippet: GeneratedSnippet = { name: 'customer', parts: [
            part('customer-rename', 'Renames a column.', { action: 'column-rename', parameters: [['table', 'customer'], ['from', 'mail'], ['to', 'email']], newColumn: [
                "alter table customer add column email varchar(255) default 'a: b'",
                'create index ix_customer_mail on customer (email)',
                "postgresql: create index ix_customer_some on customer using btree (name) where ((email)::text <> 'x # y'::text)",
            ] }),
        ] };

        expect(snippetText(snippet, 'm', 'U').split('\n').slice(5)).toEqual([
            '  - customer-rename:',
            '      doc: Renames a column. The lock is short.',
            '      column-rename: { table: customer, from: mail, to: email }',
            '      new-column:',
            '        - |',
            "          alter table customer add column email varchar(255) default 'a: b'",
            '        - create index ix_customer_mail on customer (email)',
            '        - postgresql: |',
            "            create index ix_customer_some on customer using btree (name) where ((email)::text <> 'x # y'::text)",
            '',
        ]);
        const long: GeneratedSnippet = { name: 'review', parts: [part('p', 'Adds a key.', { action: 'constraint-add-foreign-key',
            parameters: [['name', 'fk_review_edition_of_the_book_in_its_currency_and_its_country'], ['table', 'review'], ['columns', '[book_id, currency]'], ['references', 'price_of_an_edition']] })] };
        expect(snippetText(long, 'm', 'U').split('\n').slice(7, 9)).toEqual(['      constraint-add-foreign-key:', '        name: fk_review_edition_of_the_book_in_its_currency_and_its_country']);
    });

    // M6.1-AC-33
    test('of an empty snippet has the part that reminds the author, and no test data', () => {
        expect(snippetText({ name: 'loyalty', parts: [] }, '20261206-0905-loyalty', 'U')).toBe([
            'migration: 20261206-0905-loyalty',
            'uid: U',
            'doc: Still to write',
            '',
            'parts:',
            '  - write-the-parts:',
            '      todo: write the parts',
            '',
        ].join('\n'));
    });
});

// M6.1-AC-30: the entries stand in an order in which the proof can insert their rows.
describe('The test data entries of a snippet', () => {
    /** The parts of a new table: the table, then one for each of its foreign keys. */
    const creates = (tableName: string, pointsTo: Array<{ table: string, waits: boolean }> = []) => [
        part(`${tableName}-create-table`, 'Creates a table.', { do: 'create table t (id bigint)' }, { owner: tableName, testTable: tableName }),
        ...pointsTo.map(target => part(`${tableName}-add-fk`, 'Adds a foreign key.', { do: 'x' }, { owner: tableName, pointsTo: target })),
    ];
    const entries = (...parts: GeneratedPart[][]) => testEntries({ name: 's', parts: parts.flat() }).map(entry => `${entry.table} ${entry.fill}`);

    test('are a full and a minimal row for every table whose shape a part changes, each table once', () => {
        expect(entries(creates('customer'), [part('p', 'Adds.', { do: 'x' })], creates('customer'), creates('book'))).toEqual(['customer all', 'customer required', 'book all', 'book required']);
    });

    test('a table stands after the tables that its foreign keys point to', () => {
        expect(entries(creates('order_item', [{ table: 'orders', waits: false }, { table: 'book', waits: false }]), creates('orders', [{ table: 'customer', waits: false }]), creates('book')))
            .toEqual(['orders all', 'orders required', 'book all', 'book required', 'order_item all', 'order_item required']);
    });

    test('a table that points to itself, or to a table that stands later, gets its minimal row first and its full row last', () => {
        expect(entries(creates('category', [{ table: 'category', waits: true }]))).toEqual(['category required', 'category all']);
        expect(entries(creates('shelf', [{ table: 'box', waits: true }]), creates('box', [{ table: 'shelf', waits: false }]), creates('label', [{ table: 'box', waits: true }])))
            .toEqual(['shelf required', 'box all', 'box required', 'label all', 'label required', 'shelf all']);
        expect(entries(creates('box', [{ table: 'shelf', waits: false }]), creates('shelf', [{ table: 'box', waits: true }]))).toEqual(['shelf required', 'box all', 'box required', 'shelf all']);
    });

    test('a table that exists and gets a foreign key to a new table stands after it; a foreign key of a table without test rows counts for nothing', () => {
        const addsColumn = part('review-add-column', 'Adds a column.', { do: 'x' }, { owner: 'review', testTable: 'review' });
        const addsKey = part('review-add-fk', 'Adds a foreign key.', { do: 'x' }, { owner: 'review', pointsTo: { table: 'shop', waits: false } });
        const other = part('note-add-fk', 'Adds a foreign key.', { do: 'x' }, { owner: 'note', pointsTo: { table: 'shop', waits: false } });

        expect(entries([addsColumn, addsKey, other], creates('shop'))).toEqual(['shop all', 'shop required', 'review all', 'review required']);
    });

    test('tables whose mandatory foreign keys form a ring keep their order: no row of one can be the first', () => {
        expect(entries(creates('a', [{ table: 'b', waits: false }]), creates('b', [{ table: 'a', waits: false }]))).toEqual(['a required', 'b all', 'b required', 'a all']);
    });

    // M6.3-AC-12
    test('of the snippet itself replace the ones of the parts, and their values stand on one line where YAML reads it as MigQL does', () => {
        const long = `'${'A long review. '.repeat(10).trim()}'`;
        const text = snippetText({
            name: 's', parts: creates('review'),
            entries: [{ table: 'review', fill: 'all', row: [['stars', '5'], ['Text', "'Fine: a {thing}'"]] }, { table: 'review', fill: 'required', row: [['Text', long], ['stars', '1']] },
                { table: 'review', fill: 'all', row: [['Text', "'A #1'"]] }, { table: 'shop', fill: 'all' }],
        }, 'm', 'U');

        expect(text.slice(text.indexOf('testdata:'))).toBe([
            'testdata:',
            '  - table: review',
            '    fill: all',
            `    row: { stars: 5, "Text": 'Fine: a {thing}' }`,
            '  - table: review',
            '    fill: required',
            `    row: { "Text": ${long}, stars: 1 }`,
            '  - table: review',
            '    fill: all',
            '    row:',
            '      "Text": |',
            `        'A #1'`,
            '  - table: shop',
            '    fill: all',
            '',
        ].join('\n'));
    });

    test('are written with the names of the tables as MigQL reads them', () => {
        expect(snippetText({ name: 's', parts: creates('Wish') }, 'm', 'U').split('\n').slice(-6)).toEqual(['testdata:', '  - table: "Wish"', '    fill: all', '  - table: "Wish"', '    fill: required', '']);
    });
});
