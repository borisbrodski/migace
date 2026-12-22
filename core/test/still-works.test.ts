import { describe, expect, test } from 'vitest';
import { type SchemaModel, stillWorks } from '../src/index.js';
import { bookshop, table } from './bookshop-model.js';

/** What an application of the bookshop would miss after a change of its schema: the rule and the message of every finding. */
function after(change: (model: SchemaModel) => void): string[] {
    const changed = bookshop();
    change(changed);
    return stillWorks(bookshop(), changed).map(each => `${each.rule}: ${each.message}`);
}

const customer = (model: SchemaModel) => model.tables[0];
const orders = (model: SchemaModel) => model.tables[1];
const column = (model: SchemaModel, name: string) => orders(model).columns.find(each => each.name === name)!;

// M7.9-AC-07, M7.9-AC-08: the rules of "old <= started" in the design, upgrade-phases.md
describe('An application written for a schema still works on a later one', () => {
    test('that is the same', () => {
        expect(stillWorks(bookshop(), bookshop())).toEqual([]);
    });

    test('a finding names its rule, the object, and what is wrong in one sentence', () => {
        const changed = bookshop();
        changed.tables.pop();

        expect(stillWorks(bookshop(), changed)).toEqual([{ rule: 'table-gone', object: 'table orders', message: 'The table orders is gone.' }]);
    });

    describe('not when', () => {
        test('a table is gone; its columns and constraints are not listed one by one', () => {
            expect(after(model => { model.tables.shift(); })).toEqual(['table-gone: The table customer is gone.']);
        });

        test('a column is gone', () => {
            expect(after(model => { customer(model).columns.pop(); })).toEqual(['column-gone: The column customer.mail is gone.']);
        });

        test('a column has another name: for the application the old one is gone, and the new one is a column it does not know', () => {
            expect(after(model => { column(model, 'total_cents').name = 'total'; })).toEqual([
                'column-gone: The column orders.total_cents is gone.',
                'new-mandatory-column: The new column orders.total takes no empty value and has no default. An insert of the application does not know the column.',
            ]);
        });

        test('a column has another type, or another length', () => {
            expect(after(model => { column(model, 'total_cents').type = 'bigint'; }))
                .toEqual(['type-changed: The column orders.total_cents has the type bigint. It had the type integer.']);
            expect(after(model => { column(model, 'status').typeDetails = '10'; }))
                .toEqual(['type-changed: The column orders.status has the type character varying(10). It had the type character varying(20).']);
        });

        test('a column that could be empty no longer can, with a default or without one', () => {
            expect(after(model => { customer(model).columns[2].nullable = false; }))
                .toEqual(['no-longer-empty: The column customer.mail no longer takes an empty value. The application may write one.']);
            expect(after(model => { Object.assign(customer(model).columns[2], { nullable: false, default: "''" }); })).toHaveLength(1);
        });

        test('a new column of an old table takes no empty value and has no default', () => {
            expect(after(model => { orders(model).columns.push({ name: 'note', type: 'text', nullable: false }); }))
                .toEqual(['new-mandatory-column: The new column orders.note takes no empty value and has no default. An insert of the application does not know the column.']);
        });

        test('a mandatory column lost the default that an insert of the application may rely on', () => {
            expect(after(model => { delete column(model, 'status').default; }))
                .toEqual(['default-gone: The column orders.status has no default any more and takes no empty value. An insert of the application may rely on the default.']);
            expect(after(model => { delete column(model, 'id').identity; })).toHaveLength(1);
        });

        test('an old table has a new check constraint, a new unique constraint, a new foreign key or a new primary key', () => {
            expect(after(model => { orders(model).checks.push({ name: 'ck_orders_status', expression: "(status <> '')" }); }))
                .toEqual(['new-constraint: The table orders has the new check constraint ck_orders_status. A write of the application may break it.']);
            expect(after(model => { orders(model).uniques.push({ name: 'uq_orders_customer', columns: ['customer_id'] }); }))
                .toEqual(['new-constraint: The table orders has the new unique constraint uq_orders_customer. A write of the application may break it.']);
            expect(after(model => {
                customer(model).foreignKeys.push({ name: 'fk_customer_first_order', columns: ['id'], target: 'orders', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'no action' });
            })).toEqual(['new-constraint: The table customer has the new foreign key fk_customer_first_order. A write of the application may break it.']);
            expect(after(model => { orders(model).primaryKey = { name: 'orders_pkey', columns: ['id', 'customer_id'] }; }))
                .toEqual(['new-constraint: The table orders has the new primary key orders_pkey. A write of the application may break it.']);
        });

        test('an old table has a new unique index', () => {
            expect(after(model => { orders(model).indexes.push({ name: 'ux_orders_customer', unique: true, method: 'btree', columns: ['customer_id'] }); }))
                .toEqual(['new-constraint: The table orders has the new unique index ux_orders_customer. A write of the application may break it.']);
        });

        test('a value of an enum is gone, or the enum', () => {
            const old = { ...bookshop(), enums: [{ name: 'order_state', labels: ['open', 'paid', 'sent'] }, { name: 'cover', labels: ['hard', 'soft'] }] };
            const now = { ...bookshop(), enums: [{ name: 'order_state', labels: ['open', 'sent', 'returned'] }] };

            expect(stillWorks(old, now).map(each => `${each.rule}: ${each.message}`)).toEqual([
                "enum-value-gone: The value 'paid' of the enum order_state is gone.",
                'enum-gone: The enum cover is gone.',
            ]);
        });

        test('a sequence is gone', () => {
            expect(after(model => { model.sequences = []; })).toEqual(['sequence-gone: The sequence bookshop_seq is gone.']);
        });
    });

    describe('also when', () => {
        test('there is a new table, whatever its columns and constraints are', () => {
            expect(after(model => {
                model.tables.push(table('review', [{ name: 'id', type: 'bigint', nullable: false }, { name: 'text', type: 'text', nullable: false }], {
                    primaryKey: { name: 'review_pkey', columns: ['id'] }, checks: [{ name: 'ck_review_text', expression: "(text <> '')" }],
                }));
            })).toEqual([]);
        });

        test('an old table has a new column that takes an empty value, has a default, or gets its value from the database', () => {
            expect(after(model => {
                orders(model).columns.push(
                    { name: 'note', type: 'text', nullable: true },
                    { name: 'channel', type: 'text', nullable: false, default: "'shop'::text" },
                    { name: 'number', type: 'bigint', nullable: false, identity: 'always' },
                    { name: 'total', type: 'integer', nullable: false, generated: '(total_cents / 100)' },
                );
            })).toEqual([]);
        });

        test('a mandatory column may now be empty', () => {
            expect(after(model => { column(model, 'total_cents').nullable = true; })).toEqual([]);
        });

        test('a constraint is gone, of any kind', () => {
            expect(after(model => {
                Object.assign(orders(model), { checks: [], foreignKeys: [] });
                Object.assign(customer(model), { uniques: [] });
                delete customer(model).primaryKey;
            })).toEqual([]);
        });

        test('a constraint has another name: it is the constraint that the application knows', () => {
            expect(after(model => {
                orders(model).checks[0].name = 'orders_total_check';
                orders(model).foreignKeys[0].name = 'orders_customer_fkey';
                customer(model).uniques[0].name = 'customer_mail_key';
                customer(model).primaryKey!.name = 'pk_customer';
            })).toEqual([]);
        });

        test('there is a new index that is not unique, or an index is gone', () => {
            expect(after(model => {
                orders(model).indexes = [{ name: 'ix_orders_status', unique: false, method: 'btree', columns: ['status'] }];
            })).toEqual([]);
        });

        test('an enum has a new value, and there is a new enum and a new sequence', () => {
            const old = { ...bookshop(), enums: [{ name: 'order_state', labels: ['open', 'paid'] }] };
            const now = { ...bookshop(), enums: [{ name: 'order_state', labels: ['open', 'held', 'paid'] }, { name: 'cover', labels: ['hard'] }] };
            now.sequences.push({ ...now.sequences[0], name: 'review_seq' });

            expect(stillWorks(old, now)).toEqual([]);
        });

        test('views, functions and triggers differ: their rule is another one', () => {
            expect(after(model => {
                model.views = [];
                model.routines = [];
                orders(model).triggers = [];
            })).toEqual([]);
        });
    });

    test('the findings stand in the order of the old schema: its tables with their columns, then the new columns and constraints of each, then enums and sequences', () => {
        expect(after(model => {
            model.sequences = [];
            orders(model).checks.push({ name: 'ck_new', expression: '(id > 0)' });
            orders(model).columns.shift();
            customer(model).columns[1].type = 'text';
            delete customer(model).columns[1].typeDetails;
        }).map(text => text.split(':')[0])).toEqual(['type-changed', 'column-gone', 'new-constraint', 'sequence-gone']);
    });
});
