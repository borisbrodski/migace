import { describe, expect, test } from 'vitest';
import { changesBetween } from '../../src/make/changes.js';
import { column, CUSTOMER, ID, model, table } from './models.js';

const ORDERS = table('orders', [ID, column('customer_id', 'bigint', undefined, { nullable: false }), column('total', 'integer')], {
    primaryKey: { name: 'orders_pkey', columns: ['id'] },
    foreignKeys: [{ name: 'fk_orders_customer', columns: ['customer_id'], target: 'customer', targetColumns: ['id'], onUpdate: 'a', onDelete: 'a' }],
    indexes: [{ name: 'ix_orders_customer', unique: false, method: 'btree', columns: ['customer_id'] }],
});

/** The changes from B, the database that the snippets reach, to A, the schema of schema/. */
const changes = (a: ReturnType<typeof model>, b: ReturnType<typeof model>) => changesBetween(a, b);

/** CUSTOMER with one column changed. */
const customerWith = (name: string, change: Partial<ReturnType<typeof column>>) =>
    ({ ...CUSTOMER, columns: CUSTOMER.columns.map(each => (each.name === name ? { ...each, ...change } : each)) });

// M6.1-AC-03
describe('The changes between two equal models', () => {
    test('are none', () => {
        expect(changes(model([CUSTOMER, ORDERS]), model([CUSTOMER, ORDERS]))).toEqual([]);
    });
});

// M6.1-AC-05, M6.1-AC-15
describe('The changes of tables', () => {
    test('a missing table is created, with all that it has', () => {
        expect(changes(model([CUSTOMER, ORDERS]), model([CUSTOMER]))).toEqual([{ kind: 'create-table', table: ORDERS }]);
    });

    test('an unexpected table is dropped', () => {
        expect(changes(model([CUSTOMER]), model([CUSTOMER, ORDERS]))).toEqual([{ kind: 'drop-table', table: 'orders', references: ['customer'] }]);
    });
});

// M6.1-AC-06, M6.1-AC-07, M6.1-AC-08, M6.1-AC-09, M6.1-AC-10, M6.1-AC-11, M6.1-AC-12, M6.1-AC-13, M6.1-AC-15
describe('The changes of columns', () => {
    test('a missing column is added, an unexpected one dropped', () => {
        const level = column('level', 'character varying', '10');
        const a = model([{ ...CUSTOMER, columns: [...CUSTOMER.columns.filter(each => each.name !== 'mail'), level] }]);

        expect(changes(a, model([CUSTOMER]))).toEqual([
            { kind: 'add-column', table: 'customer', column: level },
            { kind: 'drop-column', table: 'customer', column: 'mail' },
        ]);
    });

    test.each([
        ['a longer varchar', ['character varying', '255'], ['character varying', '500'], true],
        ['varchar to text', ['character varying', '255'], ['text'], true],
        ['integer to bigint', ['integer'], ['bigint'], true],
        ['smallint to integer', ['smallint'], ['integer'], true],
        ['smallint to bigint', ['smallint'], ['bigint'], true],
        ['a numeric with more digits before and after the point', ['numeric', '10,2'], ['numeric', '12,3'], true],
        ['a shorter varchar', ['character varying', '255'], ['character varying', '100'], false],
        ['bigint to integer', ['bigint'], ['integer'], false],
        ['a numeric with fewer digits before the point', ['numeric', '10,2'], ['numeric', '10,4'], false],
        ['text to integer', ['text'], ['integer'], false],
    ])('a new type, %s, says whether it is wider', (_, [fromType, fromDetails], [toType, toDetails], wider) => {
        const from = column('mail', fromType, fromDetails);
        const to = column('mail', toType, toDetails);

        const withMail = (mail: ReturnType<typeof column>) => ({ ...CUSTOMER, columns: [...CUSTOMER.columns.slice(0, 2), mail] });

        expect(changes(model([withMail(to)]), model([withMail(from)]))).toEqual([
            { kind: 'change-type', table: 'customer', column: 'mail', from, to, wider },
        ]);
    });

    test('a column that becomes mandatory, and one that may become empty', () => {
        expect(changes(model([customerWith('mail', { nullable: false })]), model([CUSTOMER]))).toEqual([{ kind: 'set-not-null', table: 'customer', column: customerWith('mail', { nullable: false }).columns[2] }]);
        expect(changes(model([CUSTOMER]), model([customerWith('mail', { nullable: false })]))).toEqual([{ kind: 'drop-not-null', table: 'customer', column: 'mail' }]);
    });

    test('a default that appears, changes or goes', () => {
        expect(changes(model([customerWith('mail', { default: "''::character varying" })]), model([CUSTOMER])))
            .toEqual([{ kind: 'set-default', table: 'customer', column: 'mail', default: "''::character varying" }]);
        expect(changes(model([CUSTOMER]), model([customerWith('mail', { default: "''::character varying" })])))
            .toEqual([{ kind: 'drop-default', table: 'customer', column: 'mail' }]);
    });
});

