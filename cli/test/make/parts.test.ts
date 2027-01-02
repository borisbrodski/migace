import { describe, expect, test } from 'vitest';
import type { Change } from '../../src/make/changes.js';
import { ADMINISTRATOR_TEXTS } from '@openbrod/migace-migql';
import { type GeneratedPart, partsOf, type Questions } from '../../src/make/parts.js';
import { postgresqlType } from '../../src/make/sql.js';
import { TODO } from '../../src/make/todos.js';
import { column, CUSTOMER, ID, model, table } from './models.js';

/** Questions that the test answers; a question without an answer gets none, as without a terminal. */
function answers(given: { values?: Record<string, string>, renames?: Record<string, boolean>, removals?: Record<string, boolean>, conversions?: Record<string, string> } = {}): Questions & { asked: string[] } {
    const asked: string[] = [];
    return {
        asked,
        valueForRows: async (tableName, target) => { asked.push(`value ${tableName}.${target.name}`); return given.values?.[`${tableName}.${target.name}`]; },
        isRename: async (from, to) => { asked.push(`rename ${from} ${to}`); return given.renames?.[`${from} ${to}`]; },
        confirmRemoval: async what => { asked.push(`remove ${what}`); return given.removals?.[what]; },
        conversion: async (tableName, columnName) => { asked.push(`convert ${tableName}.${columnName}`); return given.conversions?.[`${tableName}.${columnName}`]; },
        valueForCheck: async () => undefined,
    };
}

/** A, the schema that the changes lead to: a foreign key to the primary key of a table names no columns of it. */
const SCHEMA = model([CUSTOMER, table('book', [ID, column('isbn', 'character varying', '20')], { primaryKey: { name: 'book_pkey', columns: ['id'] } })]);

/** The parts without their docs, which another test compares. */
async function partsFor(changes: Change[], questions = answers()): Promise<Array<Omit<GeneratedPart, 'doc'>>> {
    return (await partsOf(changes, questions, SCHEMA)).map(part => Object.fromEntries(Object.entries(part).filter(([key]) => key !== 'doc')) as Omit<GeneratedPart, 'doc'>);
}

const body = async (change: Change, questions = answers()) => (await partsFor([change], questions)).map(part => [part.name, part.body, ...(part.todo ? [part.todo] : [])]);

const LEVEL = column('loyalty_level', 'character varying', '10');
const REVIEW = table('review', [ID, column('book_id', 'bigint', undefined, { nullable: false }), column('stars', 'integer', undefined, { nullable: false }), column('note', 'character varying', '2000')], {
    primaryKey: { name: 'review_pkey', columns: ['id'] },
    uniques: [{ name: 'uq_review_book', columns: ['book_id', 'id'] }],
    checks: [{ name: 'review_stars_check', expression: '((stars >= 1) AND (stars <= 5))' }],
    foreignKeys: [{ name: 'fk_review_book', columns: ['book_id'], target: 'book', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'cascade' }],
    indexes: [{ name: 'ix_review_book', unique: false, method: 'btree', columns: ['book_id'] }],
});

// M7.41-AC-08
describe('The comment of a constraint, an index, a sequence and a type', () => {
    test.each([
        [{ what: 'constraint', table: 'book', name: 'ck_pages', comment: "it's at least a page" }, 'book-comment-ck-pages', "comment on constraint ck_pages on book is 'it''s at least a page'"],
        [{ what: 'index', name: 'ix_pages', comment: 'by size' }, 'ix-pages-comment', "comment on index ix_pages is 'by size'"],
        [{ what: 'sequence', name: 'book_seq' }, 'book-seq-comment', 'comment on sequence book_seq is null'],
        [{ what: 'type', name: 'cover', comment: 'how it is bound' }, 'cover-comment', "comment on type cover is 'how it is bound'"],
        [{ what: 'domain', name: 'isbn', comment: 'the number' }, 'isbn-comment', "comment on domain isbn is 'the number'"],
    ] as const)('%o is one native part', async (change, partName, sql) => {
        expect(await body({ kind: 'comment-on', ...change })).toEqual([[partName, { native: sql }]]);
    });
});

// M7.41-AC-06
describe('An identity with options', () => {
    const OPTIONS = { start: '1000', increment: '10', min: '1', max: '9223372036854775807', cache: '1', cycle: false };
    const PLAIN = { start: '1', increment: '1', min: '1', max: '9223372036854775807', cache: '1', cycle: false };
    const numbered = (identityOptions: typeof OPTIONS) => ({ ...ID, identity: 'always' as const, identityOptions });

    test('is written with them in a new table and in a new column, and without a word where they are the ones that PostgreSQL gives', async () => {
        const create = async (options: typeof OPTIONS) => ((await partsFor([{ kind: 'create-table', table: table('invoice', [numbered(options)]) }]))[0].body as { native: string }).native;

        expect(await create(OPTIONS)).toContain('id bigint generated always as identity (start with 1000 increment by 10) not null');
        expect(await create(PLAIN)).toContain('id bigint generated always as identity not null');
        expect(await create({ ...PLAIN, min: '-5', max: '500', cache: '20', cycle: true })).toContain('generated always as identity (minvalue -5 maxvalue 500 cache 20 cycle) not null');
    });

    test('that a column gets is added with them', async () => {
        expect(await body({ kind: 'change-identity', table: 'customer', column: 'id', to: 'by default', options: OPTIONS }))
            .toEqual([['customer-add-identity-id', { native: 'alter table customer alter column id add generated by default as identity (start with 1000 increment by 10)' }]]);
    });

    test('whose options change is altered, one word for each option that differs', async () => {
        expect(await body({ kind: 'identity-options', table: 'customer', column: 'id', from: PLAIN, to: { ...OPTIONS, cycle: true, max: '999' } }))
            .toEqual([['customer-identity-options-id', { native: 'alter table customer alter column id set start with 1000 set increment by 10 set maxvalue 999 set cycle' }]]);
        expect(await body({ kind: 'identity-options', table: 'customer', column: 'id', from: { ...PLAIN, cycle: true }, to: PLAIN }))
            .toEqual([['customer-identity-options-id', { native: 'alter table customer alter column id set no cycle' }]]);
    });
});

// M7.41-AC-04: found by the tester on 1 January 2027. mig make wrote the constraint without the option, the proof compared what the
// model had words for, and the option was gone in every upgraded database.
describe('A constraint or an index with an option that MigQL has no word for', () => {
    const one = async (change: Change) => (await partsFor([change]))[0].body;

    test('a key is MigQL where its definition is the plain one, and SQL with the whole definition where it says more', async () => {
        expect(await one({ kind: 'add-unique', table: 'customer', constraint: { name: 'uq_mail', columns: ['mail'], definition: 'UNIQUE (mail)' } }))
            .toEqual({ do: 'alter table customer add constraint uq_mail unique (mail)' });
        expect(await one({ kind: 'add-unique', table: 'customer', constraint: { name: 'uq_mail', columns: ['mail'], definition: 'UNIQUE (mail) DEFERRABLE INITIALLY DEFERRED' } }))
            .toEqual({ native: 'alter table customer add constraint uq_mail UNIQUE (mail) DEFERRABLE INITIALLY DEFERRED' });
        expect(await one({ kind: 'add-primary-key', table: 'customer', constraint: { name: 'customer_pkey', columns: ['id'], definition: 'PRIMARY KEY (id) INCLUDE (name)' } }))
            .toEqual({ native: 'alter table customer add constraint customer_pkey PRIMARY KEY (id) INCLUDE (name)' });
    });

    test('a foreign key is the action where its definition is the plain one, with its rule for a delete, and SQL with the whole definition where it says more', async () => {
        const key = (definition: string, onDelete = 'no action') => ({ kind: 'add-foreign-key' as const, table: 'book', foreignKey: { name: 'fk_book_customer', columns: ['isbn'], target: 'customer', targetColumns: ['id'], onUpdate: 'no action', onDelete, definition } });

        expect(await one(key('FOREIGN KEY (isbn) REFERENCES customer(id)'))).toMatchObject({ action: 'constraint-add-foreign-key' });
        expect(await one(key('FOREIGN KEY (isbn) REFERENCES customer(id) ON DELETE SET NULL', 'set null'))).toMatchObject({ action: 'constraint-add-foreign-key' });
        expect(await one(key('FOREIGN KEY (isbn) REFERENCES customer(id) MATCH FULL'))).toEqual({ native: 'alter table book add constraint fk_book_customer FOREIGN KEY (isbn) REFERENCES customer(id) MATCH FULL' });
        expect(await one(key('FOREIGN KEY (isbn) REFERENCES customer(id) ON DELETE SET NULL (isbn)', 'set null')))
            .toEqual({ native: 'alter table book add constraint fk_book_customer FOREIGN KEY (isbn) REFERENCES customer(id) ON DELETE SET NULL (isbn)' });
    });

    test('a check keeps what stands beside its expression', async () => {
        const check = (definition: string): Change => ({ kind: 'add-check', table: 'book', check: { name: 'ck_id', expression: '(id > 0)', definition } });

        expect(await one(check('CHECK (…)'))).toMatchObject({ action: 'constraint-add-check' });
        expect(await one(check('CHECK (…) NO INHERIT'))).toEqual({ native: 'alter table book add constraint ck_id check (id > 0) NO INHERIT' });
    });

    test('an index keeps what stands around its columns', async () => {
        const index = (definition: string, more: object = {}): Change => ({ kind: 'add-index', table: 'book', index: { name: 'ix_isbn', unique: false, method: 'btree', columns: ['isbn'], definition, ...more } });

        expect(await one(index('USING btree (…)'))).toEqual({ do: 'create index concurrently ix_isbn on book (isbn)' });
        expect(await one(index('USING btree (…) INCLUDE (id)'))).toEqual({ native: 'create index ix_isbn on book USING btree (isbn) INCLUDE (id)' });
        expect(await one(index("USING btree (…) WITH (fillfactor='70')", { unique: true, condition: '(isbn IS NOT NULL)' })))
            .toEqual({ native: "create unique index ix_isbn on book USING btree (isbn) WITH (fillfactor='70') where (isbn IS NOT NULL)" });
    });

    test('a new table has such a key and such a check in its statement, which is SQL then', async () => {
        const shelf = table('shelf', [ID, column('place', 'text')], {
            primaryKey: { name: 'shelf_pkey', columns: ['id'], definition: 'PRIMARY KEY (id)' },
            uniques: [{ name: 'uq_place', columns: ['place'], definition: 'UNIQUE (place) DEFERRABLE' }],
            checks: [{ name: 'ck_place', expression: "(place <> ''::text)", definition: 'CHECK (…) NO INHERIT' }],
        });

        const body = await one({ kind: 'create-table', table: shelf }) as { native: string };

        expect(body.native).toContain('constraint shelf_pkey primary key (id)');
        expect(body.native).toContain('constraint uq_place UNIQUE (place) DEFERRABLE');
        expect(body.native).toContain("constraint ck_place check (place <> ''::text) NO INHERIT");
    });

    test('a new table whose keys and checks are plain is MigQL, as before', async () => {
        const shelf = table('shelf', [ID, column('place', 'text')], {
            primaryKey: { name: 'shelf_pkey', columns: ['id'], definition: 'PRIMARY KEY (id)' }, uniques: [{ name: 'uq_place', columns: ['place'], definition: 'UNIQUE (place)' }],
        });

        expect(Object.keys(await one({ kind: 'create-table', table: shelf }))).toEqual(['do']);
    });
});

