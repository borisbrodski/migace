import { describe, expect, test } from 'vitest';
import { describeSchema, descriptionText, oneSpaceOutsideTexts, type SchemaModel } from '../src/index.js';
import { bookshop, table } from './bookshop-model.js';

const only = (tables: SchemaModel['tables'], more: Partial<SchemaModel> = {}): SchemaModel =>
    ({ tables, sequences: [], views: [], materializedViews: [], routines: [], enums: [], domains: [], extensions: [], ...more });

// M7.29-AC-02, M7.29-AC-04: the description of a schema, made from the model by code that knows no database.
describe('The description of a schema', () => {
    test('has the tables of the bookshop as the proposal has them: names as keys, a type with its numbers, what is plain left out', () => {
        const { tables } = describeSchema(bookshop());

        expect(tables.customer).toEqual({
            columns: {
                id: { type: 'bigint', mandatory: true },
                mail: { type: 'character varying', length: 255, mandatory: false },
                name: { type: 'character varying', length: 100, mandatory: true },
            },
            'primary-key': { name: 'customer_pkey', columns: ['id'] },
            unique: { uq_customer_mail: { columns: ['mail'] } },
        });
        expect(tables.orders).toEqual({
            columns: {
                customer_id: { type: 'bigint', mandatory: true },
                id: { type: 'bigint', mandatory: true, identity: 'by default' },
                status: { type: 'character varying', length: 20, mandatory: true, default: ["'OPEN'::character varying"] },
                total_cents: { type: 'integer', mandatory: true },
            },
            'primary-key': { name: 'orders_pkey', columns: ['id'] },
            'foreign-keys': { fk_orders_customer: { columns: ['customer_id'], references: { table: 'customer', columns: ['id'] }, 'on-update': 'no action', 'on-delete': 'cascade' } },
            checks: { ck_orders_total: { expression: ['(total_cents >= 0)'] } },
            indexes: { ix_orders_customer: { columns: [{ column: 'customer_id' }], unique: false, method: 'btree' } },
        });
    });

    test('says its format and the kinds of object that it covers, and has sequences without their start, enums and domains', () => {
        const description = describeSchema(bookshop());

        expect(description.format).toBe(1);
        expect(description.covers).toEqual(['tables', 'sequences', 'enums', 'domains']);
        // M7.29-AC-23: the increment is in it; the start value and the value that the sequence has reached are not.
        expect(description.sequences).toEqual({ bookshop_seq: { type: 'bigint', increment: 50, minimum: '1', maximum: '9223372036854775807', cache: 1, cycle: false } });
        expect(description.enums).toEqual({ loyalty_level: { labels: ['BRONZE', 'SILVER', 'GOLD'] } });
        expect(description.domains).toEqual({ cents: { type: 'integer', mandatory: true, checks: { cents_check: { expression: ['(VALUE >= 0)'] } } } });
    });

    test('writes the numbers of a type as numbers: a length, a precision with a scale, the precision of a time, and the dimensions of a list', () => {
        const { columns } = describeSchema(only([table('t', [
            { name: 'price', type: 'numeric', typeDetails: '12,2', nullable: true },
            { name: 'whole', type: 'numeric', typeDetails: '5', nullable: true },
            { name: 'at', type: 'timestamp with time zone', typeDetails: '3', nullable: true },
            { name: 'code', type: 'character', typeDetails: '2', nullable: false },
            { name: 'tags', type: 'character varying[]', typeDetails: '10', nullable: true },
            { name: 'grid', type: 'integer[][]', nullable: true },
            { name: 'note', type: 'text', nullable: true },
        ])])).tables.t;

        expect(columns).toEqual({
            at: { type: 'timestamp with time zone', precision: 3, mandatory: false },
            code: { type: 'character', length: 2, mandatory: true },
            grid: { type: 'integer', array: 2, mandatory: false },
            note: { type: 'text', mandatory: false },
            price: { type: 'numeric', precision: 12, scale: 2, mandatory: false },
            tags: { type: 'character varying', length: 10, array: 1, mandatory: false },
            whole: { type: 'numeric', precision: 5, mandatory: false },
        });
    });

    test('has what a column, a key and an index have beyond the plain: a computed column, a key that may be checked at the end, an index with an expression, an order and a condition', () => {
        const { t } = describeSchema(only([table('t', [
            { name: 'id', type: 'bigint', nullable: false, identity: 'always' },
            { name: 'note', type: 'text', nullable: true },
            { name: 'short', type: 'text', nullable: true, generated: '"left"(note, 10)' },
        ], {
            uniques: [{ name: 'uq_note', columns: ['note', 'id'], nullsNotDistinct: true }],
            foreignKeys: [{ name: 'fk_self', columns: ['id'], target: 't', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'set null', deferrable: 'initially deferred' }],
            indexes: [{ name: 'ix_note', unique: true, method: 'btree', columns: ['lower(note)', 'id DESC NULLS LAST', 'note text_pattern_ops'], condition: '(note IS NOT NULL)', nullsNotDistinct: true }],
        })])).tables;

        expect(t.columns.id).toEqual({ type: 'bigint', mandatory: true, identity: 'always' });
        expect(t.columns.short).toEqual({ type: 'text', mandatory: false, computed: ['"left"(note, 10)'] });
        expect(t.unique).toEqual({ uq_note: { columns: ['note', 'id'], 'nulls-not-distinct': true } });
        expect(t['foreign-keys']!.fk_self.deferrable).toBe('initially deferred');
        expect(t.indexes).toEqual({ ix_note: {
            columns: [{ expression: ['lower(note)'] }, { column: 'id', descending: true, nulls: 'last' }, { column: 'note', 'operator-class': 'text_pattern_ops' }],
            unique: true, method: 'btree', condition: ['(note IS NOT NULL)'], 'nulls-not-distinct': true,
        } });
    });

    test('leaves out what is never compared: comments, triggers, views and functions, extensions, and the columns that a rename keeps the same', () => {
        const description = describeSchema({ ...bookshop(), synced: [{ table: 'customer', from: 'mail', to: 'email' }] });

        expect(JSON.stringify(description)).not.toMatch(/comment|People who buy|trg_orders_total|v_order_totals|refresh_order_total|synced/);
        expect(Object.keys(description)).toEqual(['format', 'covers', 'tables', 'sequences', 'enums', 'domains']);
    });

    test('is the same text for the same schema whatever the order of its tables, columns and constraints, and ends with a line break', () => {
        const turned = bookshop();
        turned.tables.reverse();
        turned.tables.forEach(each => each.columns.reverse());

        expect(descriptionText(describeSchema(turned))).toBe(descriptionText(describeSchema(bookshop())));
        expect(descriptionText(describeSchema(bookshop()))).toMatch(/^\{\n {2}"format": 1,\n[\s\S]*\n\}\n$/);
    });
});