// M6.1-AC-14, M6.1-AC-20
describe('The changes of constraints and indexes', () => {
    const FK = ORDERS.foreignKeys[0];
    const INDEX = ORDERS.indexes[0];
    const bare = { ...ORDERS, foreignKeys: [], indexes: [], checks: [], uniques: [] };
    const CHECK = { name: 'ck_total', expression: '(total >= 0)' };
    const UNIQUE = { name: 'uq_orders_total', columns: ['total'] };

    test('a missing one is added, an unexpected one dropped, with its table', () => {
        const full = { ...ORDERS, checks: [CHECK], uniques: [UNIQUE] };

        expect(changes(model([CUSTOMER, full]), model([CUSTOMER, bare]))).toEqual([
            { kind: 'add-unique', table: 'orders', constraint: UNIQUE },
            { kind: 'add-foreign-key', table: 'orders', foreignKey: FK },
            { kind: 'add-check', table: 'orders', check: CHECK },
            { kind: 'add-index', table: 'orders', index: INDEX },
        ]);
        expect(changes(model([CUSTOMER, bare]), model([CUSTOMER, full]))).toEqual([
            { kind: 'drop-unique', table: 'orders', constraint: 'uq_orders_total' },
            { kind: 'drop-foreign-key', table: 'orders', constraint: 'fk_orders_customer', target: 'customer' },
            { kind: 'drop-check', table: 'orders', constraint: 'ck_total' },
            { kind: 'drop-index', table: 'orders', index: 'ix_orders_customer' },
        ]);
    });

    test('a changed one is dropped and added again', () => {
        const wider = { ...INDEX, columns: ['customer_id', 'total'] };

        expect(changes(model([CUSTOMER, { ...ORDERS, indexes: [wider] }]), model([CUSTOMER, ORDERS]))).toEqual([
            { kind: 'drop-index', table: 'orders', index: 'ix_orders_customer' },
            { kind: 'add-index', table: 'orders', index: wider },
        ]);
    });

    test('one with the same definition and another name is renamed', () => {
        const a = model([CUSTOMER, { ...ORDERS, foreignKeys: [{ ...FK, name: 'fk_orders_customer_id' }], indexes: [{ ...INDEX, name: 'ix_orders_by_customer' }] }]);

        expect(changes(a, model([CUSTOMER, ORDERS]))).toEqual([
            { kind: 'rename-constraint', table: 'orders', from: 'fk_orders_customer', to: 'fk_orders_customer_id' },
            { kind: 'rename-index', table: 'orders', from: 'ix_orders_customer', to: 'ix_orders_by_customer' },
        ]);
    });

    test('a new primary key is added, and one that goes is dropped', () => {
        const withoutKey = { ...CUSTOMER, primaryKey: undefined };

        expect(changes(model([CUSTOMER]), model([withoutKey]))).toEqual([{ kind: 'add-primary-key', table: 'customer', constraint: CUSTOMER.primaryKey }]);
        expect(changes(model([withoutKey]), model([CUSTOMER]))).toEqual([{ kind: 'drop-primary-key', table: 'customer', constraint: 'customer_pkey' }]);
    });
});

// M6.1-AC-18
describe('Rename candidates', () => {
    test('in one table, a missing and an unexpected column of the same type and nullability', () => {
        const mail = CUSTOMER.columns[2];
        const email = { ...mail, name: 'email' };

        expect(changes(model([customerWith('mail', { name: 'email' })]), model([CUSTOMER]))).toEqual([
            { kind: 'rename-column', table: 'customer', from: mail, to: email },
        ]);
    });

    test('not for columns of another type or nullability', () => {
        expect(changes(model([customerWith('mail', { name: 'email', nullable: false })]), model([CUSTOMER])).map(change => change.kind))
            .toEqual(['add-column', 'drop-column']);
    });

    test('a missing and an unexpected table with the same columns', () => {
        expect(changes(model([{ ...CUSTOMER, name: 'client' }]), model([CUSTOMER]))).toEqual([
            { kind: 'rename-table', from: CUSTOMER, to: { ...CUSTOMER, name: 'client' } },
        ]);
    });
});