// M7.41-AC-01
describe('A partition that mig make leaves to a person', () => {
    test.each([
        ['comes', 'sale_2027 is a partition in schema/, and the database that the snippets reach has no such table'],
        ['goes', 'sale_2027 is a partition in the database that the snippets reach, and schema/ has no such table'],
        ['changes', 'sale_2027 is partitioned, or a partition, in schema/ or in the database that the snippets reach, and not in the other'],
    ] as const)('that %s is one part with a todo, whose statement stands for the one to write', async (what, says) => {
        const [part] = await partsFor([{ kind: 'partition-by-hand', table: 'sale_2027', what }]);

        expect(part.name).toBe('sale-2027-partition');
        expect(part.todo).toBe(`Write this part by hand. ${says}. MIG-Ace knows that a table is a partition and not of which table or for which rows, so it writes no statement for it. `
            + 'Put the statement here as native SQL, such as create table … partition of … for values …, or alter table … attach partition, in place of the one that is there');
        expect(part.body).toEqual({ native: "select 'the statement for the partition sale_2027 is to write'" });
    });
});

describe('An index on a partitioned table', () => {
    const SALE = { ...table('sale', [ID, column('sold', 'date')]), partitioned: true as const };
    const index = { name: 'ix_sale_sold', unique: false, method: 'btree', columns: ['sold'] };

    test('is written without concurrently, which PostgreSQL has not for such a table, and its doc says why and names the three steps for a large table', async () => {
        const [part] = await partsOf([{ kind: 'add-index', table: 'sale', index }], answers(), model([SALE]));

        expect(part.body).toEqual({ do: 'create index ix_sale_sold on sale (sold)' });
        expect(part.doc).toContain('The table is partitioned, and PostgreSQL builds no index of such a table while it is written: the table takes no write until the index is built. '
            + 'For a large table, build it in three steps as the manual of PostgreSQL says: create index on only the table, create index concurrently on each partition, and alter index … attach partition for each.');
    });

    test('on an ordinary table is built while the table is written, as before', async () => {
        const [part] = await partsOf([{ kind: 'add-index', table: 'sale', index }], answers(), model([table('sale', [ID, column('sold', 'date')])]));

        expect(part.body).toEqual({ do: 'create index concurrently ix_sale_sold on sale (sold)' });
        expect(part.doc).not.toContain('partitioned');
    });
});

// Found by the tester on 1 January 2027: a field with an enum got another name and the enum one more constant, and the new
// check was written before the rename of its column, which did not exist yet.
describe('A new check', () => {
    test('needs the columns that it names, so that it stands behind the rename that gives one of them its name', async () => {
        const [part] = await partsFor([{ kind: 'add-check', table: 'orders', check: { name: 'orders_state_check', expression: "((state)::text = ANY (ARRAY['NEW'::text, 'PAID'::text]))", columns: ['state'] } }]);

        expect(part.requires.filter(need => /^(table|column):/.test(need))).toEqual(['table:orders', 'column:orders.state']);
    });

    test('whose columns the reader did not say needs its table alone, as before', async () => {
        const [part] = await partsFor([{ kind: 'add-check', table: 'orders', check: { name: 'orders_total_check', expression: '(total >= 0)' } }]);

        expect(part.requires.filter(need => /^(table|column):/.test(need))).toEqual(['table:orders']);
    });
});

// M7.40-AC-09
describe('A column of the type oid whose type changes', () => {
    const lob = (to: ReturnType<typeof column>, from = column('notes', 'oid')): Change => ({ kind: 'change-type', table: 'customer', column: 'notes', from, to, wider: false });
    const partOf = async (change: Change, questions = answers()) => (await partsFor([change], questions))[0];

    test.each([
        ['a text', column('notes', 'character varying', '4000'), "alter table customer alter column notes type character varying(4000) using convert_from(lo_get(notes), 'UTF8')"],
        ['a text without a length', column('notes', 'text'), "alter table customer alter column notes type text using convert_from(lo_get(notes), 'UTF8')"],
        ['bytes', column('notes', 'bytea'), 'alter table customer alter column notes type bytea using lo_get(notes)'],
    ])('to %s reads the content of the large object, in a native part with a todo, and is never the plain cast', async (_, to, statement) => {
        const part = await partOf(lob(to));

        expect(part.body).toEqual({ native: statement });
        expect(part.todo).toBe(TODO.largeObject.text('customer', 'notes', 'oid', postgresqlType(to)));
    });

    test.each([
        ['a text', column('notes', 'text'), "alter table customer alter column notes type oid using lo_from_bytea(0, convert_to(notes, 'UTF8'))"],
        ['bytes', column('notes', 'bytea'), 'alter table customer alter column notes type oid using lo_from_bytea(0, notes)'],
    ])('from %s writes a large object for each value', async (_, from, statement) => {
        const part = await partOf(lob(column('notes', 'oid'), from));

        expect(part.body).toEqual({ native: statement });
        expect(part.todo).toBe(TODO.largeObject.text('customer', 'notes', postgresqlType(from), 'oid'));
    });

    test('is a todo for a person also where somebody answers the question for a conversion, which is not asked', async () => {
        let asked = 0;
        const part = await partOf(lob(column('notes', 'text')), { ...answers(), conversion: async () => { asked++; return ''; } });

        expect(asked).toBe(0);
        expect(part.todo).toContain('Say whether customer.notes holds large objects.');
    });

    test('to a type that is neither a text nor bytes keeps the question of every change of a type: a number stays a number', async () => {
        const part = await partOf(lob(column('notes', 'bigint')));

        expect(part.todo).toBe(TODO.type.text('customer', 'notes', 'oid', 'bigint'));
    });
});

// M6.1-AC-05
describe('The parts of a new table', () => {
    test('are create table with its columns, keys and checks, then the action for each foreign key, then each index', async () => {
        expect(await body({ kind: 'create-table', table: REVIEW })).toEqual([
            ['review-create-table', { do: [
                'create table review (',
                '  id bigint not null,',
                '  book_id bigint not null,',
                '  stars integer not null,',
                '  note varchar(2000),',
                '  constraint review_pkey primary key (id),',
                '  constraint uq_review_book unique (book_id, id),',
                '  constraint review_stars_check check ((stars >= 1) AND (stars <= 5))',
                ')',
            ].join('\n') }],
            ['review-add-fk-review-book', { action: 'constraint-add-foreign-key', parameters: [['name', 'fk_review_book'], ['table', 'review'], ['columns', 'book_id'], ['references', 'book'], ['on-delete', 'cascade']] }],
            ['review-add-ix-review-book', { do: 'create index ix_review_book on review (book_id)' }],
        ]);
    });

    test('with a default that MigQL cannot say is native, and so is an index on an expression or with an order', async () => {
        const special = table('token', [ID, column('small', 'smallint'), column('id2', 'uuid', undefined, { default: 'gen_random_uuid()' })], {
            indexes: [{ name: 'ix_token_lower', unique: false, method: 'btree', columns: ['lower((id2)::text)'] }, { name: 'ix_token_small', unique: false, method: 'btree', columns: ['small DESC'] }],
        });

        expect(await body({ kind: 'create-table', table: special })).toEqual([
            ['token-create-table', { native: 'create table token (\n  id bigint not null,\n  small smallint,\n  id2 uuid default gen_random_uuid()\n)' }],
            ['token-add-ix-token-lower', { native: 'create index ix_token_lower on token using btree (lower((id2)::text))' }],
            ['token-add-ix-token-small', { native: 'create index ix_token_small on token using btree (small DESC)' }],
        ]);
    });

    test('with a type that MigQL does not know by name stays MigQL: MigQL passes the name of a type on', async () => {
        expect((await body({ kind: 'create-table', table: table('token', [column('small', 'smallint'), column('kind', 'customer_kind')]) }))[0])
            .toEqual(['token-create-table', { do: 'create table token (\n  small smallint,\n  kind customer_kind\n)' }]);
    });

    test('with an array is native: the parser of MigQL decides', async () => {
        expect((await body({ kind: 'create-table', table: table('token', [column('tags', 'character varying[]', '10'), column('seen', 'timestamp with time zone[]', '3')]) }))[0])
            .toEqual(['token-create-table', { native: 'create table token (\n  tags character varying(10)[],\n  seen timestamp(3) with time zone[]\n)' }]);
    });

    test('with a column that the database numbers or computes is native', async () => {
        const invoice = table('invoice', [{ ...ID, identity: 'by default' }, column('net', 'integer'), column('gross', 'integer', undefined, { generated: '(net * 2)' })]);

        expect((await body({ kind: 'create-table', table: invoice }))[0])
            .toEqual(['invoice-create-table', { native: 'create table invoice (\n  id bigint generated by default as identity not null,\n  net integer,\n  gross integer generated always as (net * 2) stored\n)' }]);
    });

    test('a foreign key says which table it points to, and whether a row can be inserted before the row it points to: for the order of the test rows', async () => {
        const item = table('order_item', [ID, column('order_id', 'bigint', undefined, { nullable: false }), column('gift_for', 'bigint')], { foreignKeys: [
            { name: 'fk_order', columns: ['order_id'], target: 'orders', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'no action' },
            { name: 'fk_gift', columns: ['order_id', 'gift_for'], target: 'customer', targetColumns: ['id', 'id'], onUpdate: 'no action', onDelete: 'no action' },
        ] });
        const parts = await partsOf([{ kind: 'create-table', table: item }, { kind: 'add-foreign-key', table: 'unknown', foreignKey: item.foreignKeys[0] }], answers(), model([item]));

        expect(parts.map(part => [part.testTable, part.pointsTo])).toEqual([['order_item', undefined], [undefined, { table: 'orders', waits: false }], [undefined, { table: 'customer', waits: true }],
            [undefined, { table: 'orders', waits: true }]]);
    });

    test('with comments: one part for the comment of the table and one for each column with one', async () => {
        const commented = table('wishlist', [ID, column('note', 'text', undefined, { comment: 'Free text' })], { comment: 'Books a customer wants' });

        expect((await body({ kind: 'create-table', table: commented })).slice(1)).toEqual([
            ['wishlist-comment', { native: "comment on table wishlist is 'Books a customer wants'" }],
            ['wishlist-comment-note', { native: "comment on column wishlist.note is 'Free text'" }],
        ]);
    });

    test('with a check on a list of values: written with in, so that PostgreSQL stores the same text again', async () => {
        const stored = "((state)::text = ANY ((ARRAY['NEW'::character varying, 'it''s'::character varying])::text[]))";
        const listed = table('wishlist', [column('state', 'character varying', '10')], { checks: [{ name: 'ck_state', expression: stored }, { name: 'ck_not', expression: stored.replace('= ANY', '<> ALL') }] });

        expect((await body({ kind: 'create-table', table: listed }))[0]).toEqual(['wishlist-create-table', { do: [
            'create table wishlist (',
            '  state varchar(10),',
            "  constraint ck_state check (state IN ('NEW', 'it''s')),",
            "  constraint ck_not check (state NOT IN ('NEW', 'it''s'))",
            ')',
        ].join('\n') }]);
    });

    test('with names that are key words or have upper case: in quotes, also in the actions and in the test data', async () => {
        const wish = table('Wish', [column('left', 'integer'), column('where', 'integer')], {
            foreignKeys: [{ name: 'fk Wish', columns: ['left', 'where'], target: 'book', targetColumns: ['id', 'isbn'], onUpdate: 'no action', onDelete: 'set null' }],
            indexes: [{ name: 'ix_wish', unique: false, method: 'btree', columns: ['"left"', '"where"'] }],
        });

        expect(await body({ kind: 'create-table', table: wish })).toEqual([
            ['wish-create-table', { do: 'create table "Wish" (\n  "left" integer,\n  "where" integer\n)' }],
            ['wish-add-fk-wish', { action: 'constraint-add-foreign-key', parameters: [['name', '"fk Wish"'], ['table', '"Wish"'], ['columns', '["left", "where"]'], ['references', 'book'],
                ['referenced-columns', '[id, isbn]'], ['on-delete', 'set null']] }],
            ['wish-add-ix-wish', { do: 'create index ix_wish on "Wish" ("left", "where")' }],
        ]);
    });
});

