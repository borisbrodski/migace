import { describe, expect, test } from 'vitest';
import { checksToAsk, deletesStopped, type SchemaModel, stillWorks } from '../src/index.js';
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

        // M7.32-AC-19: the most ordinary change of a Hibernate project, a new optional reference, was refused.
        describe('a constraint that the older release cannot break is no finding', () => {
            const SUPPLIER = { name: 'supplier_id', type: 'bigint', nullable: true };
            const KEY = { name: 'fk_orders_supplier', columns: ['supplier_id'], target: 'supplier', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'no action' };
            const withSupplier = (more: (model: SchemaModel) => void = () => undefined, column: Record<string, unknown> = {}) => after(model => {
                orders(model).columns.push({ ...SUPPLIER, ...column } as typeof SUPPLIER);
                more(model);
            });

            test('a new foreign key on a new column that may be empty and has no default: the older release writes none of it, so its rows have it empty', () => {
                expect(withSupplier(model => { orders(model).foreignKeys.push(KEY); })).toEqual([]);
            });

            test('with a default the finding stays, because the older release writes the default with every insert; and with a column that the older release has', () => {
                const FINDING = ['new-constraint: The table orders has the new foreign key fk_orders_supplier. A write of the application may break it.'];
                expect(withSupplier(model => { orders(model).foreignKeys.push(KEY); }, { default: '1' })).toEqual(FINDING);
                expect(withSupplier(model => { orders(model).foreignKeys.push({ ...KEY, columns: ['supplier_id', 'customer_id'], targetColumns: ['id', 'customer_id'] }); })).toEqual(FINDING);
            });

            test('a column that the older release has is one that it writes, also where it may be empty and has no default: the finding stays', () => {
                const [old, changed] = [bookshop(), bookshop()];
                for (const model of [old, changed]) {
                    orders(model).columns.push(SUPPLIER);
                }
                orders(changed).foreignKeys.push(KEY);

                expect(stillWorks(old, changed).map(each => each.message)).toEqual(['The table orders has the new foreign key fk_orders_supplier. A write of the application may break it.']);
            });

            test('a new unique constraint or unique index on such columns, unless it treats empty values as equal', () => {
                expect(withSupplier(model => { orders(model).uniques.push({ name: 'uq_orders_supplier', columns: ['supplier_id'] }); })).toEqual([]);
                expect(withSupplier(model => { orders(model).indexes.push({ name: 'ux_orders_supplier', unique: true, method: 'btree', columns: ['supplier_id'] }); })).toEqual([]);
                expect(withSupplier(model => { orders(model).uniques.push({ name: 'uq_orders_supplier', columns: ['supplier_id'], nullsNotDistinct: true }); }))
                    .toEqual(['new-constraint: The table orders has the new unique constraint uq_orders_supplier. A write of the application may break it: it treats empty values as equal, and every row of the application has supplier_id empty.']);
                expect(withSupplier(model => { orders(model).indexes.push({ name: 'ux_orders_supplier', unique: true, method: 'btree', columns: ['supplier_id'], nullsNotDistinct: true }); }))
                    .toHaveLength(1);
                // An index on an expression: what it computes from is not known here.
                expect(withSupplier(model => { orders(model).indexes.push({ name: 'ux_orders_supplier', unique: true, method: 'btree', columns: ['(supplier_id + 1)'] }); })).toHaveLength(1);
            });

            test('a new check on such columns that holds for a row in which they are empty, which the proof finds out by asking its database', () => {
                const check = (model: SchemaModel) => { orders(model).checks.push({ name: 'ck_orders_supplier', expression: '(supplier_id > 0)', columns: ['supplier_id'] }); };
                const changed = bookshop();
                orders(changed).columns.push(SUPPLIER);
                check(changed);

                expect(stillWorks(bookshop(), changed, 'older', { holdWhenEmpty: new Set(['orders.ck_orders_supplier']) })).toEqual([]);
                // Nobody asked, or the database said that it does not hold.
                expect(stillWorks(bookshop(), changed, 'older', { holdWhenEmpty: new Set() }).map(each => each.message))
                    .toEqual(['The table orders has the new check constraint ck_orders_supplier. A write of the application may break it: it does not hold for a row in which supplier_id is empty, and every row of the application has it so.']);
                expect(stillWorks(bookshop(), changed).map(each => each.message)).toEqual(['The table orders has the new check constraint ck_orders_supplier. A write of the application may break it.']);
            });

            test('the checks that the proof has to ask its database about are those on new columns that may be empty', () => {
                const changed = bookshop();
                orders(changed).columns.push(SUPPLIER);
                orders(changed).checks.push({ name: 'ck_orders_supplier', expression: '(supplier_id > 0)', columns: ['supplier_id'] },
                    { name: 'ck_orders_both', expression: '(supplier_id <> customer_id)', columns: ['supplier_id', 'customer_id'] });

                expect(checksToAsk(bookshop(), changed)).toEqual([{ table: 'orders', check: 'ck_orders_supplier', expression: '(supplier_id > 0)' }]);
            });

            test('the new version is held as before: a constraint that the database still has and schema/ does not is a finding', () => {
                const changed = bookshop();
                orders(changed).columns.push(SUPPLIER);
                orders(changed).foreignKeys.push(KEY);

                expect(stillWorks(bookshop(), changed, 'newer').map(each => each.rule)).toContain('new-constraint');
            });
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

// M7.12-AC-01: schema/ <= started, the owner's ">=". The same rules, seen from the new version of the application.
describe('The new version of an application works on the database before the phase finish', () => {
    /** What the new version, written for the bookshop, would miss on a database that is not there yet. */
    const before = (notYet: (model: SchemaModel) => void) => {
        const started = bookshop();
        notYet(started);
        return stillWorks(bookshop(), started, 'newer').map(each => `${each.rule}: ${each.message}`);
    };

    test('when the database has everything that schema/ has', () => {
        expect(stillWorks(bookshop(), bookshop(), 'newer')).toEqual([]);
        // What the database still has and schema/ no longer has does not disturb, as long as a write need not know it.
        expect(before(model => {
            orders(model).columns.push({ name: 'old_note', type: 'text', nullable: true });
            model.tables.push(table('old_table', [{ name: 'id', type: 'bigint', nullable: false }]));
        })).toEqual([]);
    });

    test('not when a table, a column, a value of an enum or a sequence that schema/ has is not there yet: the part that brings it belongs in the phase start', () => {
        expect(before(model => { model.tables.shift(); })).toEqual(['table-gone: The table customer is not there yet.']);
        expect(before(model => { customer(model).columns.pop(); })).toEqual(['column-gone: The column customer.mail is not there yet.']);
        expect(before(model => { model.sequences = []; })).toEqual(['sequence-gone: The sequence bookshop_seq is not there yet.']);
        const expected = { ...bookshop(), enums: [{ name: 'order_state', labels: ['open', 'paid'] }, { name: 'cover', labels: ['hard'] }] };
        const started = { ...bookshop(), enums: [{ name: 'order_state', labels: ['open'] }] };
        expect(stillWorks(expected, started, 'newer').map(each => `${each.rule}: ${each.message}`)).toEqual([
            "enum-value-gone: The value 'paid' of the enum order_state is not there yet.",
            'enum-gone: The enum cover is not there yet.',
        ]);
    });

    test('not when a column has another type than in schema/, takes no empty value yet, or has no default yet', () => {
        expect(before(model => { column(model, 'total_cents').type = 'bigint'; }))
            .toEqual(['type-changed: The column orders.total_cents has the type bigint. In schema/ it has the type integer.']);
        expect(before(model => { customer(model).columns[2].nullable = false; }))
            .toEqual(['no-longer-empty: The column customer.mail takes no empty value yet. The new version may write one.']);
        expect(before(model => { delete column(model, 'status').default; }))
            .toEqual(['default-gone: The column orders.status has no default yet and takes no empty value. An insert of the new version may rely on the default.']);
    });

    // M7.12-AC-04: a plain drop of a mandatory column in the phase finish
    test('not when the database still has a mandatory column without a default that schema/ no longer has: an insert of the new version leaves it out', () => {
        expect(before(model => { orders(model).columns.push({ name: 'note', type: 'text', nullable: false }); }))
            .toEqual(['new-mandatory-column: The column orders.note, which schema/ does not have, takes no empty value and has no default. An insert of the new version does not know the column.']);
    });

    test('not when the database still has a constraint that schema/ no longer has', () => {
        expect(before(model => { orders(model).checks.push({ name: 'ck_orders_status', expression: "(status <> '')" }); }))
            .toEqual(['new-constraint: The table orders still has the check constraint ck_orders_status, which schema/ does not have. A write of the new version may break it.']);
    });

    test('with the same rules and the same objects as for the older version: only the words differ', () => {
        const change = (model: SchemaModel) => {
            model.sequences = [];
            orders(model).checks.push({ name: 'ck_new', expression: '(id > 0)' });
            orders(model).columns.shift();
            customer(model).columns[1].type = 'text';
        };
        const [older, newer] = (['older', 'newer'] as const).map(side => {
            const changed = bookshop();
            change(changed);
            return stillWorks(bookshop(), changed, side);
        });

        expect(newer.map(({ rule, object }) => ({ rule, object }))).toEqual(older.map(({ rule, object }) => ({ rule, object })));
        expect(newer.map(each => each.message)).not.toEqual(older.map(each => each.message));
        expect(stillWorks(bookshop(), bookshop())).toEqual(stillWorks(bookshop(), bookshop(), 'older'));
    });
});

// M7.12 choice 2: a pair of columns that a trigger of MIG-Ace keeps the same, between the phases of a rename
describe('A column that is being renamed, with its old and its new name side by side', () => {
    /** The orders with the mandatory column `status` under both names, as the phase start of a rename leaves them: the copy of every constraint and index too. */
    const between = (synced = true): SchemaModel => {
        const model = bookshop();
        const table = orders(model);
        table.columns.push({ name: 'state', type: 'character varying', typeDetails: '20', nullable: false });
        table.checks.push({ name: 'ck_orders_status', expression: "((status)::text <> ''::text)" }, { name: 'mig_n_1', expression: "((state)::text <> ''::text)" });
        table.uniques.push({ name: 'uq_orders_status', columns: ['customer_id', 'status'] }, { name: 'mig_n_2', columns: ['customer_id', 'state'] });
        const toStatus = { target: 'status_list', targetColumns: ['code'], onUpdate: 'no action', onDelete: 'no action' } as const;
        table.foreignKeys.push({ name: 'fk_orders_status', columns: ['status'], ...toStatus }, { name: 'mig_n_4', columns: ['state'], ...toStatus });
        table.indexes.push({ name: 'ux_status', unique: true, method: 'btree', columns: ['lower((status)::text)'], condition: "((status)::text <> 'x'::text)" },
            { name: 'mig_n_3', unique: true, method: 'btree', columns: ['lower((state)::text)'], condition: "((state)::text <> 'x'::text)" });
        return synced ? { ...model, synced: [{ table: 'orders', from: 'status', to: 'state' }] } : model;
    };
    /** What the release before has: the old name, with its constraints. */
    const older = (): SchemaModel => {
        const model = between(false);
        const table = orders(model);
        table.columns = table.columns.filter(each => each.name !== 'state');
        table.checks = table.checks.filter(each => !each.name.startsWith('mig_n_'));
        table.uniques = table.uniques.filter(each => !each.name.startsWith('mig_n_'));
        table.foreignKeys = table.foreignKeys.filter(each => !each.name.startsWith('mig_n_'));
        table.indexes = table.indexes.filter(each => !each.name.startsWith('mig_n_'));
        return model;
    };
    /** What schema/ has: the new name, with the default and the constraints under their names. */
    const newer = (): SchemaModel => {
        const model = older();
        const table = orders(model);
        table.columns.find(each => each.name === 'status')!.name = 'state';
        table.checks.find(each => each.name === 'ck_orders_status')!.expression = "((state)::text <> ''::text)";
        table.uniques.find(each => each.name === 'uq_orders_status')!.columns = ['customer_id', 'state'];
        table.foreignKeys.find(each => each.name === 'fk_orders_status')!.columns = ['state'];
        Object.assign(table.indexes.find(each => each.name === 'ux_status')!, { columns: ['lower((state)::text)'], condition: "((state)::text <> 'x'::text)" });
        return model;
    };
    const rules = (findings: ReturnType<typeof stillWorks>) => findings.map(each => `${each.rule}: ${each.object}`);

    test('is fine for the older version, which knows the old name: the new column and the copies of its constraints are those of the old one', () => {
        expect(stillWorks(older(), between())).toEqual([]);
    });

    test('is fine for the new version, which knows the new name: the old column is filled by the trigger, and the new one has the default of the old', () => {
        expect(stillWorks(newer(), between(), 'newer')).toEqual([]);
    });

    test('is not fine without the trigger: then the one version cannot fill the mandatory column of the other', () => {
        expect(rules(stillWorks(older(), between(false)))).toEqual([
            'new-mandatory-column: column orders.state', 'new-constraint: constraint orders.mig_n_2', 'new-constraint: constraint orders.mig_n_4', 'new-constraint: constraint orders.mig_n_1',
            'new-constraint: constraint orders.mig_n_3',
        ]);
        expect(rules(stillWorks(newer(), between(false), 'newer'))).toEqual([
            // The old column has a default, so an insert of the new version passes it; the new column has none yet.
            'default-gone: column orders.state',
            'new-constraint: constraint orders.uq_orders_status', 'new-constraint: constraint orders.fk_orders_status', 'new-constraint: constraint orders.ck_orders_status',
            'new-constraint: constraint orders.ux_status',
        ]);
    });

    test('excuses nothing else: another mandatory column and another constraint are findings as before', () => {
        const more = between();
        orders(more).columns.push({ name: 'note', type: 'text', nullable: false });
        orders(more).checks.push({ name: 'ck_state_long', expression: '(length((state)::text) > 2)' });

        expect(rules(stillWorks(older(), more))).toEqual(['new-mandatory-column: column orders.note', 'new-constraint: constraint orders.ck_state_long']);
        expect(rules(stillWorks(newer(), more, 'newer'))).toEqual(['new-mandatory-column: column orders.note', 'new-constraint: constraint orders.ck_state_long']);
    });

    test('counts only for the version that knows one of the two names: an application that knows both, or neither, is compared as always', () => {
        // The older version of a later walk has both columns already: nothing is hidden from it.
        expect(stillWorks(between(false), between())).toEqual([]);
        const neither = older();
        orders(neither).columns = orders(neither).columns.filter(each => each.name !== 'status');
        orders(neither).checks = orders(neither).checks.filter(each => each.name !== 'ck_orders_status');
        orders(neither).uniques = [];
        orders(neither).foreignKeys = orders(neither).foreignKeys.filter(each => each.name !== 'fk_orders_status');
        orders(neither).indexes = orders(neither).indexes.filter(each => each.name !== 'ux_status');
        expect(rules(stillWorks(neither, between())).filter(rule => rule.startsWith('new-mandatory-column'))).toEqual(['new-mandatory-column: column orders.state']);
    });

    test('names a column in a constraint only as a whole word: a column whose name contains the other name is another column', () => {
        // Two columns that the release before has too, with a check each: their names start and end with the new name of the pair.
        const withMore = (model: SchemaModel) => {
            orders(model).columns.push({ name: 'state_note', type: 'text', nullable: true }, { name: 'restate', type: 'text', nullable: true });
            orders(model).checks.push({ name: 'ck_note', expression: "((state_note)::text <> ''::text)" }, { name: 'ck_restate', expression: "((restate)::text <> ''::text)" });
            return model;
        };

        expect(rules(stillWorks(withMore(older()), withMore(between())))).toEqual([]);
    });
});


// M7.39-AC-11: beside inserting and updating, an older version deletes. It does not know a table that is new, and cannot
// delete there first.
describe('A foreign key that stops a delete of the older version', () => {
    const toOrders = (onDelete: string, name = 'fk_shipment_order') => ({ name, columns: ['order_id'], target: 'orders', targetColumns: ['id'], onUpdate: 'no action', onDelete });
    const withShipment = (onDelete: string) => {
        const changed = bookshop();
        changed.tables.push({ ...table('shipment', [{ name: 'order_id', type: 'bigint', nullable: false }]), foreignKeys: [toOrders(onDelete)] });
        return changed;
    };

    test.each(['no action', 'restrict', 'NO ACTION'])('is one of a new table that points to a table of the older release, with "on delete %s"', onDelete => {
        expect(deletesStopped(bookshop(), withShipment(onDelete))).toEqual([{ table: 'shipment', foreignKey: 'fk_shipment_order', target: 'orders', onDelete: onDelete.toLowerCase(), newTable: true }]);
    });

    test.each(['cascade', 'set null', 'set default'])('is none with "on delete %s": the database takes care of the row of the new table', onDelete => {
        expect(deletesStopped(bookshop(), withShipment(onDelete))).toEqual([]);
    });

    test('is a new foreign key of a table that the older release has too: the older version wrote no such reference, and the new one does', () => {
        const changed = bookshop();
        customer(changed).foreignKeys.push({ name: 'fk_customer_first_order', columns: ['id'], target: 'orders', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'no action' });

        expect(deletesStopped(bookshop(), changed)).toEqual([{ table: 'customer', foreignKey: 'fk_customer_first_order', target: 'orders', onDelete: 'no action', newTable: false }]);
    });

    test('is none where the key was there before, under its name or under another, and none where it points to a table that is new too', () => {
        // A key of the older release that says nothing about a delete: the older version knows it, and deletes in the right order.
        const known = () => {
            const model = bookshop();
            customer(model).foreignKeys.push({ name: 'fk_customer_first_order', columns: ['id'], target: 'orders', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'no action' });
            return model;
        };
        const renamed = known();
        customer(renamed).foreignKeys.forEach(key => { key.name = `${key.name}_again`; });
        const both = withShipment('no action');
        both.tables.push({ ...table('parcel', [{ name: 'shipment_id', type: 'bigint', nullable: false }]),
            foreignKeys: [{ name: 'fk_parcel_shipment', columns: ['shipment_id'], target: 'shipment', targetColumns: ['order_id'], onUpdate: 'no action', onDelete: 'no action' }] });

        expect(deletesStopped(known(), known())).toEqual([]);
        expect(deletesStopped(known(), renamed)).toEqual([]);
        expect(deletesStopped(bookshop(), both).map(each => each.foreignKey)).toEqual(['fk_shipment_order']);
    });
});
