import * as fs from 'node:fs';
import * as path from 'node:path';
import { PGLITE } from '@openbrod/migace-postgresql';
import { describe, expect, test } from 'vitest';
import { makeCommand } from '../src/make-command.js';
import { COMMANDS } from '../src/main.js';
import { unreleasedBookshop, mig, withoutDocs } from './support.js';

const MAKE = makeCommand(PGLITE, { now: () => new Date(2026, 11, 6, 9, 5), uid: () => '01BOOKSHOPTEST' });
const WITH_MAKE = [...COMMANDS.filter(command => command.name !== 'make'), MAKE];

/** A change of a file of schema/: the text that is replaced, and its replacement; an empty `from` appends. */
interface SchemaChange { file: string, from: string, to: string }

/** Runs mig make on a copy of the bookshop with the changes, then mig test. The result is the new snippets without docs, by file. */
async function made(changes: SchemaChange[], answers: string[], args: string[] = []): Promise<Record<string, string>> {
    const folder = unreleasedBookshop();
    for (const change of changes) {
        const file = path.join(folder, 'schema', change.file);
        const text = fs.readFileSync(file, 'utf8');
        expect(text).toContain(change.from);
        fs.writeFileSync(file, change.from === '' ? `${text}${change.to}` : text.replace(change.from, change.to));
    }
    const make = await mig(['make', ...args], { cwd: folder, commands: WITH_MAKE, answers: [...answers], env: { NO_COLOR: '1' } });
    expect(make.stderr).not.toContain(': error: ');
    expect(make.stdout).toContain('Run "mig test" to prove the new snippets with data.');
    expect(make.code).toBe(0);
    const proof = await mig(['test'], { cwd: folder });
    expect(proof.stdout.split('\n').filter(line => /FAILED|✗/.test(line))).toEqual([]);
    expect(proof.code).toBe(0);
    const migrations = path.join(folder, 'migrations');
    return Object.fromEntries(fs.readdirSync(migrations).filter(file => file.startsWith('20261206'))
        .map(file => [file, withoutDocs(fs.readFileSync(path.join(migrations, file), 'utf8'))]));
}

const snippet = (migration: string, parts: string[], tables: string[]) => [
    `migration: ${migration}`,
    '',
    'parts:',
    ...parts.flatMap(part => [...part.split('\n'), '']),
    ...(tables.length > 0 ? ['testdata:', ...tables.flatMap(table => [`  - table: ${table}`, '    fill: all', `  - table: ${table}`, '    fill: required']), ''] : []),
].join('\n');

const LOYALTY = '  loyalty_level varchar(10)   not null,\n';