// M6.1-AC-06, M6.1-AC-07, M6.1-AC-08, M6.1-AC-21
describe('The parts of a new column', () => {
    test('that may be empty: add column, with its default', async () => {
        expect(await body({ kind: 'add-column', table: 'customer', column: { ...LEVEL, default: "'BRONZE'::character varying" } }))
            .toEqual([['customer-add-column-loyalty-level', { do: "alter table customer add column loyalty_level varchar(10) default 'BRONZE'" }]]);
    });

    test('mandatory with a default: one statement', async () => {
        expect(await body({ kind: 'add-column', table: 'customer', column: { ...LEVEL, nullable: false, default: "'BRONZE'::character varying" } }))
            .toEqual([['customer-add-column-loyalty-level', { do: "alter table customer add column loyalty_level varchar(10) not null default 'BRONZE'" }]]);
    });

    test('mandatory without a default: added empty, the rows get the value of the author, then column-set-not-null', async () => {
        const questions = answers({ values: { 'customer.loyalty_level': "'BRONZE'" } });

        expect(await body({ kind: 'add-column', table: 'customer', column: { ...LEVEL, nullable: false } }, questions)).toEqual([
            ['customer-add-column-loyalty-level', { do: 'alter table customer add column loyalty_level varchar(10)' }],
            ['customer-fill-loyalty-level', { do: "update customer set loyalty_level = 'BRONZE' where loyalty_level is null" }],
            ['customer-set-not-null-loyalty-level', { action: 'column-set-not-null', parameters: [['table', 'customer'], ['column', 'loyalty_level']] }],
        ]);
        expect(questions.asked).toEqual(['value customer.loyalty_level']);
    });

    test('mandatory without a default and without an answer: the fill is a todo with ?', async () => {
        expect((await body({ kind: 'add-column', table: 'customer', column: { ...LEVEL, nullable: false } }))[1]).toEqual(
            ['customer-fill-loyalty-level', { do: 'update customer set loyalty_level = ? where loyalty_level is null' }, 'Choose a value for the rows of customer that exist'],
        );
    });
});

// M6.1-AC-09, M6.1-AC-10, M6.1-AC-11, M6.1-AC-12, M6.1-AC-13
describe('The parts of a changed column', () => {
    const mail = CUSTOMER.columns[2];

    test('that becomes mandatory: the empty rows get a value, then column-set-not-null', async () => {
        expect(await body({ kind: 'set-not-null', table: 'customer', column: { ...mail, nullable: false } }, answers({ values: { 'customer.mail': "''" } }))).toEqual([
            ['customer-fill-mail', { do: "update customer set mail = '' where mail is null" }],
            ['customer-set-not-null-mail', { action: 'column-set-not-null', parameters: [['table', 'customer'], ['column', 'mail']] }],
        ]);
    });

    // Found by the tester on 2 January 2027: empty values are never equal, so a unique constraint allows two rows that differ only
    // in a key while the column is empty. One value for all of them makes them equal, at a customer and not in the proof.
    test('that becomes mandatory and is part of a unique constraint or a unique index: the todo of the fill says that one value for all makes rows equal', async () => {
        const todoOf = async (schema: typeof SCHEMA, table: string, column: string) =>
            (await partsOf([{ kind: 'set-not-null', table, column: { ...schema.tables.find(each => each.name === table)!.columns.find(each => each.name === column)!, nullable: false } }], answers(), schema))[0].todo;
        const constrained = model([REVIEW]);
        const indexed = model([{ ...REVIEW, uniques: [], indexes: [{ name: 'ux_review_note', unique: true, method: 'btree', columns: ['note', 'stars'] }, { name: 'ix_review_book', unique: false, method: 'btree', columns: ['book_id'] }] }]);

        expect(await todoOf(constrained, 'review', 'book_id')).toBe('Choose a value for the rows of review that exist; book_id is part of the unique constraint uq_review_book, and rows that differ '
            + 'only in book_id while it is empty get equal with one value for all, so choose values that differ, or remove such rows in a part before');
        expect(await todoOf(indexed, 'review', 'note')).toContain('; note is part of the unique index ux_review_note, and rows');
        expect(await todoOf(constrained, 'review', 'note')).toBe('Choose a value for the rows of review that exist');
        expect(await todoOf(indexed, 'review', 'book_id')).toBe('Choose a value for the rows of review that exist');
    });

    test('that may become empty, gets or loses a default', async () => {
        expect(await body({ kind: 'drop-not-null', table: 'customer', column: 'mail' })).toEqual([['customer-drop-not-null-mail', { do: 'alter table customer alter column mail drop not null' }]]);
        // The test data covers the table again: it needs a row in which the column is empty.
        expect((await partsFor([{ kind: 'drop-not-null', table: 'customer', column: 'mail' }]))[0].testTable).toBe('customer');
        expect(await body({ kind: 'set-default', table: 'customer', column: 'mail', default: "''::character varying" })).toEqual([['customer-set-default-mail', { do: "alter table customer alter column mail set default ''" }]]);
        expect(await body({ kind: 'set-default', table: 'customer', column: 'id', default: "nextval('bookshop_seq'::regclass)" }))
            .toEqual([['customer-set-default-id', { native: "alter table customer alter column id set default nextval('bookshop_seq'::regclass)" }]]);
        expect(await body({ kind: 'drop-default', table: 'customer', column: 'mail' })).toEqual([['customer-drop-default-mail', { do: 'alter table customer alter column mail drop default' }]]);
    });

    test('with a wider type: one statement, no question', async () => {
        const questions = answers();

        expect(await body({ kind: 'change-type', table: 'customer', column: 'mail', from: mail, to: { ...mail, typeDetails: '500' }, wider: true }, questions))
            .toEqual([['customer-widen-mail', { do: 'alter table customer alter column mail type varchar(500)' }]]);
        expect(questions.asked).toEqual([]);
    });

    // M7.39-AC-07: PostgreSQL converts such a time with the zone of the session. The question that matters is in which zone the times were written.
    describe('between a time without a zone and a time with one', () => {
        const created = (type: string) => column('created_at', type);
        const toZoned: Change = { kind: 'change-type', table: 'orders', column: 'created_at', from: created('timestamp without time zone'), to: created('timestamp with time zone'), wider: true };
        const zoned = (zone: string | undefined): Questions => ({ ...answers(), timeZone: async () => zone });

        test('the author is asked for the zone of the times, and the part converts with it, in either direction', async () => {
            expect(await body(toZoned, zoned('Europe/Berlin')))
                .toEqual([['orders-change-type-created-at', { native: "alter table orders alter column created_at type timestamp with time zone using created_at at time zone 'Europe/Berlin'" }]]);
            expect(await body({ ...toZoned, from: toZoned.to, to: toZoned.from, wider: false }, zoned('UTC')))
                .toEqual([['orders-change-type-created-at', { native: "alter table orders alter column created_at type timestamp without time zone using created_at at time zone 'UTC'" }]]);
        });

        test('without an answer the part has the zone as a ? and a todo that asks for it; the database is never left to take the zone of whoever runs the script', async () => {
            for (const questions of [zoned(undefined), answers(), answers({ conversions: { 'orders.created_at': '' } })]) {
                expect(await body(toZoned, questions)).toEqual([['orders-change-type-created-at',
                    { native: "alter table orders alter column created_at type timestamp with time zone using created_at at time zone '?'" },
                    'Say in which time zone the times of orders.created_at were written, in place of the question mark in the statement, such as Europe/Berlin or UTC. '
                    + 'The type changes from timestamp without time zone to timestamp with time zone, and the zone decides which moment each time becomes']]);
            }
        });

        test('a precision of the time stays in the type, and nothing is asked for another change of a type', async () => {
            const precise: Change = { ...toZoned, to: column('created_at', 'timestamp with time zone', '3') };
            const asked: string[] = [];

            expect((await body(precise, zoned('UTC')))[0][1]).toEqual({ native: "alter table orders alter column created_at type timestamp(3) with time zone using created_at at time zone 'UTC'" });
            await body({ kind: 'change-type', table: 'customer', column: 'mail', from: mail, to: column('mail', 'integer'), wider: false },
                { ...answers({ conversions: { 'customer.mail': '' } }), timeZone: async (table, name) => { asked.push(`${table}.${name}`); return 'UTC'; } });
            expect(asked).toEqual([]);
        });
    });

    test('with another type: confirmed, or converted with using, or a todo', async () => {
        const change: Change = { kind: 'change-type', table: 'customer', column: 'mail', from: mail, to: column('mail', 'integer'), wider: false };

        expect(await body(change, answers({ conversions: { 'customer.mail': '' } }))).toEqual([['customer-change-type-mail', { do: 'alter table customer alter column mail type integer' }]]);
        expect(await body(change, answers({ conversions: { 'customer.mail': 'length(mail)' } })))
            .toEqual([['customer-change-type-mail', { do: 'alter table customer alter column mail type integer using length(mail)' }]]);
        // M7.39-AC-13: an expression that MigQL does not have stays native SQL.
        expect(await body(change, answers({ conversions: { 'customer.mail': "(regexp_replace(mail, '\\D', '', 'g'))::integer" } })))
            .toEqual([['customer-change-type-mail', { native: "alter table customer alter column mail type integer using (regexp_replace(mail, '\\D', '', 'g'))::integer" }]]);
        expect(await body(change)).toEqual([['customer-change-type-mail', { do: 'alter table customer alter column mail type integer' },
            'Confirm the new type of customer.mail, character varying(255) to integer, or give the conversion behind the type, as "using <expression>"']]);
    });
});

