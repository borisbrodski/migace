import { describe, expect, test } from 'vitest';
import { fileName, newUid, snippetText, stampsFor } from '../../src/make/files.js';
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

    test('writes the parameters of an action in block form when they do not fit on one line or hold a comma', () => {
        const snippet: GeneratedSnippet = { name: 'review', parts: [
            part('review-add-check', 'Adds a check.', { action: 'constraint-add-check', parameters: [['name', 'ck'], ['table', 'review'], ['check', '(stars IN (1, 2))']] }),
            part('review-add-fk', 'Adds a key.', { action: 'constraint-add-foreign-key', parameters: [['name', 'fk'], ['table', 'review'], ['columns', '[book_id, currency]'], ['references', 'price']] }),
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
            '      constraint-add-foreign-key: { name: fk, table: review, columns: [book_id, currency], references: price }',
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
