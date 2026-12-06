import { describe, expect, test } from 'vitest';
import type { Change } from '../../src/make/changes.js';
import { ADMINISTRATOR_TEXTS } from '@migace/migql';
import { type GeneratedPart, partsOf, type Questions } from '../../src/make/parts.js';
import { column, CUSTOMER, ID, table } from './models.js';

/** Questions that the test answers; a question without an answer gets none, as without a terminal. */
function answers(given: { values?: Record<string, string>, renames?: Record<string, boolean>, removals?: Record<string, boolean>, conversions?: Record<string, string> } = {}): Questions & { asked: string[] } {
    const asked: string[] = [];
    return {
        asked,
        valueForRows: async (tableName, target) => { asked.push(`value ${tableName}.${target.name}`); return given.values?.[`${tableName}.${target.name}`]; },
        isRename: async (from, to) => { asked.push(`rename ${from} ${to}`); return given.renames?.[`${from} ${to}`]; },
        confirmRemoval: async what => { asked.push(`remove ${what}`); return given.removals?.[what]; },
        conversion: async (tableName, columnName) => { asked.push(`convert ${tableName}.${columnName}`); return given.conversions?.[`${tableName}.${columnName}`]; },
    };
}

/** The parts without their docs, which another test compares. */
async function partsFor(changes: Change[], questions = answers()): Promise<Array<Omit<GeneratedPart, 'doc'>>> {
    return (await partsOf(changes, questions)).map(part => Object.fromEntries(Object.entries(part).filter(([key]) => key !== 'doc')) as Omit<GeneratedPart, 'doc'>);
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

    test('with a column that MigQL cannot say is native, and so is an index on an expression', async () => {
        const special = table('token', [ID, column('small', 'smallint'), column('id2', 'uuid', undefined, { default: 'gen_random_uuid()' })], {
            indexes: [{ name: 'ix_token_lower', unique: false, method: 'btree', columns: ['lower((id2)::text)'] }],
        });

        expect(await body({ kind: 'create-table', table: special })).toEqual([
            ['token-create-table', { native: 'create table token (\n  id bigint not null,\n  small smallint,\n  id2 uuid default gen_random_uuid()\n)' }],
            ['token-add-ix-token-lower', { native: 'create index ix_token_lower on token using btree (lower((id2)::text))' }],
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

    test('that may become empty, gets or loses a default', async () => {
        expect(await body({ kind: 'drop-not-null', table: 'customer', column: 'mail' })).toEqual([['customer-drop-not-null-mail', { do: 'alter table customer alter column mail drop not null' }]]);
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

    test('with another type: confirmed, or converted with using, or a todo', async () => {
        const change: Change = { kind: 'change-type', table: 'customer', column: 'mail', from: mail, to: column('mail', 'integer'), wider: false };

        expect(await body(change, answers({ conversions: { 'customer.mail': '' } }))).toEqual([['customer-change-type-mail', { do: 'alter table customer alter column mail type integer' }]]);
        expect(await body(change, answers({ conversions: { 'customer.mail': 'length(mail)' } })))
            .toEqual([['customer-change-type-mail', { native: 'alter table customer alter column mail type integer using length(mail)' }]]);
        expect(await body(change)).toEqual([['customer-change-type-mail', { do: 'alter table customer alter column mail type integer' },
            'Confirm the new type of customer.mail, character varying(255) to integer, or give the conversion with using']]);
    });
});

// M6.1-AC-14, M6.1-AC-20
describe('The parts of constraints and indexes', () => {
    test('a check and a foreign key are added with their actions, a unique constraint with add constraint', async () => {
        expect(await body({ kind: 'add-check', table: 'review', check: REVIEW.checks[0] })).toEqual([['review-add-review-stars-check',
            { action: 'constraint-add-check', parameters: [['name', 'review_stars_check'], ['table', 'review'], ['check', '((stars >= 1) AND (stars <= 5))']] }]]);
        expect(await body({ kind: 'add-check', table: 'review', check: { name: 'ck_note', expression: '(length((note)::text) > 0)' } })).toEqual([['review-add-ck-note',
            { native: 'alter table review add constraint ck_note check (length((note)::text) > 0)' }]]);
        expect(await body({ kind: 'add-unique', table: 'review', constraint: REVIEW.uniques[0] }))
            .toEqual([['review-add-uq-review-book', { do: 'alter table review add constraint uq_review_book unique (book_id, id)' }]]);
        expect(await body({ kind: 'add-primary-key', table: 'review', constraint: REVIEW.primaryKey! }))
            .toEqual([['review-add-review-pkey', { do: 'alter table review add constraint review_pkey primary key (id)' }]]);
    });

    test('a new index on a table that exists is built concurrently', async () => {
        expect(await body({ kind: 'add-index', table: 'review', index: REVIEW.indexes[0] }))
            .toEqual([['review-add-ix-review-book', { do: 'create index concurrently ix_review_book on review (book_id)' }]]);
        expect(await body({ kind: 'add-index', table: 'review', index: { ...REVIEW.indexes[0], unique: true, condition: '(stars > 3)' } }))
            .toEqual([['review-add-ix-review-book', { native: 'create unique index concurrently ix_review_book on review using btree (book_id) where (stars > 3)' }]]);
    });

    test('dropped and renamed natively, an index dropped with MigQL', async () => {
        expect(await body({ kind: 'drop-foreign-key', table: 'review', constraint: 'fk_review_book', target: 'book' })).toEqual([['review-drop-fk-review-book', { native: 'alter table review drop constraint fk_review_book' }]]);
        expect(await body({ kind: 'drop-index', table: 'review', index: 'ix_review_book' })).toEqual([['review-drop-ix-review-book', { do: 'drop index ix_review_book' }]]);
        expect(await body({ kind: 'rename-constraint', table: 'review', from: 'fk_a', to: 'fk_b' })).toEqual([['review-rename-fk-a', { native: 'alter table review rename constraint fk_a to fk_b' }]]);
        expect(await body({ kind: 'rename-index', table: 'review', from: 'ix_a', to: 'ix_b' })).toEqual([['review-rename-ix-a', { native: 'alter index ix_a rename to ix_b' }]]);
    });
});

// M6.1-AC-15
describe('The parts of a removal', () => {
    test('confirmed: drop column or drop table, marked as dropping data', async () => {
        const questions = answers({ removals: { 'column customer.mail': true, 'table old_report': true } });
        const parts = await partsFor([{ kind: 'drop-column', table: 'customer', column: 'mail' }, { kind: 'drop-table', table: 'old_report', references: [] }], questions);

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

// M6.1-AC-19
describe('The parts of a rename candidate', () => {
    const mail = CUSTOMER.columns[2];
    const change: Change = { kind: 'rename-column', table: 'customer', from: mail, to: { ...mail, name: 'email' } };

    test('yes: the action column-rename', async () => {
        expect(await body(change, answers({ renames: { 'column customer.mail customer.email': true } })))
            .toEqual([['customer-rename-column-mail', { action: 'column-rename', parameters: [['table', 'customer'], ['from', 'mail'], ['to', 'email']] }]]);
    });

    test('no: the new column is added and the old one dropped, after its own question', async () => {
        const parts = await body(change, answers({ renames: { 'column customer.mail customer.email': false }, removals: { 'column customer.mail': true } }));

        expect(parts).toEqual([
            ['customer-add-column-email', { do: 'alter table customer add column email varchar(255)' }],
            ['customer-drop-column-mail', { do: 'alter table customer drop column mail' }],
        ]);
    });

    test('nobody to ask: a todo that names both, and no drop', async () => {
        expect(await body(change)).toEqual([['customer-rename-column-mail', { action: 'column-rename', parameters: [['table', 'customer'], ['from', 'mail'], ['to', 'email']] },
            'Decide whether customer.mail is renamed to customer.email; if not, add customer.email and remove customer.mail']]);
    });

    test('a table: yes renames it, natively', async () => {
        expect(await body({ kind: 'rename-table', from: CUSTOMER, to: { ...CUSTOMER, name: 'client' } }, answers({ renames: { 'table customer client': true } })))
            .toEqual([['customer-rename-table', { native: 'alter table customer rename to client' }]]);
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
        expect(await body({ kind: 'create-domain', domain: { name: 'positive', type: 'integer', nullable: false, default: '1', checks: [{ name: 'positive_check', expression: 'CHECK ((VALUE > 0))' }] } }))
            .toEqual([['positive-create-domain', { native: 'create domain positive as integer default 1 not null constraint positive_check CHECK ((VALUE > 0))' }]]);
        expect(await body({ kind: 'create-materialized-view', view: { name: 'mv_sales', columns: [], definition: ' SELECT 1 AS one;', indexes: [{ name: 'ix_mv', unique: true, method: 'btree', columns: ['one'] }] } }))
            .toEqual([['mv-sales-create-materialized-view', { native: 'create materialized view mv_sales as\n SELECT 1 AS one' }],
                ['mv-sales-add-ix-mv', { native: 'create unique index ix_mv on mv_sales using btree (one)' }]]);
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

describe('The parts of comments, and of a changed domain or materialized view', () => {
    test('a comment is set or removed natively', async () => {
        expect(await body({ kind: 'set-comment', on: 'column customer.mail', comment: "The customer's mail" }))
            .toEqual([['customer-comment-mail', { native: "comment on column customer.mail is 'The customer''s mail'" }]]);
        expect(await body({ kind: 'set-comment', on: 'table customer' })).toEqual([['customer-comment', { native: 'comment on table customer is null' }]]);
    });

    test('a changed domain is created again; a changed materialized view is dropped and created again with its indexes', async () => {
        const domain = { name: 'positive', type: 'integer', nullable: true, checks: [] };
        const view = { name: 'mv_sales', columns: [], definition: ' SELECT 2 AS two;', indexes: [] };

        expect(await body({ kind: 'change-domain', from: domain, to: { ...domain, type: 'bigint' } })).toEqual([
            ['positive-drop-domain', { native: 'drop domain positive' }],
            ['positive-create-domain', { native: 'create domain positive as bigint' }],
        ]);
        expect(await body({ kind: 'change-materialized-view', from: view, to: view })).toEqual([
            ['mv-sales-drop-materialized-view', { native: 'drop materialized view mv_sales' }],
            ['mv-sales-create-materialized-view', { native: 'create materialized view mv_sales as\n SELECT 2 AS two' }],
        ]);
    });
});

// M6.1-AC-31
describe('The doc of a part', () => {
    const docOf = async (change: Change, questions = answers()) => (await partsOf([change], questions)).map(part => part.doc);

    test('is a sentence with the names of the objects, then the text for administrators of its construct', async () => {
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
        expect(await docOf({ kind: 'drop-table', table: 'old_report', references: [] }, answers({ removals: { 'table old_report': true } })))
            .toEqual([`Removes the table old_report and its rows. ${ADMINISTRATOR_TEXTS['drop-table']}`]);
    });

    test('of a part with a todo says what is still to decide', async () => {
        expect((await docOf({ kind: 'set-not-null', table: 'customer', column: { ...CUSTOMER.columns[2], nullable: false } }))[0])
            .toBe(`Fills the empty rows of the column customer.mail. Still to decide: Choose a value for the rows of customer that exist. ${ADMINISTRATOR_TEXTS.update}`);
    });

    test('of a native part without a construct is the sentence alone', async () => {
        expect(await docOf({ kind: 'drop-sequence', name: 'seq_orders' })).toEqual(['Removes the sequence seq_orders.']);
    });
});

describe('The remaining kinds of parts', () => {
    test('a dropped table makes the foreign keys to its targets gone, so that their tables can go after it', async () => {
        const [part] = await partsOf([{ kind: 'drop-table', table: 'review', references: ['book'] }], answers({ removals: { 'table review': true } }));

        expect([part.provides, part.requires]).toEqual([['gone-references:book'], ['gone-references:review']]);
    });

    test('what is left to schema/ and an extension give no part', async () => {
        expect(await partsOf([{ kind: 'left-to-schema', what: 'view v' }, { kind: 'extension', name: 'pg_trgm' }], answers())).toEqual([]);
    });

    test('an optional column that MigQL cannot say is added natively', async () => {
        expect(await body({ kind: 'add-column', table: 'customer', column: column('small', 'smallint') }))
            .toEqual([['customer-add-column-small', { native: 'alter table customer add column small smallint' }]]);
    });

    test('a table that is not renamed is created, and the old one dropped after its own question', async () => {
        const parts = await body({ kind: 'rename-table', from: CUSTOMER, to: { ...CUSTOMER, name: 'client' } }, answers({ renames: { 'table customer client': false }, removals: { 'table customer': true } }));

        expect(parts.map(([partName]) => partName)).toEqual(['client-create-table', 'customer-drop-table']);
    });

    test('a sequence that cycles, and an index of a materialized view on an expression', async () => {
        const sequence = { name: 's', type: 'integer', start: '1', increment: '1', min: '1', max: '10', cache: '1', cycle: true };
        expect(await body({ kind: 'create-sequence', sequence })).toEqual([['s-create-sequence', { native: 'create sequence s as integer increment by 1 minvalue 1 maxvalue 10 start with 1 cache 1 cycle' }]]);
        const view = { name: 'mv', columns: [], definition: ' SELECT 1 AS one', indexes: [{ name: 'ix_mv', unique: false, method: 'btree', columns: ['(one + 1)'] }] };
        expect((await body({ kind: 'create-materialized-view', view }))[1]).toEqual(['mv-add-ix-mv', { native: 'create index ix_mv on mv using btree ((one + 1))' }]);
    });
});