// M6.1-AC-36: each row of the table "What is generated" on the page Generated snippets.
describe('mig make on the bookshop', () => {
    test('a new entity: create table with its key, the action for its foreign key, and its index', async () => {
        expect(await made([
            { file: '101-generated.sql', from: '', to: '\ncreate table wishlist (\n  id bigint not null,\n  customer_id bigint not null,\n  added_at timestamp not null,\n' +
                '  primary key (id),\n  constraint fk_wishlist_customer foreign key (customer_id) references customer\n);\n' },
            { file: '102-indexes.sql', from: '', to: 'create index ix_wishlist_customer on wishlist (customer_id);\n' },
        ], [])).toEqual({ '20261206-0905-wishlist.migql.yaml': snippet('20261206-0905-wishlist', [
            '  - wishlist-create-table:\n      do: |\n        create table wishlist (\n          id bigint not null,\n          customer_id bigint not null,\n' +
                '          added_at timestamp not null,\n          constraint wishlist_pkey primary key (id)\n        )',
            '  - wishlist-add-fk-wishlist-customer:\n      constraint-add-foreign-key: { name: fk_wishlist_customer, table: wishlist, columns: customer_id, references: customer }',
            '  - wishlist-add-ix-wishlist-customer:\n      do: create index ix_wishlist_customer on wishlist (customer_id)',
        ], ['wishlist']) });
    }, 300_000);

    test('a new optional field: add column', async () => {
        expect(await made([{ file: '101-generated.sql', from: LOYALTY, to: `${LOYALTY}  phone         varchar(30),\n` }], []))
            .toEqual({ '20261206-0905-customer.migql.yaml': snippet('20261206-0905-customer', ['  - customer-add-column-phone:\n      do: alter table customer add column phone varchar(30)'], ['customer']) });
    }, 300_000);

    test('a new mandatory field: the column, the rows that exist get the value of the author, then column-set-not-null', async () => {
        expect(await made([{ file: '101-generated.sql', from: LOYALTY, to: `${LOYALTY}  points        integer       not null,\n` }], ['0']))
            .toEqual({ '20261206-0905-customer.migql.yaml': snippet('20261206-0905-customer', [
                '  - customer-add-column-points:\n      do: alter table customer add column points integer',
                '  - customer-fill-points:\n      do: update customer set points = 0 where points is null',
                '  - customer-set-not-null-points:\n      column-set-not-null: { table: customer, column: points }',
            ], ['customer']) });
    }, 300_000);

    test('a longer length: one statement that widens the column', async () => {
        expect(await made([{ file: '101-generated.sql', from: '  title       varchar(200)  not null,', to: '  title       varchar(300)  not null,' }], []))
            .toEqual({ '20261206-0905-book.migql.yaml': snippet('20261206-0905-book', ['  - book-widen-title:\n      do: alter table book alter column title type varchar(300)'], ['book']) });
    }, 300_000);

    test('a field that becomes mandatory: the empty rows get the value of the author, then column-set-not-null', async () => {
        expect(await made([{ file: '101-generated.sql', from: '  review_text varchar(2000),', to: '  review_text varchar(2000)  not null,' }], ["''"]))
            .toEqual({ '20261206-0905-review.migql.yaml': snippet('20261206-0905-review', [
                "  - review-fill-review-text:\n      do: update review set review_text = '' where review_text is null",
                '  - review-set-not-null-review-text:\n      column-set-not-null: { table: review, column: review_text }',
            ], ['review']) });
    }, 300_000);

    test('a new many-to-one: the column, the action for the foreign key, and an index built concurrently', async () => {
        expect(await made([
            { file: '101-generated.sql', from: '  ship_by     date,\n', to: '  ship_by     date,\n  gift_for_id bigint,\n  constraint fk_orders_gift_for foreign key (gift_for_id) references customer,\n' },
            { file: '102-indexes.sql', from: '', to: 'create index ix_orders_gift_for on orders (gift_for_id);\n' },
        ], [])).toEqual({ '20261206-0905-orders.migql.yaml': snippet('20261206-0905-orders', [
            '  - orders-add-column-gift-for-id:\n      do: alter table orders add column gift_for_id bigint',
            '  - orders-add-fk-orders-gift-for:\n      constraint-add-foreign-key: { name: fk_orders_gift_for, table: orders, columns: gift_for_id, references: customer }',
            '  - orders-add-ix-orders-gift-for:\n      do: create index concurrently ix_orders_gift_for on orders (gift_for_id)',
        ], ['orders']) });
    }, 300_000);

    test('a new index and a new constraint in the schema folder: with their names', async () => {
        expect(await made([{ file: '102-indexes.sql', from: '', to: 'create index ix_book_author on book (author);\nalter table book add constraint ck_book_stock check (stock >= 0);\n' }], []))
            .toEqual({ '20261206-0905-book.migql.yaml': snippet('20261206-0905-book', [
                '  - book-add-ck-book-stock:\n      constraint-add-check:\n        name: ck_book_stock\n        table: book\n        check: (stock >= 0)',
                '  - book-add-ix-book-author:\n      do: create index concurrently ix_book_author on book (author)',
            ], []) });
    }, 300_000);

    test('a removed field: drop column, after the author confirms it', async () => {
        expect(await made([{ file: '101-generated.sql', from: '  ship_by     date,\n', to: '' }], ['y']))
            .toEqual({ '20261206-0905-orders.migql.yaml': snippet('20261206-0905-orders', ['  - orders-drop-column-ship-by:\n      do: alter table orders drop column ship_by'], ['orders']) });
    }, 300_000);
});

