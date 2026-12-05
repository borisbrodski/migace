import { describe, expect, test } from 'vitest';
import { canonicalForm, compare, differencesText, fingerprint, type MaterializedView, type SchemaModel } from '../src/index.js';
import { bookshop } from './bookshop-model.js';

const SALES: MaterializedView = {
    name: 'mv_customer_sales',
    columns: [{ name: 'customer_id', type: 'bigint' }, { name: 'total', type: 'bigint' }],
    definition: ' SELECT customer_id,\n    sum(total_cents) AS total\n   FROM orders\n  GROUP BY customer_id;',
    indexes: [{ name: 'ix_mv_customer_sales', unique: true, method: 'btree', columns: ['customer_id'] }],
};

function withSales(change: (view: MaterializedView) => void = () => undefined): SchemaModel {
    const view = structuredClone(SALES);
    change(view);
    return { ...bookshop(), materializedViews: [view] };
}

// M5.5-AC-07, M5.5-AC-10
describe('A materialized view in the canonical form', () => {
    test('has its columns with their types in their order and its query, and its indexes belong to it', () => {
        expect(canonicalForm(withSales())).toContain([
            'materialized view mv_customer_sales',
            '  columns: customer_id bigint, total bigint',
            '  definition:',
            '    | SELECT customer_id,',
            '    |    sum(total_cents) AS total',
            '    |   FROM orders',
            '    |  GROUP BY customer_id;',
            '',
            'index mv_customer_sales.ix_mv_customer_sales',
            '  columns: customer_id',
            '  method: btree',
            '  unique: yes',
        ].join('\n'));
    });

    test('changes the fingerprint', () => {
        expect(fingerprint(withSales())).not.toBe(fingerprint(bookshop()));
    });
});

// M5.5-AC-10
describe('The fingerprint of a schema without a materialized view', () => {
    test('is the one from before materialized views were in the model', () => {
        expect(fingerprint(bookshop())).toBe('c3ed70320c9fd56a2862039224b9bc20388d4cebf1d392031ae1e59024d4715d');
    });
});

// M5.5-AC-08, M5.5-AC-09
describe('The comparison of materialized views', () => {
    test('lists a missing materialized view once, not once with each of its indexes', () => {
        expect(differencesText(compare(withSales(), bookshop()))).toBe('missing     materialized view mv_customer_sales\n');
    });

    test('lists an unexpected materialized view once', () => {
        expect(differencesText(compare(bookshop(), withSales()))).toBe('unexpected  materialized view mv_customer_sales\n');
    });

    test('names the columns when they differ', () => {
        expect(differencesText(compare(withSales(), withSales(view => { view.columns[1].type = 'numeric'; }))))
            .toBe('different   materialized view mv_customer_sales: columns: expected customer_id bigint, total bigint, actual customer_id bigint, total numeric\n');
    });

    test('names the query when it differs, as PostgreSQL writes it', () => {
        expect(differencesText(compare(withSales(), withSales(view => { view.definition = ' SELECT customer_id,\n    0 AS total\n   FROM orders;'; }))))
            .toMatch(/^different {3}materialized view mv_customer_sales: definition: expected\n/);
    });

    test('lists a missing index of a materialized view that is there', () => {
        expect(differencesText(compare(withSales(), withSales(view => { view.indexes = []; }))))
            .toBe('missing     index mv_customer_sales.ix_mv_customer_sales\n');
    });
});