// M7.7-AC-11, M7.7-AC-12, M7.7-AC-13
describe('Functions in the parts of mig make', () => {
    const check = (expression: string): Change => ({ kind: 'add-check', table: 'review', check: { name: 'ck', expression } });
    const written = async (expression: string, spellings?: Map<string, string>) =>
        (await partsOf([check(expression)], answers(), SCHEMA, 'short', spellings)).map(part => part.body);

    test('a check that calls substr or char_length is written in MigQL, with that name: PostgreSQL gets the same function again', async () => {
        expect(await written('((char_length(note) > 0) AND (char_length(substr(note, 1, 2)) < 3))')).toEqual([
            { action: 'constraint-add-check', parameters: [['name', 'ck'], ['table', 'review'], ['check', '((char_length(note) > 0) AND (char_length(substr(note, 1, 2)) < 3))']] }]);
    });

    test('a call is written in the spelling that the project uses most, where the choice is free', async () => {
        const spellings = new Map([['coalesce', 'nvl'], ['length', 'len']]);

        expect(await written('((COALESCE(stars, 0) >= 0) AND (length(note) > char_length(note)))', spellings)).toEqual([
            { action: 'constraint-add-check', parameters: [['name', 'ck'], ['table', 'review'], ['check', '((nvl(stars, 0) >= 0) AND (len(note) > char_length(note)))']] }]);
        expect(await written('(COALESCE(stars, 0) >= 0)')).toEqual([
            { action: 'constraint-add-check', parameters: [['name', 'ck'], ['table', 'review'], ['check', '(COALESCE(stars, 0) >= 0)']] }]);
    });

    test('native SQL keeps the names of PostgreSQL', async () => {
        const spellings = new Map([['length', 'len']]);

        expect(await written('(length((note)::text) > 0)', spellings)).toEqual([{ native: 'alter table review add constraint ck check (length((note)::text) > 0)' }]);
    });

    test('a statement under "do" is written in the spelling of the project too', async () => {
        const item = table('item', [ID, column('note', 'text')], { primaryKey: { name: 'item_pkey', columns: ['id'] }, checks: [{ name: 'ck_item', expression: '(length(note) > 0)' }] });

        const [created] = await partsOf([{ kind: 'create-table', table: item }], answers(), model([item]), 'short', new Map([['length', 'len']]));

        expect(created.body).toHaveProperty('do');
        expect((created.body as { do: string }).do).toContain('check (len(note) > 0)');
    });
});

// M6.1-AC-14, M6.1-AC-20
describe('The parts of constraints and indexes', () => {
    test('a check and a foreign key are added with their actions, a unique constraint with add constraint', async () => {
        expect(await body({ kind: 'add-check', table: 'review', check: REVIEW.checks[0] })).toEqual([['review-add-review-stars-check',
            { action: 'constraint-add-check', parameters: [['name', 'review_stars_check'], ['table', 'review'], ['check', '((stars >= 1) AND (stars <= 5))']] }]]);
        expect(await body({ kind: 'add-check', table: 'review', check: { name: 'ck_note', expression: '(length((note)::text) > 0)' } })).toEqual([['review-add-ck-note',
            { native: 'alter table review add constraint ck_note check (length((note)::text) > 0)' }]]);
        // M6.4-AC-04: CURRENT_DATE is a value of MigQL. CURRENT_USER is a value in SQL only; MigQL would read it as the name of a column.
        expect(await body({ kind: 'add-check', table: 'review', check: { name: 'ck_day', expression: '(day <= CURRENT_DATE)' } })).toEqual([['review-add-ck-day',
            { action: 'constraint-add-check', parameters: [['name', 'ck_day'], ['table', 'review'], ['check', '(day <= CURRENT_DATE)']] }]]);
        expect(await body({ kind: 'add-check', table: 'review', check: { name: 'ck_owner', expression: '(owner = CURRENT_USER)' } })).toEqual([['review-add-ck-owner',
            { native: 'alter table review add constraint ck_owner check (owner = CURRENT_USER)' }]]);
        expect(await body({ kind: 'add-check', table: 'review', check: { name: 'ck_state', expression: "((state)::text = ANY ((ARRAY['NEW'::character varying, 'OLD'::character varying])::text[]))" } }))
            .toEqual([['review-add-ck-state', { action: 'constraint-add-check', parameters: [['name', 'ck_state'], ['table', 'review'], ['check', "(state IN ('NEW', 'OLD'))"]] }]]);
        // M7.34-AC-03: the same list as the reader gives it, in the form that it has after a dump and a load, each value with the cast.
        expect(await body({ kind: 'add-check', table: 'review', check: { name: 'ck_state', expression: "((state)::text = ANY (ARRAY[('NEW'::character varying)::text, ('it''s'::character varying)::text]))" } }))
            .toEqual([['review-add-ck-state', { action: 'constraint-add-check', parameters: [['name', 'ck_state'], ['table', 'review'], ['check', "(state IN ('NEW', 'it''s'))"]] }]]);
        expect(await body({ kind: 'add-check', table: 'review', check: { name: 'ck_state', expression: "((state)::text <> ALL (ARRAY[('OLD'::character varying)::text]))" } }))
            .toEqual([['review-add-ck-state', { action: 'constraint-add-check', parameters: [['name', 'ck_state'], ['table', 'review'], ['check', "(state NOT IN ('OLD'))"]] }]]);
        expect(await body({ kind: 'add-check', table: 'review', check: { name: 'ck_state', expression: "(((state)::text = ANY ((ARRAY['NEW'::character varying])::text[])) OR (lower((state)::text) = 'x'::text))" } }))
            .toEqual([['review-add-ck-state', { native: "alter table review add constraint ck_state check ((state IN ('NEW'::character varying)) OR (lower((state)::text) = 'x'::text))" }]]);
        expect(await body({ kind: 'add-foreign-key', table: 'review', foreignKey: { ...REVIEW.foreignKeys[0], targetColumns: ['isbn'], onDelete: 'no action' } })).toEqual([['review-add-fk-review-book',
            { action: 'constraint-add-foreign-key', parameters: [['name', 'fk_review_book'], ['table', 'review'], ['columns', 'book_id'], ['references', 'book'], ['referenced-columns', 'isbn']] }]]);
        expect(await body({ kind: 'add-foreign-key', table: 'review', foreignKey: { ...REVIEW.foreignKeys[0], onUpdate: 'cascade' } })).toEqual([['review-add-fk-review-book',
            { native: 'alter table review add constraint fk_review_book foreign key (book_id) references book (id) on update cascade on delete cascade' }]]);
        // M6.4-AC-16
        expect(await body({ kind: 'add-foreign-key', table: 'review', foreignKey: { ...REVIEW.foreignKeys[0], deferrable: 'initially deferred' } })).toEqual([['review-add-fk-review-book',
            { native: 'alter table review add constraint fk_review_book foreign key (book_id) references book (id) on update no action on delete cascade deferrable initially deferred' }]]);
        expect(await body({ kind: 'add-unique', table: 'review', constraint: REVIEW.uniques[0] }))
            .toEqual([['review-add-uq-review-book', { do: 'alter table review add constraint uq_review_book unique (book_id, id)' }]]);
        expect(await body({ kind: 'add-primary-key', table: 'review', constraint: REVIEW.primaryKey! }))
            .toEqual([['review-add-review-pkey', { do: 'alter table review add constraint review_pkey primary key (id)' }]]);
    });

    test('a new index on a table that exists is built concurrently', async () => {
        expect(await body({ kind: 'add-index', table: 'review', index: REVIEW.indexes[0] }))
            .toEqual([['review-add-ix-review-book', { do: 'create index concurrently ix_review_book on review (book_id)' }]]);
        // A native part runs in a transaction, where an index cannot be built concurrently.
        expect(await body({ kind: 'add-index', table: 'review', index: { ...REVIEW.indexes[0], unique: true, condition: '(stars > 3)' } }))
            .toEqual([['review-add-ix-review-book', { native: 'create unique index ix_review_book on review using btree (book_id) where (stars > 3)' }]]);
        expect(await body({ kind: 'add-index', table: 'review', index: { ...REVIEW.indexes[0], method: 'hash' } }))
            .toEqual([['review-add-ix-review-book', { native: 'create index ix_review_book on review using hash (book_id)' }]]);
    });

    test('renamed natively; a constraint and an index dropped with MigQL', async () => {
        expect(await body({ kind: 'drop-foreign-key', table: 'review', constraint: 'fk_review_book', references: 'book' })).toEqual([['review-drop-fk-review-book', { do: 'alter table review drop constraint fk_review_book' }]]);
        expect(await body({ kind: 'drop-index', table: 'review', index: 'ix_review_book' })).toEqual([['review-drop-ix-review-book', { do: 'drop index ix_review_book' }]]);
        expect(await body({ kind: 'rename-constraint', table: 'review', from: 'fk_a', to: 'fk_b' })).toEqual([['review-rename-fk-a', { native: 'alter table review rename constraint fk_a to fk_b' }]]);
        expect(await body({ kind: 'rename-index', table: 'review', from: 'ix_a', to: 'ix_b' })).toEqual([['review-rename-ix-a', { native: 'alter index ix_a rename to ix_b' }]]);
    });
});