// M6.1-AC-18, M6.1-AC-19
describe('mig make on the bookshop with a column that has a new name', () => {
    const RENAMED = [
        { file: '101-generated.sql', from: '  review_text varchar(2000),', to: "  remark      varchar(2000) default '',\n" },
        { file: '102-indexes.sql', from: '', to: 'create index ix_review_remark on review (remark);\n' },
    ];

    test('yes, it is a rename: the action column-rename, then what the column has besides its new name', async () => {
        expect(await made(RENAMED, ['y'])).toEqual({ '20261206-0905-review.migql.yaml': snippet('20261206-0905-review', [
            // M7.21-AC-10: the rename says what its new column has.
            '  - review-rename-column-review-text:\n      column-rename: { table: review, from: review_text, to: remark }\n      new-column:\n        - alter table review add column remark varchar(2000)',
            "  - review-set-default-remark:\n      do: alter table review alter column remark set default ''",
            '  - review-add-ix-review-remark:\n      do: create index concurrently ix_review_remark on review (remark)',
        ], ['review']) });
    }, 300_000);

    test('no, it is another column: the new one is added and the old one removed, after its own question', async () => {
        expect(await made(RENAMED, ['n', 'y'])).toEqual({ '20261206-0905-review.migql.yaml': snippet('20261206-0905-review', [
            "  - review-add-column-remark:\n      do: alter table review add column remark varchar(2000) default ''",
            '  - review-add-ix-review-remark:\n      do: create index concurrently ix_review_remark on review (remark)',
            // M7.28-AC-06: what removes data stands last.
            '  - review-drop-column-review-text:\n      do: alter table review drop column review_text',
        ], ['review']) });
    }, 300_000);
});

const STOCK = '  stock       integer       not null,\n';

// M6.4-AC-12
describe('mig make on the bookshop with a new column that has a check on a list of values', () => {
    test('gives the test row the first value of the list, without an LLM and without a question, and mig test passes', async () => {
        const format = "  format      varchar(10)   constraint ck_book_format check (format in ('PAPER', 'EBOOK')),\n";

        expect(await made([{ file: '101-generated.sql', from: STOCK, to: `${STOCK}${format}` }], [])).toEqual({ '20261206-0905-book.migql.yaml': [
            'migration: 20261206-0905-book',
            '',
            'parts:',
            '  - book-add-column-format:',
            '      do: alter table book add column format varchar(10)',
            '',
            '  - book-add-ck-book-format:',
            '      constraint-add-check:',
            '        name: ck_book_format',
            '        table: book',
            "        check: (format IN ('PAPER', 'EBOOK'))",
            '',
            'testdata:',
            '  - table: book',
            '    fill: all',
            "    row: { format: 'PAPER' }",
            '  - table: book',
            '    fill: required',
            '',
        ].join('\n') });
    }, 300_000);

    // M6.4-AC-10
    test('asks the author for a value when the check tells none, until the row passes', async () => {
        const code = '  code        varchar(10)   constraint ck_book_code check (code = upper(code) and code <> lower(code)),\n';

        const snippets = await made([{ file: '101-generated.sql', from: STOCK, to: `${STOCK}${code}` }], ["'abc'", "'B-1'"]);

        expect(snippets['20261206-0905-book.migql.yaml']).toContain("testdata:\n  - table: book\n    fill: all\n    row: { code: 'B-1' }\n  - table: book\n    fill: required\n");
    }, 300_000);

    // M6.4-AC-11
    test('fails without a terminal when the check tells no value, and writes no file', async () => {
        const folder = unreleasedBookshop();
        const file = path.join(folder, 'schema', '101-generated.sql');
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(STOCK, `${STOCK}  code        varchar(10)   constraint ck_book_code check (code = upper(code) and code <> lower(code)),\n`));

        const { code, stderr } = await mig(['make'], { cwd: folder, commands: WITH_MAKE, env: { NO_COLOR: '1' } });

        expect(stderr).toContain('mig make: a test row of book (fill: all) does not pass the check ck_book_code, ' +
            '(((code)::text = upper((code)::text)) AND ((code)::text <> lower((code)::text))), and there is no value for code. No file was written. Run mig make in a terminal to give the value.\n');
        expect(code).toBe(2);
        expect(fs.readdirSync(path.join(folder, 'migrations')).filter(name => name.startsWith('20261206'))).toEqual([]);
    }, 300_000);
});