// M7.29-AC-21
describe('White space in an expression', () => {
    test('is one space outside the texts of the expression, and stays as it is inside them', () => {
        expect(oneSpaceOutsideTexts("CASE\n    WHEN (a  >  1) THEN 'two  spaces\n and a line'::text\n    ELSE 'it''s   so'::text\nEND")).toBe("CASE WHEN (a > 1) THEN 'two  spaces\n and a line'::text ELSE 'it''s   so'::text END");
        expect(oneSpaceOutsideTexts('  ("Odd  Name"  >  1)  ')).toBe('("Odd  Name" > 1)');
    });

    test('is applied to every expression of a description', () => {
        const { t } = describeSchema(only([table('t', [{ name: 'a', type: 'integer', nullable: true, default: "CASE\n    WHEN true THEN 1\n    ELSE 2\nEND" }],
            { checks: [{ name: 'ck', expression: "(a  >\n 0)" }], indexes: [{ name: 'ix', unique: false, method: 'btree', columns: ['a'], condition: "(a\n > 1)" }] })])).tables;

        expect([t.columns.a.default, t.checks!.ck.expression, t.indexes!.ix.condition]).toEqual([['CASE WHEN true THEN 1 ELSE 2 END'], ['(a > 0)'], ['(a > 1)']]);
    });
});

// M7.29-AC-18: PostgreSQL reads its own text of some expressions back into another text, and a database has the one or the other.
describe('The forms of an expression in a description', () => {
    const INSTALLED = "((place)::text = ANY ((ARRAY['HALL'::character varying, 'CELLAR'::character varying])::text[]))";
    const STAYS = "((place)::text = ANY (ARRAY[('HALL'::character varying)::text, ('CELLAR'::character varying)::text]))";
    const shelf = () => only([table('shelf', [
        { name: 'place', type: 'character varying', typeDetails: '10', nullable: false, default: STAYS },
        { name: 'known', type: 'boolean', nullable: true, generated: STAYS },
    ], { checks: [{ name: 'ck_place', expression: STAYS }], indexes: [{ name: 'ix', unique: false, method: 'btree', columns: [`(${STAYS})`], condition: STAYS }] })],
    { domains: [{ name: 'spot', type: 'character varying', nullable: true, default: STAYS, checks: [{ name: 'ck_spot', expression: STAYS }] }] });
    /** The forms as the reader of a database knows them, by the form that stays. */
    const forms = (text: string) => (text === STAYS ? [INSTALLED, STAYS] : text === `(${STAYS})` ? [`(${INSTALLED})`, `(${STAYS})`] : [text]);

    test('are all there, the one that stays last, wherever a table or a domain has an expression', () => {
        const { tables: { shelf: described }, domains } = describeSchema(shelf(), forms);

        expect([described.columns.place.default, described.columns.known.computed, described.checks!.ck_place.expression, described.indexes!.ix.condition, domains.spot.default,
            domains.spot.checks!.ck_spot.expression]).toEqual(Array(6).fill([INSTALLED, STAYS]));
        expect(described.indexes!.ix.columns).toEqual([{ expression: [`(${INSTALLED})`, `(${STAYS})`] }]);
    });

    test('are the text of the model alone where nobody knows another form, each form once and with one space', () => {
        expect(describeSchema(shelf()).tables.shelf.checks!.ck_place.expression).toEqual([STAYS]);
        expect(describeSchema(shelf(), () => [` ${STAYS}`, `${STAYS}  `, INSTALLED.replace(' = ', '\n  =  '), STAYS]).tables.shelf.checks!.ck_place.expression).toEqual([INSTALLED, STAYS]);
    });
});
