import { describe, expect, test } from 'vitest';
import { fileName, newUid, snippetText, stampsFor, testEntries } from '../../src/make/files.js';
import type { GeneratedSnippet } from '../../src/make/order.js';
import type { GeneratedPart } from '../../src/make/parts.js';
import type { ForeignKey, Table } from '@openbrod/migace-core';
import { column, CUSTOMER, ID, model, table } from './models.js';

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

// M7.28-AC-05: two test rows of such a table would take the same row of the parent, and the second one a key that is there.
describe('The test rows of a table whose key is a foreign key', () => {
    const creates = (tableName: string) => [part(`${tableName}-create-table`, 'Creates a table.', { do: 'create table t (id bigint)' }, { owner: tableName, testTable: tableName })];
    const key = (columns: string[], target: string, targetColumns = ['id']): ForeignKey => ({ name: `fk_${columns.join('_')}`, columns, target, targetColumns, onUpdate: 'no action', onDelete: 'no action' });
    const mandatory = (name: string) => column(name, 'bigint', undefined, { nullable: false });
    const PROFILE = table('customer_profile', [mandatory('customer_id'), column('about', 'text')],
        { primaryKey: { name: 'customer_profile_pkey', columns: ['customer_id'] }, foreignKeys: [key(['customer_id'], 'customer')] });
    const entriesOf = (tables: Table[], ...names: string[]) => testEntries({ name: 's', parts: names.flatMap(creates) }, model([CUSTOMER, ...tables]));

    test('get one row of the parent each, with a name, and point to it', () => {
        expect(entriesOf([PROFILE], 'customer_profile')).toEqual([
            { table: 'customer', fill: 'all', as: 'customer_1' },
            { table: 'customer_profile', fill: 'all', refers: [['customer_id', 'customer_1', 'id']] },
            { table: 'customer', fill: 'required', as: 'customer_2' },
            { table: 'customer_profile', fill: 'required', refers: [['customer_id', 'customer_2', 'id']] },
        ]);
    });

    test('the same where a mandatory column with a unique constraint, or with a unique index, is a foreign key', () => {
        const card = table('loyalty_card', [ID, mandatory('customer_id')], { primaryKey: { name: 'loyalty_card_pkey', columns: ['id'] }, uniques: [{ name: 'uq_card_customer', columns: ['customer_id'] }], foreignKeys: [key(['customer_id'], 'customer')] });
        const desk = table('desk', [ID, mandatory('customer_id')], { primaryKey: { name: 'desk_pkey', columns: ['id'] }, foreignKeys: [key(['customer_id'], 'customer')],
            indexes: [{ name: 'ux_desk_customer', unique: true, method: 'btree', columns: ['customer_id'] }] });

        expect(entriesOf([card], 'loyalty_card').map(entry => `${entry.table} ${entry.fill} ${entry.as ?? ''}`.trim())).toEqual(['customer all customer_1', 'loyalty_card all', 'customer required customer_2', 'loyalty_card required']);
        expect(entriesOf([desk], 'desk').filter(entry => entry.as !== undefined)).toHaveLength(2);
    });

    test('a table needs none when the unique column may be empty, when a column of the key is no foreign key, when the index is not unique or holds only some rows, and when the key is not unique at all', () => {
        const plain = [{ table: 't', fill: 'all' }, { table: 't', fill: 'required' }];
        const references = { foreignKeys: [key(['customer_id'], 'customer')] };
        const optional = table('t', [ID, column('customer_id', 'bigint')], { ...references, uniques: [{ name: 'uq', columns: ['customer_id'] }] });
        const withNumber = table('t', [mandatory('customer_id'), mandatory('number')], { ...references, primaryKey: { name: 'pk', columns: ['customer_id', 'number'] } });
        const index = (more: object) => table('t', [ID, mandatory('customer_id')], { ...references, indexes: [{ name: 'ix', unique: true, method: 'btree', columns: ['customer_id'], ...more }] });
        const notUnique = table('t', [ID, mandatory('customer_id')], references);

        for (const each of [optional, withNumber, index({ unique: false }), index({ condition: 'customer_id > 0' }), index({ columns: ['customer_id', 'lower(note)'] }), notUnique]) {
            expect(entriesOf([each], 't')).toEqual(plain);
        }
    });

    test('a key of several columns that are all foreign keys: the rows of the first parent are enough', () => {
        const book = table('book', [ID], { primaryKey: { name: 'book_pkey', columns: ['id'] } });
        const wish = table('wish', [mandatory('customer_id'), mandatory('book_id')], { primaryKey: { name: 'wish_pkey', columns: ['customer_id', 'book_id'] }, foreignKeys: [key(['book_id'], 'book'), key(['customer_id'], 'customer')] });

        expect(entriesOf([book, wish], 'wish')).toEqual([
            { table: 'customer', fill: 'all', as: 'customer_1' },
            { table: 'wish', fill: 'all', refers: [['customer_id', 'customer_1', 'id']] },
            { table: 'customer', fill: 'required', as: 'customer_2' },
            { table: 'wish', fill: 'required', refers: [['customer_id', 'customer_2', 'id']] },
        ]);
    });

    test('a foreign key of several columns points to the row with each of them', () => {
        const edition = table('edition', [mandatory('book_id'), mandatory('number')], { primaryKey: { name: 'edition_pkey', columns: ['book_id', 'number'] } });
        const cover = table('cover', [mandatory('book_id'), mandatory('edition_number')], { primaryKey: { name: 'cover_pkey', columns: ['book_id', 'edition_number'] },
            foreignKeys: [key(['book_id', 'edition_number'], 'edition', ['book_id', 'number'])] });

        expect(entriesOf([edition, cover], 'cover')[1]).toEqual({ table: 'cover', fill: 'all', refers: [['book_id', 'edition_1', 'book_id'], ['edition_number', 'edition_1', 'number']] });
    });

    test('a parent whose own key is a foreign key gets a row of its parent first, and two tables of one snippet count the rows of a parent on', () => {
        const note = table('profile_note', [mandatory('profile_id')], { primaryKey: { name: 'profile_note_pkey', columns: ['profile_id'] }, foreignKeys: [key(['profile_id'], 'customer_profile', ['customer_id'])] });

        expect(entriesOf([PROFILE, note], 'customer_profile', 'profile_note').map(entry => `${entry.table} ${entry.fill}${entry.as ? ` as ${entry.as}` : ''}${(entry.refers ?? []).map(([from, row, to]) => ` ${from}=${row}.${to}`).join('')}`)).toEqual([
            'customer all as customer_1', 'customer_profile all customer_id=customer_1.id',
            'customer required as customer_2', 'customer_profile required customer_id=customer_2.id',
            'customer all as customer_3', 'customer_profile all as customer_profile_1 customer_id=customer_3.id', 'profile_note all profile_id=customer_profile_1.customer_id',
            'customer required as customer_4', 'customer_profile required as customer_profile_2 customer_id=customer_4.id', 'profile_note required profile_id=customer_profile_2.customer_id',
        ]);
    });

    test('a table that points to itself, a table that the model does not have, and a call without a model keep their two rows', () => {
        const person = table('person', [mandatory('id')], { primaryKey: { name: 'person_pkey', columns: ['id'] }, foreignKeys: [key(['id'], 'person')] });
        const plain = (name: string) => [{ table: name, fill: 'all' }, { table: name, fill: 'required' }];

        expect(entriesOf([person], 'person')).toEqual(plain('person'));
        expect(entriesOf([], 'customer_profile')).toEqual(plain('customer_profile'));
        expect(testEntries({ name: 's', parts: creates('customer_profile') })).toEqual(plain('customer_profile'));
    });

    test('two tables whose keys point at each other: each row gets one row of the other table, and the search ends', () => {
        const left = table('left_half', [mandatory('id')], { primaryKey: { name: 'left_pkey', columns: ['id'] }, foreignKeys: [key(['id'], 'right_half')] });
        const right = table('right_half', [mandatory('id')], { primaryKey: { name: 'right_pkey', columns: ['id'] }, foreignKeys: [key(['id'], 'left_half')] });

        expect(entriesOf([left, right], 'left_half').map(entry => `${entry.table}${entry.as ? ` as ${entry.as}` : ''}`)).toEqual(['right_half as right_half_1', 'left_half', 'right_half as right_half_2', 'left_half']);
    });

    test('the name of a row is a plain name also for a table with another kind of name', () => {
        const owner = table('Shop Owner', [ID], { primaryKey: { name: 'owner_pkey', columns: ['id'] } });
        const badge = table('badge', [mandatory('owner_id')], { primaryKey: { name: 'badge_pkey', columns: ['owner_id'] }, foreignKeys: [key(['owner_id'], 'Shop Owner')] });

        expect(entriesOf([owner, badge], 'badge')[0]).toEqual({ table: 'Shop Owner', fill: 'all', as: 'shop_owner_1' });
    });

    test('are written with the name of the row before its fill, and the reference before the values', () => {
        const text = snippetText({ name: 's', parts: creates('customer_profile'), entries: [
            { table: 'customer', fill: 'all', as: 'customer_1', row: [['name', "'Maria Example'"]] },
            { table: 'customer_profile', fill: 'all', refers: [['customer_id', 'customer_1', 'id']], row: [['about', "'Reads a lot'"]] },
            { table: 'Wish', fill: 'required', refers: [['Customer', 'customer_1', 'Id']] },
        ] }, 'm', 'U');

        expect(text.slice(text.indexOf('testdata:'))).toBe([
            'testdata:',
            '  - table: customer',
            '    as: customer_1',
            '    fill: all',
            "    row: { name: 'Maria Example' }",
            '  - table: customer_profile',
            '    fill: all',
            "    row: { customer_id: customer_1.id, about: 'Reads a lot' }",
            '  - table: "Wish"',
            '    fill: required',
            '    row: { "Customer": customer_1."Id" }',
            '',
        ].join('\n'));
    });
});