// M6.1-AC-15
describe('The parts of a removal', () => {
    test('confirmed: drop column or drop table, marked as dropping data', async () => {
        const questions = answers({ removals: { 'column customer.mail': true, 'table old_report': true } });
        const parts = await partsFor([{ kind: 'drop-column', table: 'customer', column: 'mail' }, { kind: 'drop-table', table: 'old_report', references: [], frees: [] }], questions);

        expect(parts.map(part => [part.name, part.body, part.dropsData, part.unconfirmed])).toEqual([
            ['customer-drop-column-mail', { do: 'alter table customer drop column mail' }, true, undefined],
            ['old-report-drop-table', { do: 'drop table old_report' }, true, undefined],
        ]);
        expect(questions.asked).toEqual(['remove column customer.mail', 'remove table old_report']);
    });

    test('not confirmed: a todo that names it; without anybody to ask: accepted, with a note', async () => {
        expect(await body({ kind: 'drop-column', table: 'customer', column: 'mail' }, answers({ removals: { 'column customer.mail': false } })))
            .toEqual([['customer-drop-column-mail', { do: 'alter table customer drop column mail' }, 'Decide whether the column customer.mail is removed; its data would be lost']]);
        const [part] = await partsFor([{ kind: 'drop-column', table: 'customer', column: 'mail' }]);
        expect([part.body, part.unconfirmed]).toEqual([{ do: 'alter table customer drop column mail' }, 'column customer.mail']);
    });
});