// M6.1-AC-16
describe('Sequences, enums, domains and materialized views', () => {
    const SEQUENCE = { name: 'seq_orders', type: 'bigint', start: '1', increment: '1', min: '1', max: '9223372036854775807', cache: '1', cycle: false };
    const ENUM = { name: 'order_state', labels: ['new', 'paid'] };

    test('are created, changed or dropped', () => {
        expect(changes(model([], { sequences: [SEQUENCE], enums: [ENUM] }), model([]))).toEqual([
            { kind: 'create-sequence', sequence: SEQUENCE },
            { kind: 'create-enum', enum: ENUM },
        ]);
        expect(changes(model([], { sequences: [{ ...SEQUENCE, increment: '50' }] }), model([], { sequences: [SEQUENCE] })))
            .toEqual([{ kind: 'change-sequence', from: SEQUENCE, to: { ...SEQUENCE, increment: '50' } }]);
        expect(changes(model([]), model([], { sequences: [SEQUENCE], enums: [ENUM] }))).toEqual([
            { kind: 'drop-sequence', name: 'seq_orders' },
            { kind: 'drop-enum', name: 'order_state' },
        ]);
    });

    test('a new label at the end of an enum, and any other change of the labels', () => {
        expect(changes(model([], { enums: [{ ...ENUM, labels: ['new', 'paid', 'sent'] }] }), model([], { enums: [ENUM] })))
            .toEqual([{ kind: 'change-enum', from: ENUM, to: { ...ENUM, labels: ['new', 'paid', 'sent'] } }]);
    });
});

// M6.1-AC-04
describe('Views, functions, procedures, triggers and extensions', () => {
    test('are left to schema/, an extension to an administrator', () => {
        const a = model([{ ...CUSTOMER, triggers: [{ name: 'tr_audit', timing: 'after', events: ['insert'], level: 'row', function: 'audit()' }] }], {
            views: [{ name: 'v_customers', definition: 'select 1' }],
            routines: [{ kind: 'function', name: 'audit', arguments: '', returns: 'trigger', language: 'plpgsql', body: 'begin end' }],
            extensions: [{ name: 'pg_trgm' }],
        });

        expect(changes(a, model([CUSTOMER]))).toEqual([
            { kind: 'left-to-schema', what: 'trigger customer.tr_audit' },
            { kind: 'left-to-schema', what: 'view v_customers' },
            { kind: 'left-to-schema', what: 'function audit()' },
            { kind: 'extension', name: 'pg_trgm' },
        ]);
    });
});

describe('Changes that only some schemas have', () => {
    const changes = (a: Parameters<typeof changesBetween>[0], b: Parameters<typeof changesBetween>[1]) => changesBetween(a, b);

    test('a comment on a table or a column that appears, changes or goes', () => {
        const commented = table('customer', [{ ...CUSTOMER.columns[2], comment: 'Where the invoice goes' }, ...CUSTOMER.columns.slice(0, 2)], { primaryKey: CUSTOMER.primaryKey, comment: 'People who buy' });
        const plain = table('customer', [CUSTOMER.columns[2], ...CUSTOMER.columns.slice(0, 2)], { primaryKey: CUSTOMER.primaryKey });

        expect(changes(model([commented]), model([plain]))).toEqual([
            { kind: 'set-comment', on: 'table customer', comment: 'People who buy' },
            { kind: 'set-comment', on: 'column customer.mail', comment: 'Where the invoice goes' },
        ]);
        expect(changes(model([plain]), model([commented]))).toEqual([{ kind: 'set-comment', on: 'table customer' }, { kind: 'set-comment', on: 'column customer.mail' }]);
    });

    test('a foreign key or a check with the same definition and another name is renamed', () => {
        const fk = { name: 'fk_a', columns: ['id'], target: 'book', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'no action' };
        const check = { name: 'ck_a', expression: '(id > 0)' };
        const before = table('customer', [ID], { foreignKeys: [fk], checks: [check] });
        const after = table('customer', [ID], { foreignKeys: [{ ...fk, name: 'fk_b' }], checks: [{ ...check, name: 'ck_b' }] });

        expect(changes(model([after]), model([before]))).toEqual([
            { kind: 'rename-constraint', table: 'customer', from: 'fk_a', to: 'fk_b' },
            { kind: 'rename-constraint', table: 'customer', from: 'ck_a', to: 'ck_b' },
        ]);
    });

    test('a domain and a materialized view that appear, change or go', () => {
        const domain = { name: 'positive', type: 'integer', nullable: true, checks: [] };
        const view = { name: 'mv_sales', columns: [], definition: ' SELECT 1;', indexes: [] };

        expect(changes(model([], { domains: [domain], materializedViews: [view] }), model([]))).toEqual([
            { kind: 'create-domain', domain }, { kind: 'create-materialized-view', view },
        ]);
        expect(changes(model([], { domains: [{ ...domain, type: 'bigint' }], materializedViews: [{ ...view, definition: ' SELECT 2;' }] }),
            model([], { domains: [domain], materializedViews: [view] }))).toEqual([
            { kind: 'change-domain', from: domain, to: { ...domain, type: 'bigint' } },
            { kind: 'change-materialized-view', from: view, to: { ...view, definition: ' SELECT 2;' } },
        ]);
        expect(changes(model([]), model([], { domains: [domain], materializedViews: [view] }))).toEqual([
            { kind: 'drop-domain', name: 'positive' }, { kind: 'drop-materialized-view', name: 'mv_sales' },
        ]);
    });
});