// M6.1-AC-37
describe('mig make on the bookshop without the snippet order-status', () => {
    test('writes the snippet; once the author adds the rows of the new table, nothing is left to generate and mig test passes', async () => {
        const folder = unreleasedBookshop();
        const migrations = path.join(folder, 'migrations');
        // The repair refers to the parts of order-status, so it goes with it.
        fs.rmSync(path.join(migrations, '20260518-1000-order-status.migql.yaml'));
        fs.rmSync(path.join(migrations, '20260622-0900-repair-order-status.migql.yaml'));

        const first = await mig(['make', 'order-status'], { cwd: folder, commands: WITH_MAKE, answers: ['5'], env: { NO_COLOR: '1' } });
        // The objects of schema/ need orders.status_id; before the new snippet they cannot be installed, and they are left to schema/.
        expect(first.stdout).toMatch(/1\.0\.0 +migrated: \d+ snippets, \d+ parts +ok\n {2}note: the objects of schema\/ could not be installed/);
        const file = path.join(migrations, '20261206-0905-order-status.migql.yaml');
        expect(withoutDocs(fs.readFileSync(file, 'utf8'))).toBe(snippet('20261206-0905-order-status', [
            '  - order-status-create-table:\n      do: |\n        create table order_status (\n          id bigint not null,\n          code varchar(20) not null,\n' +
                '          label varchar(50) not null,\n          constraint order_status_pkey primary key (id),\n          constraint uq_order_status_code unique (code)\n        )',
            '  - orders-add-column-status-id:\n      do: alter table orders add column status_id bigint',
            '  - orders-fill-status-id:\n      do: update orders set status_id = 5 where status_id is null',
            '  - orders-set-not-null-status-id:\n      column-set-not-null: { table: orders, column: status_id }',
            '  - orders-add-fk-orders-status:\n      constraint-add-foreign-key: { name: fk_orders_status, table: orders, columns: status_id, references: order_status }',
        ], ['order_status', 'orders']));
        // The new table is empty on the baseline, so the orders point to no status: the author must add the rows.
        expect(first.stdout).toMatch(/check +migrated: stopped +FAILED\n {2}✗ 20261206-0905-order-status, part orders-add-fk-orders-status failed on baseline 1\.0\.0\n/);
        expect(first.stdout).toContain('The new snippets fail on the baseline. Correct them, then run mig test.');
        expect(first.code).toBe(1);

        const statuses = ["{ id: 1, code: 'OPEN', label: 'Open' }", "{ id: 2, code: 'PAID', label: 'Paid' }", "{ id: 3, code: 'SHIPPED', label: 'Shipped' }",
            "{ id: 4, code: 'CANCELLED', label: 'Cancelled' }", "{ id: 5, code: 'UNKNOWN', label: 'Unknown' }"];
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('  - orders-add-column-status-id:',
            `  - add-statuses:\n      insert:\n        into: order_status\n        rows:\n${statuses.map(row => `          - ${row}\n`).join('')}\n  - orders-add-column-status-id:`));

        const again = await mig(['make'], { cwd: folder, commands: WITH_MAKE, env: { NO_COLOR: '1' } });
        expect(again.stdout).toContain('Nothing to generate: the snippets reach schema/.');
        expect(again.code).toBe(0);
        const proof = await mig(['test'], { cwd: folder });
        expect(proof.stdout.split('\n').filter(line => /FAILED|✗/.test(line))).toEqual([]);
        expect(proof.code).toBe(0);
    }, 300_000);
});

// M6.4-AC-18
describe('mig make on new tables in a ring in which no row can be the first', () => {
    test('names the tables and the foreign keys, and writes no file', async () => {
        const folder = unreleasedBookshop();
        fs.writeFileSync(path.join(folder, 'schema/110-shelves.sql'), ['create table shelf (id bigint primary key, top_box_id bigint not null);',
            'create table box (id bigint primary key, shelf_id bigint not null constraint fk_box_shelf references shelf);', 'alter table shelf add constraint fk_shelf_box foreign key (top_box_id) references box;'].join('\n'));
        const before = fs.readdirSync(path.join(folder, 'migrations'));

        const { code, stderr } = await mig(['make', '--batch'], { cwd: folder, commands: WITH_MAKE, env: { NO_COLOR: '1' } });

        expect(code).toBe(1);
        expect(stderr).toContain('mig make: the new tables cannot have rows: the tables box, shelf refer to each other with the foreign keys fk_box_shelf, fk_shelf_box, which can neither be empty nor be ' +
            'checked at the end of a transaction. No row can be the first. Let a column of one of them be empty, or make one deferrable. No file was written.\n');
        expect(fs.readdirSync(path.join(folder, 'migrations'))).toEqual(before);
    });

    test('with a foreign key that can wait, writes one snippet that mig test proves', async () => {
        const written = await made([{ file: '101-generated.sql', from: '', to: ['', 'create table shelf (id bigint primary key, top_box_id bigint not null);',
            'create table box (id bigint primary key, shelf_id bigint not null constraint fk_box_shelf references shelf);', 'alter table shelf add constraint fk_shelf_box foreign key (top_box_id) references box deferrable;', ''].join('\n') }], []);

        expect(Object.keys(written)).toEqual(['20261206-0905-box.migql.yaml']);
    });
});