// M7.28-AC-06
describe('The part of a removal whose columns another table of the same mig make gets', () => {
    const MOVED = [{ to: 'address', columns: ['street', 'city'], created: true }];
    const before = model([table('customer', [ID, column('street', 'text'), column('city', 'text')], { primaryKey: { name: 'customer_pkey', columns: ['id'] } })]);
    const TODO_TEXT = 'Copy the rows first if their values move. customer loses street, city, and address gets columns of the same names and types. '
        + 'A part before this one can copy them, such as "insert into address (street, city) select street, city from customer". Then take this todo away; take it away too if nothing is to copy';

    test('is a todo that names both tables and proposes the copy, also when the removal was confirmed', async () => {
        const questions = answers({ removals: { 'column customer.street': true } });
        const [part] = await partsOf([{ kind: 'drop-column', table: 'customer', column: 'street', moved: MOVED }], questions, SCHEMA, 'short', new Map(), before);

        expect([part.body, part.todo, part.dropsData, part.copiesTo]).toEqual([{ do: 'alter table customer drop column street' }, TODO_TEXT, true, ['address']]);
        expect(part.doc).toBe('Removes the column customer.street and its values.');
    });

    // M7.35-AC-02: the proof would find it; the todo says it before.
    test('in a project with rolling upgrades says that a copy in the phase start alone loses what the older version writes between the phases, and the two ways', async () => {
        const moved = [{ to: 'address', columns: ['street'], created: true, betweenThePhases: true }];
        const [part] = await partsOf([{ kind: 'drop-column', table: 'customer', column: 'street', moved }], answers(), SCHEMA, 'short', new Map(), before);

        expect(part.todo).toBe('Copy the rows first if their values move. customer loses street, and address gets a column of the same name and type. '
            + 'A part before this one can copy them, such as "insert into address (street) select street from customer". '
            + 'This project has rolling upgrades, and between the two phases the older version still writes customer, so a copy in the phase start alone loses what it writes then. '
            + 'Copy once more in a part of the phase finish before this one, where the new version does not change what was copied, or keep both places the same with a trigger of schema/ between the phases. '
            + 'Then take this todo away; take it away too if nothing is to copy');
        expect(part.todo).not.toMatch(/: |\s#/);
    });

    test('of a table says that the table goes; a removal that was refused keeps the todo of the removal', async () => {
        const [part] = await partsOf([{ kind: 'drop-table', table: 'customer', references: [], frees: [], moved: [{ to: 'book', columns: ['street'], created: false }] }], answers(), SCHEMA, 'short', new Map(), before);
        expect(part.todo).toBe('Copy the rows first if their values move. customer goes with street, and book gets a column of the same name and type. '
            + 'A part before this one can copy them, such as "update book set street = (select o.street from customer o where o.? = book.?)". Then take this todo away; take it away too if nothing is to copy');
        // The text stands on one line of a snippet file: YAML would read a colon with a space behind it as a key.
        expect(part.todo).not.toMatch(/: |\s#/);

        const refused = answers({ removals: { 'column customer.street': false } });
        const [kept] = await partsOf([{ kind: 'drop-column', table: 'customer', column: 'street', moved: MOVED }], refused, SCHEMA, 'short', new Map(), before);
        expect(kept.todo).toBe('Decide whether the column customer.street is removed; its data would be lost');
    });

    test('several tables that get the columns: a proposal for each', async () => {
        const [part] = await partsOf([{ kind: 'drop-column', table: 'customer', column: 'street', moved: [MOVED[0], { to: 'book', columns: ['street'], created: false }] }], answers(), SCHEMA, 'short', new Map(), before);

        expect(part.todo).toContain('and address and book get columns of the same names and types');
        expect(part.todo).toContain('such as "insert into address (street, city) select street, city from customer" and "update book set street = (select o.street from customer o where o.? = book.?)". Then');
    });
});

// M6.1-AC-19
describe('The parts of a rename', () => {
    test('of a column: the action column-rename; undecided, a todo that names both', async () => {
        const rename = [['table', 'customer'], ['from', 'mail'], ['to', 'email']];

        expect(await body({ kind: 'rename-column', table: 'customer', from: 'mail', to: 'email', undecided: false })).toEqual([['customer-rename-column-mail', { action: 'column-rename', parameters: rename }]]);
        expect(await body({ kind: 'rename-column', table: 'customer', from: 'mail', to: 'email', undecided: true })).toEqual([['customer-rename-column-mail', { action: 'column-rename', parameters: rename },
            'Decide whether customer.mail is renamed to customer.email; if not, add customer.email and remove customer.mail']]);
    });

    // M7.21-AC-10
    test('of a column with more to it: under new-column what the column has, each as the statement that MigQL reads, or else in the SQL of the database', async () => {
        const described = {
            column: column('email', 'character varying', '255', { nullable: false, default: "'none'::character varying" }),
            indexes: [
                { name: 'ix_customer_mail', unique: false, method: 'btree', columns: ['email', 'name'] },
                { name: 'Ux Mail', unique: true, method: 'btree', columns: ['email'] },
                { name: 'ix_customer_lower', unique: true, method: 'btree', columns: ['lower((email)::text)'], condition: '(email IS NOT NULL)' },
                { name: 'ix_customer_words', unique: false, method: 'gin', columns: ['email'] },
                { name: 'ix_customer_some', unique: false, method: 'btree', columns: ['name'], condition: '(email IS NOT NULL)' },
            ],
            uniques: [{ name: 'uq_customer_mail', columns: ['name', 'email'] }],
            checks: [{ name: 'ck_customer_mail', expression: '((email IS NOT NULL) OR (id > 5))' }, { name: 'ck_customer_form', expression: "((email)::text ~ '^.+@.+$'::text)" }],
        };

        const [part] = await partsFor([{ kind: 'rename-column', table: 'customer', from: 'mail', to: 'email', undecided: false, described }]);

        expect(part.body).toEqual({ action: 'column-rename', parameters: [['table', 'customer'], ['from', 'mail'], ['to', 'email']], newColumn: [
            "alter table customer add column email varchar(255) not null default 'none'",
            'create index ix_customer_mail on customer (email, name)',
            'create unique index "Ux Mail" on customer (email)',
            'postgresql: create unique index ix_customer_lower on customer using btree (lower((email)::text)) where (email IS NOT NULL)',
            'postgresql: create index ix_customer_words on customer using gin (email)',
            // An index on plain columns with a condition: MigQL has no words for the condition.
            'postgresql: create index ix_customer_some on customer using btree (name) where (email IS NOT NULL)',
            'alter table customer add constraint uq_customer_mail unique (name, email)',
            'alter table customer add constraint ck_customer_mail check ((email IS NOT NULL) OR (id > 5))',
            "postgresql: alter table customer add constraint ck_customer_form check ((email)::text ~ '^.+@.+$'::text)",
        ] });
    });

    test('of a column whose default MigQL cannot write, or that the database numbers: the line of the column leaves that out, and the default of the old column moves', async () => {
        const lineOf = async (given: ReturnType<typeof column>) =>
            ((await partsFor([{ kind: 'rename-column', table: 'customer', from: 'no', to: 'number', undecided: false, described: { column: given, indexes: [], uniques: [], checks: [] } }]))[0].body as { newColumn: string[] }).newColumn;

        expect(await lineOf(column('number', 'bigint', undefined, { nullable: false, default: "nextval('customer_no_seq'::regclass)" }))).toEqual(['alter table customer add column number bigint not null']);
        expect(await lineOf(column('number', 'bigint', undefined, { nullable: false, identity: 'always' }))).toEqual(['alter table customer add column number bigint not null']);
        expect(await lineOf(column('number', 'customer_kind'))).toEqual(['alter table customer add column number customer_kind']);
    });

    test('of a column whose type MigQL does not read: the rename is written without a list, as it was before', async () => {
        const described = { column: column('span', 'interval day to second'), indexes: [], uniques: [], checks: [] };

        expect((await partsFor([{ kind: 'rename-column', table: 'customer', from: 'length', to: 'span', undecided: false, described }]))[0].body)
            .toEqual({ action: 'column-rename', parameters: [['table', 'customer'], ['from', 'length'], ['to', 'span']] });
    });

    // A part that drops or renames what the description names runs behind the rename: before it, the rename would build the thing again.
    test('of a column: a part that drops or renames an index or a constraint of the description needs the column under its new name', async () => {
        const described = { column: column('email', 'character varying', '255'), indexes: [{ name: 'ix_customer_mail', unique: false, method: 'btree', columns: ['email'] }],
            uniques: [{ name: 'uq_customer_mail', columns: ['email'] }], checks: [{ name: 'ck_customer_mail', expression: "((email)::text <> ''::text)" }] };

        const parts = await partsFor([
            { kind: 'drop-index', table: 'customer', index: 'ix_customer_mail' }, { kind: 'drop-index', table: 'customer', index: 'ix_customer_name' },
            { kind: 'rename-constraint', table: 'customer', from: 'uq_customer_mail', to: 'uq_customer_email' }, { kind: 'drop-check', table: 'customer', constraint: 'ck_customer_mail' },
            { kind: 'rename-column', table: 'customer', from: 'mail', to: 'email', undecided: false, described },
        ]);

        expect(parts.map(part => [part.name, part.requires.includes('column:customer.email')])).toEqual([
            ['customer-drop-ix-customer-mail', true], ['customer-drop-ix-customer-name', false], ['customer-rename-uq-customer-mail', true], ['customer-drop-ck-customer-mail', true],
            ['customer-rename-column-mail', false],
        ]);
    });

    test('of a table: native, a part of the table with its new name; undecided, a todo', async () => {
        const [part] = await partsFor([{ kind: 'rename-table', from: 'customer', to: 'client', undecided: false }]);

        expect([part.owner, part.name, part.body, part.testTable]).toEqual(['client', 'client-rename-table', { native: 'alter table customer rename to client' }, 'client']);
        expect((await body({ kind: 'rename-table', from: 'customer', to: 'client', undecided: true }))[0][2]).toBe('Decide whether the table customer is renamed to client; if not, create client and remove customer');
    });

    test('asks nothing: the rename was decided when the schemas were compared', async () => {
        const questions = answers();
        await partsFor([{ kind: 'rename-column', table: 'customer', from: 'mail', to: 'email', undecided: true }, { kind: 'rename-table', from: 'customer', to: 'client', undecided: true }], questions);

        expect(questions.asked).toEqual([]);
    });
});

// M6.1-AC-16
describe('The parts of sequences, enums, domains and materialized views', () => {
    const SEQUENCE = { name: 'seq_orders', type: 'bigint', start: '1', increment: '50', min: '1', max: '9223372036854775807', cache: '1', cycle: false };

    test('are native, written from the model', async () => {
        expect(await body({ kind: 'create-sequence', sequence: SEQUENCE }))
            .toEqual([['seq-orders-create-sequence', { native: 'create sequence seq_orders as bigint increment by 50 minvalue 1 maxvalue 9223372036854775807 start with 1 cache 1 no cycle' }]]);
        expect(await body({ kind: 'change-sequence', from: SEQUENCE, to: { ...SEQUENCE, increment: '1' } }))
            .toEqual([['seq-orders-change-sequence', { native: 'alter sequence seq_orders as bigint increment by 1 minvalue 1 maxvalue 9223372036854775807 cache 1 no cycle' }]]);
        expect(await body({ kind: 'drop-sequence', name: 'seq_orders' })).toEqual([['seq-orders-drop-sequence', { native: 'drop sequence seq_orders' }]]);
        expect(await body({ kind: 'create-enum', enum: { name: 'order_state', labels: ['new', "it's"] } }))
            .toEqual([['order-state-create-enum', { native: "create type order_state as enum ('new', 'it''s')" }]]);
        expect(await body({ kind: 'create-domain', domain: { name: 'positive', type: 'integer', nullable: false, default: '1', checks: [{ name: 'positive_check', expression: '(VALUE > 0)' }] } }))
            .toEqual([['positive-create-domain', { native: 'create domain positive as integer default 1 not null constraint positive_check check (VALUE > 0)' }]]);
        expect(await body({ kind: 'create-materialized-view', view: { name: 'mv_sales', columns: [], definition: ' SELECT 1 AS one;', indexes: [{ name: 'ix_mv', unique: true, method: 'btree', columns: ['one'] }] } }))
            .toEqual([['mv-sales-create-materialized-view', { native: 'create materialized view mv_sales as\n SELECT 1 AS one' }],
                ['mv-sales-add-ix-mv', { native: 'create unique index ix_mv on mv_sales using btree (one)' }]]);
    });

    // M7.39-AC-15
    test('a new sequence that feeds the key of a table with rows is set behind the highest key, by a part of its own; a table without rows leaves it alone', async () => {
        const sequence = { name: 'orders_seq', type: 'bigint', start: '1', increment: '50', min: '1', max: '9223372036854775807', cache: '1', cycle: false };

        expect((await body({ kind: 'create-sequence', sequence, feeds: { table: 'orders', column: 'id' } })).map(([name, part]) => [name, part])).toEqual([
            ['orders-seq-create-sequence', { native: 'create sequence orders_seq as bigint increment by 50 minvalue 1 maxvalue 9223372036854775807 start with 1 cache 1 no cycle' }],
            ['orders-seq-start-behind-the-rows', { native: "select setval('orders_seq', max(id)::bigint) from orders having max(id) >= 1" }],
        ]);
        expect((await body({ kind: 'create-sequence', sequence: { ...sequence, name: 'Order Seq' }, feeds: { table: 'Order', column: 'Order Id' } }))[1][1])
            .toEqual({ native: `select setval('"Order Seq"', max("Order Id")::bigint) from "Order" having max("Order Id") >= 1` });
        // Found by the tester on 1 January 2027: a highest key below the first number of the sequence, such as a row for "unknown" with the key 0, stopped the upgrade.
        expect((await body({ kind: 'create-sequence', sequence: { ...sequence, start: '1000' }, feeds: { table: 'orders', column: 'id' } }))[1][1])
            .toEqual({ native: "select setval('orders_seq', max(id)::bigint) from orders having max(id) >= 1000" });
        expect(await body({ kind: 'create-sequence', sequence })).toHaveLength(1);
    });

    test('a new sequence of which no table says that it takes its numbers there gets the same part with a todo that asks for the key', async () => {
        const sequence = { name: 'numbers', type: 'bigint', start: '1', increment: '1', min: '1', max: '9223372036854775807', cache: '1', cycle: false };

        expect((await body({ kind: 'create-sequence', sequence, feeds: 'unknown' }))[1]).toEqual(['numbers-start-behind-the-rows', { native: "select setval('numbers', max(?)::bigint) from ? having max(?) >= 1" },
            'Say which key takes its numbers from the new sequence numbers, by its column and its table in place of the question marks in the statement, so that the sequence starts behind the rows that are there. '
            + 'Delete this part if no table with rows takes its numbers there']);
    });

    // M7.39-AC-14
    test('a renamed sequence is one statement that keeps its position, with a todo where nobody said that it is the same sequence', async () => {
        expect(await body({ kind: 'rename-sequence', from: 'customer_seq', to: 'client_seq', undecided: false }))
            .toEqual([['client-seq-rename-sequence', { native: 'alter sequence customer_seq rename to client_seq' }]]);
        expect(await body({ kind: 'rename-sequence', from: 'customer_seq', to: 'Client Seq', undecided: true }))
            .toEqual([['client-seq-rename-sequence', { native: 'alter sequence customer_seq rename to "Client Seq"' },
                'Decide whether the sequence customer_seq is renamed to Client Seq, which keeps the number that it has reached; if not, create Client Seq and remove customer_seq, and Client Seq starts at its first number']]);
    });

    // Found by the tester on 1 January 2027: the comment was not written, and the check of mig make called the difference its own defect.
    test('a new materialized view with a comment gets the comment in the same part, behind the view', async () => {
        expect(await body({ kind: 'create-materialized-view', view: { name: 'mv_sales', columns: [], definition: ' SELECT 1 AS one;', indexes: [], comment: "The day's sales" } }))
            .toEqual([['mv-sales-create-materialized-view', { native: 'create materialized view mv_sales as\n SELECT 1 AS one' }],
                ['mv-sales-comment', { native: "comment on materialized view mv_sales is 'The day''s sales'" }]]);
    });

    test('a new label at the end of an enum is added; any other change is a todo', async () => {
        const from = { name: 'order_state', labels: ['new', 'paid'] };

        expect(await body({ kind: 'change-enum', from, to: { ...from, labels: ['new', 'paid', 'sent', 'lost'] } })).toEqual([
            ['order-state-add-value-sent', { native: "alter type order_state add value 'sent'" }],
            ['order-state-add-value-lost', { native: "alter type order_state add value 'lost'" }],
        ]);
        expect(await body({ kind: 'change-enum', from, to: { ...from, labels: ['paid', 'new'] } })).toEqual([['order-state-change-enum', { native: '?' },
            'Change the labels of order_state from new, paid to paid, new; PostgreSQL can only add labels, so the values need a conversion']]);
    });
});

// M6.1-AC-28
describe('The names of the parts', () => {
    test('are unique in the list: a second part of the same name gets a number', async () => {
        const parts = await partsFor([{ kind: 'drop-index', table: 'a', index: 'ix' }, { kind: 'drop-index', table: 'a', index: 'ix' }]);

        expect(parts.map(part => part.name)).toEqual(['a-drop-ix', 'a-drop-ix-2']);
    });
});

describe('The parts of comments', () => {
    test('a comment is set or removed natively', async () => {
        expect(await body({ kind: 'set-comment', table: 'customer', column: 'mail', comment: "The customer's mail" }))
            .toEqual([['customer-comment-mail', { native: "comment on column customer.mail is 'The customer''s mail'" }]]);
        expect(await body({ kind: 'set-comment', table: 'Wish', column: 'where' })).toEqual([['wish-comment-where', { native: 'comment on column "Wish"."where" is null' }]]);
        expect(await body({ kind: 'set-comment', table: 'customer' })).toEqual([['customer-comment', { native: 'comment on table customer is null' }]]);
    });

    test('a new column with a comment: the column, then its comment', async () => {
        expect(await body({ kind: 'add-column', table: 'customer', column: { ...LEVEL, comment: 'GOLD or BRONZE' } })).toEqual([
            ['customer-add-column-loyalty-level', { do: 'alter table customer add column loyalty_level varchar(10)' }],
            ['customer-comment-loyalty-level', { native: "comment on column customer.loyalty_level is 'GOLD or BRONZE'" }],
        ]);
    });
});

describe('The parts of a changed domain', () => {
    const domain = { name: 'positive', type: 'integer', nullable: true, checks: [{ name: 'positive_check', expression: '(VALUE > 0)' }, { name: 'positive_small', expression: '(VALUE < 9)' }] };

    test('that no column uses: removed and created again', async () => {
        expect(await body({ kind: 'change-domain', from: domain, to: { ...domain, type: 'bigint', checks: [] }, used: false })).toEqual([
            ['positive-drop-domain', { native: 'drop domain positive' }],
            ['positive-create-domain', { native: 'create domain positive as bigint' }],
        ]);
    });

    test('that a column uses: its default, whether it may be empty, and its checks change one statement at a time', async () => {
        const to = { ...domain, nullable: false, default: '1', checks: [{ name: 'positive_check', expression: '(VALUE >= 0)' }, domain.checks[1]] };

        expect(await body({ kind: 'change-domain', from: domain, to, used: true })).toEqual([
            ['positive-set-default', { native: 'alter domain positive set default 1' }],
            ['positive-set-not-null', { native: 'alter domain positive set not null' }],
            ['positive-drop-positive-check', { native: 'alter domain positive drop constraint positive_check' }],
            ['positive-add-positive-check', { native: 'alter domain positive add constraint positive_check check (VALUE >= 0)' }],
        ]);
        expect(await body({ kind: 'change-domain', from: to, to: domain, used: true })).toEqual([
            ['positive-drop-default', { native: 'alter domain positive drop default' }],
            ['positive-drop-not-null', { native: 'alter domain positive drop not null' }],
            ['positive-drop-positive-check', { native: 'alter domain positive drop constraint positive_check' }],
            ['positive-add-positive-check', { native: 'alter domain positive add constraint positive_check check (VALUE > 0)' }],
        ]);
    });

    test('that a column uses, with another type: a todo, because PostgreSQL cannot do it', async () => {
        expect(await body({ kind: 'change-domain', from: domain, to: { ...domain, type: 'bigint' }, used: true })).toEqual([['positive-change-domain', { native: '?' },
            'Change the type of the domain positive from integer to bigint; PostgreSQL cannot do it while a column has the domain as its type']]);
    });
});

describe('The parts of a column that the database fills', () => {
    test('an identity is added, changed or dropped natively', async () => {
        expect(await body({ kind: 'change-identity', table: 'customer', column: 'id', to: 'by default' })).toEqual([['customer-add-identity-id', { native: 'alter table customer alter column id add generated by default as identity' }]]);
        expect(await body({ kind: 'change-identity', table: 'customer', column: 'id', from: 'by default', to: 'always' })).toEqual([['customer-set-identity-id', { native: 'alter table customer alter column id set generated always' }]]);
        expect(await body({ kind: 'change-identity', table: 'customer', column: 'id', from: 'always' })).toEqual([['customer-drop-identity-id', { native: 'alter table customer alter column id drop identity' }]]);
    });

    test('a new identity column needs no value for the rows that exist; a computed one neither', async () => {
        const questions = answers();

        expect(await body({ kind: 'add-column', table: 'customer', column: column('number', 'bigint', undefined, { nullable: false, identity: 'always' }) }, questions))
            .toEqual([['customer-add-column-number', { native: 'alter table customer add column number bigint generated always as identity not null' }]]);
        expect(await body({ kind: 'add-column', table: 'customer', column: column('shout', 'text', undefined, { nullable: false, generated: 'upper((name)::text)' }) }, questions))
            .toEqual([['customer-add-column-shout', { native: 'alter table customer add column shout text generated always as (upper((name)::text)) stored not null' }]]);
        // Found by the tester on 2 January 2027: a column that is computed when it is read was written as a stored one.
        expect(await body({ kind: 'add-column', table: 'customer', column: column('shout', 'text', undefined, { generated: 'upper((name)::text)', virtual: true }) }, questions))
            .toEqual([['customer-add-column-shout', { native: 'alter table customer add column shout text generated always as (upper((name)::text)) virtual' }]]);
        // Found by the tester on 1 January 2027: PostgreSQL gives the expression of a function without the parentheses that the statement needs.
        const generated = async (expression: string) => (await body({ kind: 'add-column', table: 'customer', column: column('c', 'text', undefined, { generated: expression }) }, questions))[0][1];
        expect(await generated("(name)::text || ('a')::text")).toEqual({ native: "alter table customer add column c text generated always as ((name)::text || ('a')::text) stored" });
        expect(await generated("(lower((name)::text) || ')')")).toEqual({ native: "alter table customer add column c text generated always as (lower((name)::text) || ')') stored" });
        expect(await generated("'(' || name || ')'")).toEqual({ native: "alter table customer add column c text generated always as ('(' || name || ')') stored" });
        expect(questions.asked).toEqual([]);
    });

    test('another expression for a computed column is a todo: PostgreSQL cannot change it in place', async () => {
        expect(await body({ kind: 'change-generated', table: 'customer', column: column('shout', 'text', undefined, { generated: 'lower(name)' }), from: 'upper(name)' })).toEqual([['customer-change-generated-shout', { native: '?' },
            'PostgreSQL cannot change in place how customer.shout is computed, to lower(name); remove the column and add it again, or write the statement']]);
        expect((await body({ kind: 'change-generated', table: 'customer', column: column('shout', 'text'), from: 'upper(name)' }))[0][2])
            .toBe('PostgreSQL cannot change in place how customer.shout is computed; remove the column and add it again, or write the statement');
        expect((await body({ kind: 'change-generated', table: 'customer', column: column('shout', 'text', undefined, { generated: 'lower(name)', virtual: true }), from: 'lower(name)' }))[0][2])
            .toBe('PostgreSQL cannot change in place how customer.shout is computed, to lower(name), computed when it is read (virtual); remove the column and add it again, or write the statement');
    });
});

// M6.1-AC-31
describe('The doc of a part', () => {
    const docOf = async (change: Change, questions = answers(), doc: 'short' | 'full' = 'full') => (await partsOf([change], questions, SCHEMA, doc)).map(part => part.doc);

    // M6.5-AC-24
    test('is short when nothing else is asked: the sentence of the change alone', async () => {
        expect((await partsOf([{ kind: 'add-column', table: 'customer', column: LEVEL }], answers(), SCHEMA)).map(part => part.doc)).toEqual(['Adds the column customer.loyalty_level.']);
        expect(await docOf({ kind: 'create-table', table: REVIEW }, answers(), 'short')).toEqual([
            'Creates the table review.', 'Adds the foreign key fk_review_book from review to book.', 'Adds the index ix_review_book on review.',
        ]);
        expect(await docOf({ kind: 'set-not-null', table: 'customer', column: { ...CUSTOMER.columns[2], nullable: false } }, answers(), 'short'))
            .toEqual(['Fills the empty rows of the column customer.mail.', 'Makes the column customer.mail mandatory.']);
    });

    // M6.5-AC-24
    test('is full when that is asked: a sentence with the names of the objects, then the text for administrators of its construct', async () => {
        expect(await docOf({ kind: 'add-column', table: 'customer', column: LEVEL }))
            .toEqual([`Adds the column customer.loyalty_level. ${ADMINISTRATOR_TEXTS['alter-table-add-column']}`]);
        expect(await docOf({ kind: 'add-column', table: 'customer', column: { ...LEVEL, nullable: false } }, answers({ values: { 'customer.loyalty_level': "'X'" } }))).toEqual([
            `Adds the column customer.loyalty_level. ${ADMINISTRATOR_TEXTS['alter-table-add-column']}`,
            `Fills the empty rows of the column customer.loyalty_level. ${ADMINISTRATOR_TEXTS.update}`,
            `Makes the column customer.loyalty_level mandatory. ${ADMINISTRATOR_TEXTS['column-set-not-null']}`,
        ]);
        expect(await docOf({ kind: 'create-table', table: REVIEW })).toEqual([
            `Creates the table review. ${ADMINISTRATOR_TEXTS['create-table']}`,
            `Adds the foreign key fk_review_book from review to book. ${ADMINISTRATOR_TEXTS['constraint-add-foreign-key']}`,
            `Adds the index ix_review_book on review. ${ADMINISTRATOR_TEXTS['create-index']}`,
        ]);
        expect(await docOf({ kind: 'drop-table', table: 'old_report', references: [], frees: [] }, answers({ removals: { 'table old_report': true } })))
            .toEqual([`Removes the table old_report and its rows. ${ADMINISTRATOR_TEXTS['drop-table']}`]);
    });

    // Found by the tester on 1 January 2027: the question stood in the doc too, stayed there when the todo was resolved,
    // and the administrator of a customer read "Still to decide" above the part in the script.
    test('of a part with a todo does not repeat the question: the todo has it, and the doc is what an administrator reads when it is decided', async () => {
        expect((await docOf({ kind: 'set-not-null', table: 'customer', column: { ...CUSTOMER.columns[2], nullable: false } }))[0])
            .toBe(`Fills the empty rows of the column customer.mail. ${ADMINISTRATOR_TEXTS.update}`);
    });

    test('of a native part without a construct is the sentence alone', async () => {
        expect(await docOf({ kind: 'drop-sequence', name: 'seq_orders' })).toEqual(['Removes the sequence seq_orders.']);
    });
});

describe('The remaining kinds of parts', () => {
    test('what is left to schema/ and an extension give no part', async () => {
        expect(await partsOf([{ kind: 'left-to-schema', what: 'view v' }, { kind: 'extension', name: 'pg_trgm' }], answers(), SCHEMA)).toEqual([]);
    });

    test('a column with a default that MigQL cannot say is added natively, and so is such a default set', async () => {
        expect(await body({ kind: 'add-column', table: 'customer', column: column('since', 'timestamp without time zone', undefined, { default: 'now()' }) }))
            .toEqual([['customer-add-column-since', { native: 'alter table customer add column since timestamp without time zone default now()' }]]);
        expect(await body({ kind: 'set-default', table: 'customer', column: 'at', default: 'LOCALTIMESTAMP' }))
            .toEqual([['customer-set-default-at', { native: 'alter table customer alter column at set default LOCALTIMESTAMP' }]]);
    });

    // M6.4-AC-04
    test('a default of the date or the time of now is MigQL', async () => {
        expect(await body({ kind: 'add-column', table: 'customer', column: column('since', 'timestamp without time zone', undefined, { default: 'CURRENT_TIMESTAMP' }) }))
            .toEqual([['customer-add-column-since', { do: 'alter table customer add column since timestamp default current_timestamp' }]]);
        expect(await body({ kind: 'set-default', table: 'customer', column: 'day', default: 'CURRENT_DATE' }))
            .toEqual([['customer-set-default-day', { do: 'alter table customer alter column day set default current_date' }]]);
    });

    test('a sequence that cycles, and an index of a materialized view on an expression', async () => {
        const sequence = { name: 's', type: 'integer', start: '1', increment: '1', min: '1', max: '10', cache: '1', cycle: true };
        expect(await body({ kind: 'create-sequence', sequence })).toEqual([['s-create-sequence', { native: 'create sequence s as integer increment by 1 minvalue 1 maxvalue 10 start with 1 cache 1 cycle' }]]);
        const view = { name: 'mv', columns: [], definition: ' SELECT 1 AS one', indexes: [{ name: 'ix_mv', unique: false, method: 'btree', columns: ['(one + 1)'] }] };
        expect((await body({ kind: 'create-materialized-view', view }))[1]).toEqual(['mv-add-ix-mv', { native: 'create index ix_mv on mv using btree ((one + 1))' }]);
    });
});

describe('What a part gives and needs, for the order', () => {
    // Without what a part says that it has made for a comment (M7.41-AC-08), which has a test of its own below.
    const needs = async (change: Change, questions = answers()) => (await partsOf([change], questions, SCHEMA)).map(part => [part.name, part.provides.filter(key => !key.startsWith('made:')), part.requires]);

    test('the last part of a change says which constraints, indexes, sequences and types the change has made, and the part of a comment needs the one that it is about', async () => {
        const made = async (change: Change) => (await partsOf([change], answers(), SCHEMA)).map(part => part.provides.filter(key => key.startsWith('made:')));

        expect(await made({ kind: 'add-index', table: 'book', index: { name: 'ix_isbn', unique: false, method: 'btree', columns: ['isbn'] } })).toEqual([['made:ix_isbn']]);
        expect(await made({ kind: 'add-check', table: 'book', check: { name: 'ck_isbn', expression: '(id > 0)' } })).toEqual([['made:ck_isbn']]);
        expect((await partsOf([{ kind: 'comment-on', what: 'index', name: 'ix_isbn', comment: 'by number' }], answers(), SCHEMA))[0].requires).toContain('made:ix_isbn');
    });


    test('a new table gives itself, its columns and its keys; it needs its names free, and the types and sequences of its columns', async () => {
        const created = table('wishlist', [{ ...ID, default: "nextval('wish_seq'::regclass)" }, column('kinds', 'customer_kind[]')], { primaryKey: { name: 'wishlist_pkey', columns: ['id'] } });

        expect((await needs({ kind: 'create-table', table: created }))[0]).toEqual(['wishlist-create-table',
            ['table:wishlist', 'column:wishlist.id', 'column:wishlist.kinds', 'unique:wishlist(id)', 'tables'],
            ['free:wishlist', 'free:wishlist_pkey', 'type:bigint', 'sequence:wish_seq', 'type:customer_kind', 'materialized-views-gone']]);
    });

    test('a foreign key needs both tables, its columns, and the key that it points to', async () => {
        expect(await needs({ kind: 'add-foreign-key', table: 'review', foreignKey: REVIEW.foreignKeys[0] })).toEqual([['review-add-fk-review-book', ['tables'],
            ['table:review', 'table:book', 'column:review.book_id', 'unique:book(id)', 'materialized-views-gone']]]);
    });

    test('a column goes after the foreign keys to its table and after the constraints and indexes of its table that go', async () => {
        expect(await needs({ kind: 'drop-column', table: 'customer', column: 'mail' })).toEqual([['customer-drop-column-mail', ['tables'], ['unreferenced:customer', 'unconstrained:customer', 'materialized-views-gone']]]);
        expect(await needs({ kind: 'drop-foreign-key', table: 'review', constraint: 'fk_review_customer', references: 'customer' }))
            .toEqual([['review-drop-fk-review-customer', ['unconstrained:review', 'free:fk_review_customer', 'unreferenced:customer', 'tables'], ['materialized-views-gone']]]);
        expect(await needs({ kind: 'drop-unique', table: 'customer', constraint: 'uq_customer_mail' }))
            .toEqual([['customer-drop-uq-customer-mail', ['unconstrained:customer', 'free:uq_customer_mail', 'tables'], ['unreferenced:customer', 'materialized-views-gone']]]);
        expect(await needs({ kind: 'drop-index', table: 'customer', index: 'ix_customer_mail' })).toEqual([['customer-drop-ix-customer-mail', ['unconstrained:customer', 'free:ix_customer_mail', 'tables'], ['materialized-views-gone']]]);
    });

    test('a table goes after the foreign keys to it; it frees its name and the names of its keys and indexes, and the tables that it pointed to', async () => {
        expect(await needs({ kind: 'drop-table', table: 'review', references: ['book'], frees: ['review_pkey', 'ix_review_book'] }))
            .toEqual([['review-drop-table', ['unreferenced:book', 'free:review', 'free:review_pkey', 'free:ix_review_book', 'tables'], ['unreferenced:review', 'materialized-views-gone']]]);
    });

    test('a new index, key or name needs the name free', async () => {
        expect((await needs({ kind: 'add-index', table: 'review', index: { ...REVIEW.indexes[0], columns: ['book_id', 'lower(note)'] } }))[0][2]).toEqual(['table:review', 'free:ix_review_book', 'column:review.book_id', 'materialized-views-gone']);
        expect((await needs({ kind: 'add-unique', table: 'review', constraint: REVIEW.uniques[0] }))[0].slice(1))
            .toEqual([['unique:review(book_id,id)', 'tables'], ['table:review', 'free:uq_review_book', 'column:review.book_id', 'column:review.id', 'materialized-views-gone']]);
        expect((await needs({ kind: 'rename-index', table: 'review', from: 'ix_a', to: 'ix_b' }))[0].slice(1)).toEqual([['free:ix_a', 'tables'], ['table:review', 'free:ix_b', 'materialized-views-gone']]);
        expect((await needs({ kind: 'rename-table', from: 'customer', to: 'client', undecided: false }))[0].slice(1)).toEqual([['table:client', 'free:customer', 'tables'], ['free:client', 'materialized-views-gone']]);
    });

    test('a new enum, domain or sequence gives itself; one that goes waits for the tables; a materialized view goes before the tables and comes after them', async () => {
        const sequence = { name: 's', type: 'integer', start: '1', increment: '1', min: '1', max: '10', cache: '1', cycle: true };
        const view = { name: 'mv', columns: [], definition: ' SELECT 1 AS one', indexes: [] };

        expect((await needs({ kind: 'create-enum', enum: { name: 'customer_kind', labels: [] } }))[0].slice(1)).toEqual([['type:customer_kind'], []]);
        expect((await needs({ kind: 'create-domain', domain: { name: 'positive', type: 'integer', nullable: true, checks: [] } }))[0].slice(1)).toEqual([['type:positive'], []]);
        expect((await needs({ kind: 'create-sequence', sequence }))[0].slice(1)).toEqual([['sequence:s'], []]);
        for (const change of [{ kind: 'drop-enum', name: 'x' }, { kind: 'drop-domain', name: 'x' }, { kind: 'drop-sequence', name: 'x' }] as Change[]) {
            expect((await needs(change))[0].slice(1), change.kind).toEqual([[], ['tables']]);
        }
        expect((await needs({ kind: 'create-materialized-view', view }))[0].slice(1)).toEqual([['view-there:mv'], ['tables']]);
        expect((await needs({ kind: 'drop-materialized-view', name: 'mv' }))[0].slice(1)).toEqual([['materialized-views-gone', 'view-gone:mv'], []]);
        // Found by the tester on 1 January 2027: a sequence that stays is let go before the table or the column that owns it goes.
        expect((await needs({ kind: 'sequence-of-its-own', name: 's', table: 'device', column: 'id' }))[0][1]).toEqual(expect.arrayContaining(['unreferenced:device', 'unconstrained:device']));
        // Found by the tester on 1 January 2027: one that is built on another goes before it and comes behind it.
        expect((await needs({ kind: 'create-materialized-view', view, on: ['lower'] }))[0][2]).toEqual(['tables', 'view-there:lower']);
        expect((await needs({ kind: 'drop-materialized-view', name: 'mv', under: ['upper'] }))[0][2]).toEqual(['view-gone:upper']);
    });

    test('a column and a default need the type and the sequence that they name', async () => {
        expect((await needs({ kind: 'add-column', table: 'customer', column: column('kind', 'customer_kind') }))[0].slice(1))
            .toEqual([['column:customer.kind', 'tables'], ['table:customer', 'type:customer_kind', 'materialized-views-gone']]);
        expect((await needs({ kind: 'set-default', table: 'customer', column: 'id', default: 'nextval(\'"No Seq"\'::regclass)' }))[0][2]).toEqual(['column:customer.id', 'sequence:No Seq', 'materialized-views-gone']);
        expect((await needs({ kind: 'change-type', table: 'customer', column: 'kind', from: column('kind', 'text'), to: column('kind', 'customer_kind'), wider: false }, answers({ conversions: { 'customer.kind': '' } })))[0][2])
            .toEqual(['column:customer.kind', 'type:customer_kind', 'materialized-views-gone']);
    });
});
