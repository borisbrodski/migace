import { describe, expect, test } from 'vitest';
import type { SchemaModel } from '@openbrod/migace-core';
import { changesBetween, type RenameQuestion } from '../../src/make/changes.js';
import { column, CUSTOMER, ID, model, table } from './models.js';

const ORDERS = table('orders', [ID, column('customer_id', 'bigint', undefined, { nullable: false }), column('total', 'integer')], {
    primaryKey: { name: 'orders_pkey', columns: ['id'] },
    foreignKeys: [{ name: 'fk_orders_customer', columns: ['customer_id'], target: 'customer', targetColumns: ['id'], onUpdate: 'a', onDelete: 'a' }],
    indexes: [{ name: 'ix_orders_customer', unique: false, method: 'btree', columns: ['customer_id'] }],
});

/** The changes from B, the database that the snippets reach, to A, the schema of schema/. */
const changes = (a: SchemaModel, b: SchemaModel, isRename: RenameQuestion = async () => true) => changesBetween(a, b, isRename);

/** CUSTOMER with one column changed. */
const customerWith = (name: string, change: Partial<ReturnType<typeof column>>) =>
    ({ ...CUSTOMER, columns: CUSTOMER.columns.map(each => (each.name === name ? { ...each, ...change } : each)) });

// M6.1-AC-03
describe('The changes between two equal models', () => {
    test('are none', async () => {
        expect(await changes(model([CUSTOMER, ORDERS]), model([CUSTOMER, ORDERS]))).toEqual([]);
    });
});

// M6.1-AC-05, M6.1-AC-15
describe('The changes of tables', () => {
    test('a missing table is created, with all that it has', async () => {
        expect(await changes(model([CUSTOMER, ORDERS]), model([CUSTOMER]))).toEqual([{ kind: 'create-table', table: ORDERS }]);
    });

    test('an unexpected table frees the names of its keys and indexes for the tables that come', async () => {
        const keyed = { ...ORDERS, uniques: [{ name: 'uq_orders_total', columns: ['total'] }] };

        expect(await changes(model([CUSTOMER]), model([CUSTOMER, keyed]))).toMatchObject([{ kind: 'drop-table', frees: ['orders_pkey', 'uq_orders_total', 'ix_orders_customer'] }]);
    });

    test('an unexpected table is dropped', async () => {
        expect(await changes(model([CUSTOMER]), model([CUSTOMER, ORDERS]))).toEqual([{ kind: 'drop-table', table: 'orders', references: ['customer'], frees: ['orders_pkey', 'ix_orders_customer'] }]);
    });

    // M6.4-AC-20
    test('unexpected tables in a ring of foreign keys lose the keys of the ring first; a table that points to itself goes as it is', async () => {
        const key = (name: string, target: string) => ({ name, columns: ['id'], target, targetColumns: ['id'], onUpdate: 'a', onDelete: 'a' });
        const shelf = table('shelf', [ID], { foreignKeys: [key('fk_shelf_box', 'box'), key('fk_shelf_customer', 'customer')] });
        const box = table('box', [ID], { foreignKeys: [key('fk_box_shelf', 'shelf'), key('fk_box_box', 'box')] });
        const category = table('category', [ID], { foreignKeys: [key('fk_category_parent', 'category')] });

        expect(await changes(model([CUSTOMER]), model([CUSTOMER, box, category, shelf]))).toEqual([
            { kind: 'drop-foreign-key', table: 'box', constraint: 'fk_box_shelf', references: 'shelf' },
            { kind: 'drop-foreign-key', table: 'shelf', constraint: 'fk_shelf_box', references: 'box' },
            { kind: 'drop-table', table: 'box', references: [], frees: [] },
            { kind: 'drop-table', table: 'category', references: [], frees: [] },
            { kind: 'drop-table', table: 'shelf', references: ['customer'], frees: [] },
        ]);
    });
});

// M6.1-AC-06, M6.1-AC-07, M6.1-AC-08, M6.1-AC-09, M6.1-AC-10, M6.1-AC-11, M6.1-AC-12, M6.1-AC-13, M6.1-AC-15
describe('The changes of columns', () => {
    test('a missing column is added, an unexpected one dropped', async () => {
        const level = column('level', 'character varying', '10');
        const a = model([{ ...CUSTOMER, columns: [...CUSTOMER.columns.filter(each => each.name !== 'mail'), level] }]);

        expect(await changes(a, model([CUSTOMER]), async () => false)).toEqual([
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
    ])('a new type, %s, says whether it is wider', async (_, [fromType, fromDetails], [toType, toDetails], wider) => {
        const from = column('mail', fromType, fromDetails);
        const to = column('mail', toType, toDetails);

        const withMail = (mail: ReturnType<typeof column>) => ({ ...CUSTOMER, columns: [...CUSTOMER.columns.slice(0, 2), mail] });

        expect(await changes(model([withMail(to)]), model([withMail(from)]))).toEqual([
            { kind: 'change-type', table: 'customer', column: 'mail', from, to, wider },
        ]);
    });

    test('a column that becomes mandatory, and one that may become empty', async () => {
        expect(await changes(model([customerWith('mail', { nullable: false })]), model([CUSTOMER]))).toEqual([{ kind: 'set-not-null', table: 'customer', column: customerWith('mail', { nullable: false }).columns[2] }]);
        expect(await changes(model([CUSTOMER]), model([customerWith('mail', { nullable: false })]))).toEqual([{ kind: 'drop-not-null', table: 'customer', column: 'mail' }]);
    });

    test('a default that appears, changes or goes', async () => {
        expect(await changes(model([customerWith('mail', { default: "''::character varying" })]), model([CUSTOMER])))
            .toEqual([{ kind: 'set-default', table: 'customer', column: 'mail', default: "''::character varying" }]);
        expect(await changes(model([CUSTOMER]), model([customerWith('mail', { default: "''::character varying" })])))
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

    test('a missing one is added, keys before foreign keys; an unexpected one is dropped, foreign keys before keys', async () => {
        const full = { ...ORDERS, checks: [CHECK], uniques: [UNIQUE] };

        expect(await changes(model([CUSTOMER, full]), model([CUSTOMER, bare]))).toEqual([
            { kind: 'add-unique', table: 'orders', constraint: UNIQUE },
            { kind: 'add-foreign-key', table: 'orders', foreignKey: FK },
            { kind: 'add-check', table: 'orders', check: CHECK },
            { kind: 'add-index', table: 'orders', index: INDEX },
        ]);
        expect(await changes(model([CUSTOMER, bare]), model([CUSTOMER, full]))).toEqual([
            { kind: 'drop-index', table: 'orders', index: 'ix_orders_customer' },
            { kind: 'drop-check', table: 'orders', constraint: 'ck_total' },
            { kind: 'drop-foreign-key', table: 'orders', constraint: 'fk_orders_customer', references: 'customer' },
            { kind: 'drop-unique', table: 'orders', constraint: 'uq_orders_total' },
        ]);
    });

    test('a changed one is dropped and added again', async () => {
        const wider = { ...INDEX, columns: ['customer_id', 'total'] };

        expect(await changes(model([CUSTOMER, { ...ORDERS, indexes: [wider] }]), model([CUSTOMER, ORDERS]))).toEqual([
            { kind: 'drop-index', table: 'orders', index: 'ix_orders_customer' },
            { kind: 'add-index', table: 'orders', index: wider },
        ]);
    });

    test('one with the same definition and another name is renamed', async () => {
        const a = model([CUSTOMER, { ...ORDERS, foreignKeys: [{ ...FK, name: 'fk_orders_customer_id' }], indexes: [{ ...INDEX, name: 'ix_orders_by_customer' }] }]);

        expect(await changes(a, model([CUSTOMER, ORDERS]))).toEqual([
            { kind: 'rename-constraint', table: 'orders', from: 'fk_orders_customer', to: 'fk_orders_customer_id' },
            { kind: 'rename-index', table: 'orders', from: 'ix_orders_customer', to: 'ix_orders_by_customer' },
        ]);
    });

    test('a new primary key is added, and one that goes is dropped', async () => {
        const withoutKey = { ...CUSTOMER, primaryKey: undefined };

        expect(await changes(model([CUSTOMER]), model([withoutKey]))).toEqual([{ kind: 'add-primary-key', table: 'customer', constraint: CUSTOMER.primaryKey }]);
        expect(await changes(model([withoutKey]), model([CUSTOMER]))).toEqual([{ kind: 'drop-primary-key', table: 'customer', constraint: 'customer_pkey' }]);
    });
});

// M6.1-AC-18, M6.1-AC-19
describe('A rename candidate', () => {
    const mail = CUSTOMER.columns[2];
    const renamed = customerWith('mail', { name: 'email' });

    test('is a missing and an unexpected column of one table with the same type and nullability; the question names both', async () => {
        const asked: string[][] = [];

        expect(await changes(model([renamed]), model([CUSTOMER]), async (from, to) => { asked.push([from, to]); return true; }))
            .toEqual([{ kind: 'rename-column', table: 'customer', from: 'mail', to: 'email', undecided: false, described: expect.anything() }]);
        expect(asked).toEqual([['column customer.mail', 'customer.email']]);
    });

    // M7.21-AC-10
    test('comes with what the column has under its new name: the column itself, and every check, index and unique constraint that names it', async () => {
        const before = { ...CUSTOMER,
            columns: CUSTOMER.columns.map(each => (each.name === 'mail' ? { ...each, nullable: false, default: "'none'::character varying" } : each)),
            uniques: [{ name: 'uq_customer_mail', columns: ['name', 'mail'] }, { name: 'uq_customer_name', columns: ['name'] }],
            checks: [{ name: 'ck_customer_mail', expression: "((mail)::text <> ''::text)" }, { name: 'ck_customer_name', expression: "((name)::text <> 'x'::text)" }],
            indexes: [
                { name: 'ix_customer_mail', unique: false, method: 'btree', columns: ['mail', 'name'] },
                { name: 'ix_customer_lower', unique: true, method: 'btree', columns: ['lower((mail)::text)'] },
                { name: 'ix_customer_some', unique: false, method: 'btree', columns: ['name'], condition: '(mail IS NOT NULL)' },
                { name: 'ix_customer_name', unique: false, method: 'btree', columns: ['name'] },
            ] };
        const after = { ...before, columns: before.columns.map(each => (each.name === 'mail' ? { ...each, name: 'email' } : each)),
            uniques: [{ name: 'uq_customer_mail', columns: ['name', 'email'] }, before.uniques[1]],
            checks: [{ name: 'ck_customer_mail', expression: "((email)::text <> ''::text)" }, before.checks[1]],
            indexes: [{ ...before.indexes[0], columns: ['email', 'name'] }, { ...before.indexes[1], columns: ['lower((email)::text)'] }, { ...before.indexes[2], condition: '(email IS NOT NULL)' }, before.indexes[3]] };

        const [rename, ...others] = await changes(model([after]), model([before]));

        expect(others).toEqual([]);
        expect(rename).toMatchObject({ kind: 'rename-column', described: {
            column: { name: 'email', type: 'character varying', nullable: false, default: "'none'::character varying" },
            uniques: [after.uniques[0]],
            checks: [after.checks[0]],
            indexes: after.indexes.slice(0, 3),
        } });
    });

    test('that nobody decides is written as a rename and marked', async () => {
        expect(await changes(model([renamed]), model([CUSTOMER]), async () => undefined)).toEqual([{ kind: 'rename-column', table: 'customer', from: 'mail', to: 'email', undecided: true, described: expect.anything() }]);
        expect(await changesBetween(model([renamed]), model([CUSTOMER]))).toEqual([{ kind: 'rename-column', table: 'customer', from: 'mail', to: 'email', undecided: true, described: expect.anything() }]);
    });

    test('that is none: the new column is added and the old one dropped', async () => {
        expect(await changes(model([renamed]), model([CUSTOMER]), async () => false)).toEqual([
            { kind: 'add-column', table: 'customer', column: { ...mail, name: 'email' } },
            { kind: 'drop-column', table: 'customer', column: 'mail' },
        ]);
    });

    test('is not asked for columns whose types are of different families', async () => {
        const asked: string[] = [];

        expect((await changes(model([customerWith('mail', { name: 'points', type: 'integer', typeDetails: undefined })]), model([CUSTOMER]), async from => { asked.push(from); return true; })).map(change => change.kind))
            .toEqual(['add-column', 'drop-column']);
        expect(asked).toEqual([]);
    });

    // M7.40-AC-02: found by the tester on 1 January 2027, a field that got another name and a longer type was dropped and added, and its values were gone.
    test.each([
        ['a longer type', { typeDetails: '500' }, ['rename-column', 'change-type']],
        ['the mandatory rule', { nullable: false }, ['rename-column', 'set-not-null']],
        ['another type of texts', { type: 'text', typeDetails: undefined }, ['rename-column', 'change-type']],
        ['a default', { default: "'none'::character varying" }, ['rename-column', 'set-default']],
    ])('is also a column that comes with another name and %s: the rename first, then the other change as one of its own', async (_, change, kinds) => {
        const asked: string[][] = [];

        const found = await changes(model([customerWith('mail', { name: 'email', ...change })]), model([CUSTOMER]), async (from, to) => { asked.push([from, to]); return true; });

        expect(found.map(each => each.kind)).toEqual(kinds);
        expect(found[0]).toMatchObject({ table: 'customer', from: 'mail', to: 'email', undecided: false, described: { column: { name: 'email', type: 'character varying', typeDetails: '255', nullable: true } } });
        expect(found[1]).toMatchObject({ table: 'customer' });
        expect(asked).toEqual([['column customer.mail', 'customer.email']]);
    });

    test.each([
        ['whole numbers', 'integer', 'bigint'],
        ['whole numbers', 'smallint', 'integer'],
        ['numbers with a point', 'numeric', 'double precision'],
        ['numbers with a point', 'real', 'numeric'],
        ['dates and times', 'date', 'timestamp without time zone'],
        ['dates and times', 'timestamp without time zone', 'timestamp with time zone'],
        ['texts', 'character', 'character varying'],
    ])('knows the family of %s: %s and %s', async (_, from, to) => {
        const before = table('book', [ID, column('a', from)]);
        const after = table('book', [ID, column('b', to)]);

        expect((await changes(model([after]), model([before]))).map(each => each.kind)).toEqual(['rename-column', 'change-type']);
        expect((await changes(model([before]), model([after]))).map(each => each.kind)).toEqual(['rename-column', 'change-type']);
    });

    test.each([
        ['a whole number and a number with a point', 'integer', 'numeric'],
        ['a text and a date', 'text', 'date'],
        ['a truth value and a whole number', 'boolean', 'integer'],
        ['two types that MIG-Ace puts into no family, though both are of one kind', 'json', 'jsonb'],
    ])('takes %s for two things', async (_, from, to) => {
        expect((await changes(model([table('book', [ID, column('b', to)])]), model([table('book', [ID, column('a', from)])]))).map(each => each.kind)).toEqual(['add-column', 'drop-column']);
    });

    test('that is equal in everything but the name is taken before one that is only of the same family', async () => {
        const before = table('book', [ID, column('title', 'character varying', '100'), column('subtitle', 'character varying', '200')]);
        const after = table('book', [ID, column('heading', 'character varying', '200'), column('name', 'character varying', '100')]);

        expect((await changes(model([after]), model([before]))).filter(each => each.kind === 'rename-column').map(each => [each.from, each.to]))
            .toEqual([['title', 'name'], ['subtitle', 'heading']]);
    });

    test('that nobody decides and that changes more than the name is written as a rename and marked, with the other change behind it', async () => {
        expect(await changes(model([customerWith('mail', { name: 'email', typeDetails: '500' })]), model([CUSTOMER]), async () => undefined)).toMatchObject([
            { kind: 'rename-column', table: 'customer', from: 'mail', to: 'email', undecided: true },
            { kind: 'change-type', table: 'customer', column: 'email', wider: true },
        ]);
    });

    test('is a missing and an unexpected table with the same columns', async () => {
        const client = { ...CUSTOMER, name: 'client' };

        expect(await changes(model([client]), model([CUSTOMER]))).toEqual([{ kind: 'rename-table', from: 'customer', to: 'client', undecided: false }]);
        expect(await changes(model([client]), model([CUSTOMER]), async () => undefined)).toEqual([{ kind: 'rename-table', from: 'customer', to: 'client', undecided: true }]);
        expect(await changes(model([client]), model([CUSTOMER]), async () => false)).toEqual([
            { kind: 'create-table', table: client },
            // M7.28-AC-06: not a rename, so perhaps a move: the table that goes names the table that gets columns of the same names and types.
            { kind: 'drop-table', table: 'customer', references: [], frees: ['customer_pkey'], moved: [{ to: 'client', columns: ['name', 'mail'], created: true }] },
        ]);
    });
});

// M7.40-AC-02: found by the tester on 1 January 2027. A naming strategy of Hibernate, one line of its settings, gave every table and
// column of two words another name, and each was dropped and created anew, empty.
describe('A table that goes and a table that comes', () => {
    const LINE = table('orderline', [ID, column('booktitle', 'character varying', '200'), column('note', 'character varying', '200'), column('unitprice', 'numeric', '12,2'), column('replacedby_id', 'bigint')],
        { primaryKey: { name: 'orderline_pkey', columns: ['id'] } });
    const SNAKE = table('order_line', [ID, column('note', 'character varying', '200'), column('book_title', 'character varying', '200'), column('unit_price', 'numeric', '12,2'), column('replaced_by_id', 'bigint')],
        { primaryKey: { name: 'order_line_pkey', columns: ['id'] } });
    const renames = async (a: SchemaModel, b: SchemaModel, isRename: RenameQuestion = async () => true) =>
        (await changes(a, b, isRename)).flatMap(each => (each.kind === 'rename-table' || each.kind === 'rename-column' ? [`${each.kind} ${each.from} ${each.to}`] : []));

    test('are a candidate when their names are equal without underscores and capitals, though their columns have other names; each column finds the one of its name', async () => {
        expect(await renames(model([SNAKE]), model([LINE]))).toEqual([
            'rename-table orderline order_line',
            'rename-column booktitle book_title', 'rename-column unitprice unit_price', 'rename-column replacedby_id replaced_by_id',
        ]);
    });

    test('are a candidate with capitals too, as a project with quoted names has them', async () => {
        const quoted = { ...SNAKE, name: 'OrderLine', columns: SNAKE.columns.map(each => ({ ...each, name: each.name.replace(/_(.)/g, (_, letter: string) => letter.toUpperCase()) })) };

        expect(await renames(model([quoted]), model([LINE]))).toEqual([
            'rename-table orderline OrderLine',
            'rename-column booktitle bookTitle', 'rename-column unitprice unitPrice', 'rename-column replacedby_id replacedById',
        ]);
    });

    test('are a candidate when most of their columns are candidates of each other, by name or by type, whatever the tables are called', async () => {
        const position = { ...LINE, name: 'position', columns: [...LINE.columns.filter(each => each.name !== 'note'), column('comment', 'text'), column('weight', 'integer')] };

        expect(await renames(model([position]), model([LINE]))).toEqual(['rename-table orderline position', 'rename-column note comment']);
    });

    test('are a candidate by the columns that got other names too: two that stay and two that are candidates, of five', async () => {
        const before = table('parcel', [ID, column('weight', 'integer'), column('sender', 'character varying', '80'), column('sent', 'date'), column('open', 'boolean')]);
        const after = table('shipment', [ID, column('weight', 'integer'), column('carrier', 'text'), column('sent_on', 'timestamp without time zone'), column('uuid', 'uuid')]);

        expect(await renames(model([after]), model([before]))).toEqual(['rename-table parcel shipment', 'rename-column sender carrier', 'rename-column sent sent_on']);
    });

    test('are two things when few of their columns fit', async () => {
        const other = table('shipment', [ID, column('sent_on', 'date'), column('received_on', 'date'), column('open', 'boolean'), column('packed', 'boolean')]);
        const asked: string[] = [];

        expect((await changes(model([other]), model([LINE]), async from => { asked.push(from); return true; })).map(each => each.kind)).toEqual(['create-table', 'drop-table']);
        expect(asked).toEqual([]);
    });

    test('that nobody decides are written as a rename and marked, and so are their columns', async () => {
        expect((await changes(model([SNAKE]), model([LINE]), async () => undefined)).filter(each => each.kind === 'rename-table' || each.kind === 'rename-column').map(each => each.undecided))
            .toEqual([true, true, true, true]);
    });
});

describe('A column that goes and a column that comes', () => {
    test('are paired by their names without underscores and capitals before they are paired by their kind', async () => {
        const before = table('book', [ID, column('subtitle', 'character varying', '100'), column('maintitle', 'character varying', '100')]);
        const after = table('book', [ID, column('main_title', 'character varying', '100'), column('sub_title', 'character varying', '100')]);
        const capitals = table('book', [ID, column('mainTitle', 'character varying', '100'), column('subTitle', 'character varying', '100')]);

        expect((await changes(model([capitals]), model([before]))).flatMap(each => (each.kind === 'rename-column' ? [[each.from, each.to]] : [])))
            .toEqual([['subtitle', 'subTitle'], ['maintitle', 'mainTitle']]);

        expect((await changes(model([after]), model([before]))).flatMap(each => (each.kind === 'rename-column' ? [[each.from, each.to]] : [])))
            .toEqual([['subtitle', 'sub_title'], ['maintitle', 'main_title']]);
    });

    test('of one name without underscores and capitals are no candidate when their types are of different families', async () => {
        const before = table('book', [ID, column('pagecount', 'character varying', '10')]);
        const after = table('book', [ID, column('page_count', 'integer')]);

        expect((await changes(model([after]), model([before]))).map(each => each.kind)).toEqual(['add-column', 'drop-column']);
    });
});

// Found by the tester on 1 January 2027: a materialized view over another one was dropped in the order of the names, which
// PostgreSQL refuses, or was in no part at all when the lower one changed.
describe('A materialized view that is built on another one', () => {
    const view = (name: string, definition: string) => ({ name, columns: [], definition, indexes: [] });
    const lower = (name: string, what = 'title') => view(name, ` SELECT ${what}\n   FROM book;`);
    const upper = (on: string) => view('b_best', ` SELECT count(*) AS n\n   FROM ${on};`);
    const views = (...materializedViews: ReturnType<typeof view>[]) => ({ ...model([]), materializedViews });
    const steps = async (a: SchemaModel, b: SchemaModel) => (await changes(a, b)).map(each => `${each.kind.replace('-materialized-view', '')} ${'name' in each ? each.name : 'view' in each ? each.view.name : ''}`);

    test.each(['a_long', 'z_long'])('goes before the one that it is built on and comes behind it, whatever their names are: the lower one is %s', async name => {
        expect(await steps(views(), views(lower(name), upper(name)))).toEqual(['drop b_best', `drop ${name}`]);
        expect(await steps(views(lower(name), upper(name)), views())).toEqual([`create ${name}`, 'create b_best']);
    });

    test('comes behind the lower one also where the model has it first, as a reader does that gives the views by their names', async () => {
        expect(await steps(views(upper('z_long'), lower('z_long')), views())).toEqual(['create z_long', 'create b_best']);
        expect(await steps(views(), views(lower('a_long'), upper('a_long')))).toEqual(['drop b_best', 'drop a_long']);
    });

    test('goes and comes with the lower one when that changes, though its own definition stays', async () => {
        expect(await steps(views(lower('a_long', 'upper(title)'), upper('a_long')), views(lower('a_long'), upper('a_long')))).toEqual(['drop b_best', 'drop a_long', 'create a_long', 'create b_best']);
    });

    test('stays when only the upper one changes, and a view that merely has the name of another inside a longer word is built on nothing', async () => {
        const changed = view('b_best', ' SELECT count(*) AS m\n   FROM a_long;');

        expect(await steps(views(lower('a_long'), changed), views(lower('a_long'), upper('a_long')))).toEqual(['drop b_best', 'create b_best']);
        expect(await steps(views(lower('a_long', 'upper(title)'), upper('a_long_list')), views(lower('a_long'), upper('a_long_list')))).toEqual(['drop a_long', 'create a_long']);
    });
});

// Found by the tester on 1 January 2027: a table or a column with a bigserial could not be removed. mig make wrote a drop of the
// sequence behind the drop of the table, and PostgreSQL had dropped the sequence with its column.
describe('A sequence that a column owns', () => {
    const sequence = (name: string, ownedBy?: string) => ({ name, type: 'bigint', start: '1', increment: '1', min: '1', max: '9223372036854775807', cache: '1', cycle: false, ...(ownedBy ? { ownedBy } : {}) });
    const DEVICE = table('device', [ID, column('nr', 'bigint', undefined, { default: "nextval('device_nr_seq'::regclass)" })], { primaryKey: { name: 'device_pkey', columns: ['id'] } });
    const withSequences = (tables: Parameters<typeof model>[0], ...sequences: ReturnType<typeof sequence>[]) => ({ ...model(tables), sequences });

    test('goes with its table: no part drops it', async () => {
        expect((await changes(withSequences([CUSTOMER]), withSequences([CUSTOMER, DEVICE], sequence('device_nr_seq', 'device.nr')))).map(each => each.kind)).toEqual(['drop-table']);
    });

    test('goes with its column where the table stays', async () => {
        const without = { ...DEVICE, columns: [ID] };

        expect((await changes(withSequences([without]), withSequences([DEVICE], sequence('device_nr_seq', 'device.nr')))).map(each => each.kind)).toEqual(['drop-column']);
    });

    test('is dropped by a part where its column stays, and so is a sequence that nobody owns', async () => {
        const plain = { ...DEVICE, columns: [ID, column('nr', 'bigint')] };

        expect((await changes(withSequences([plain]), withSequences([DEVICE], sequence('device_nr_seq', 'device.nr')))).map(each => each.kind)).toEqual(['drop-default', 'drop-sequence']);
        expect((await changes(withSequences([CUSTOMER]), withSequences([CUSTOMER], sequence('free_seq')))).map(each => each.kind)).toEqual(['drop-sequence']);
    });

    // Found by the tester on 1 January 2027: another table takes its numbers from the sequence, and schema/ keeps it.
    test('is let go before its table or its column goes, where schema/ keeps the sequence', async () => {
        const without = { ...DEVICE, columns: [ID] };

        expect(await changes(withSequences([CUSTOMER], sequence('device_nr_seq')), withSequences([CUSTOMER, DEVICE], sequence('device_nr_seq', 'device.nr'))))
            .toEqual([{ kind: 'sequence-of-its-own', name: 'device_nr_seq', table: 'device', column: 'nr' }, expect.objectContaining({ kind: 'drop-table' })]);
        expect((await changes(withSequences([without], sequence('device_nr_seq')), withSequences([DEVICE], sequence('device_nr_seq', 'device.nr')))).map(each => each.kind)).toEqual(['sequence-of-its-own', 'drop-column']);
    });

    test('is the same sequence as one that no column owns: who owns it is no change', async () => {
        expect(await changes(withSequences([DEVICE], sequence('device_nr_seq', 'device.nr')), withSequences([DEVICE], sequence('device_nr_seq')))).toEqual([]);
    });
});

// M7.41-AC-08: a comment that schema/ has on a constraint, an index, a sequence or a type reaches the database of an upgrade.
describe('The comment of a constraint, an index, a sequence and a type', () => {
    const book = (comments: { key?: string, check?: string, index?: string }) => table('book', [ID, column('pages', 'integer')], {
        primaryKey: { name: 'book_pkey', columns: ['id'], ...(comments.key ? { comment: comments.key } : {}) },
        checks: [{ name: 'ck_pages', expression: '(pages > 0)', ...(comments.check ? { comment: comments.check } : {}) }],
        indexes: [{ name: 'ix_pages', unique: false, method: 'btree', columns: ['pages'], ...(comments.index ? { comment: comments.index } : {}) }],
    });

    test('that differs is one change for the comment, and the object stays: it is not dropped and added', async () => {
        expect(await changes(model([book({ key: 'the key', check: 'at least a page', index: 'by size' })]), model([book({ check: 'a page' })]))).toEqual([
            { kind: 'comment-on', what: 'constraint', table: 'book', name: 'book_pkey', comment: 'the key' },
            { kind: 'comment-on', what: 'constraint', table: 'book', name: 'ck_pages', comment: 'at least a page' },
            { kind: 'comment-on', what: 'index', name: 'ix_pages', comment: 'by size' },
        ]);
    });

    test('that goes is a change without a comment, and one that stays is none', async () => {
        expect(await changes(model([book({ key: 'the key' })]), model([book({ key: 'the key', index: 'by size' })]))).toEqual([{ kind: 'comment-on', what: 'index', name: 'ix_pages' }]);
    });

    test('of an object that is new comes behind the change that makes it', async () => {
        const found = await changes(model([book({ index: 'by size' })]), model([{ ...book({}), indexes: [] }]));

        expect(found.map(each => each.kind)).toEqual(['add-index', 'comment-on']);
    });

    test('of a sequence, an enum type and a domain', async () => {
        const types = (comment?: string) => ({ ...model([]), sequences: [{ name: 'book_seq', type: 'bigint', start: '1', increment: '1', min: '1', max: '9', cache: '1', cycle: false, ...(comment ? { comment } : {}) }],
            enums: [{ name: 'cover', labels: ['HARD'], ...(comment ? { comment } : {}) }], domains: [{ name: 'isbn', type: 'text', nullable: true, checks: [], ...(comment ? { comment } : {}) }] });

        expect(await changes(types('said'), types())).toEqual([
            { kind: 'comment-on', what: 'sequence', name: 'book_seq', comment: 'said' }, { kind: 'comment-on', what: 'type', name: 'cover', comment: 'said' }, { kind: 'comment-on', what: 'domain', name: 'isbn', comment: 'said' },
        ]);
    });
});

// M7.41-AC-03: the model has the whole definition of a constraint and of an index, and PostgreSQL prints the names of today there.
describe('A rename, with the definitions that PostgreSQL prints', () => {
    const line = (name: string, book: string) => table('line', [ID, column(name, 'bigint'), column('note', 'text')], {
        primaryKey: { name: 'line_pkey', columns: ['id'], definition: 'PRIMARY KEY (id)' },
        uniques: [{ name: 'uq_line', columns: [name, 'note'], definition: `UNIQUE (${name}, note) DEFERRABLE` }],
        foreignKeys: [{ name: 'fk_line_book', columns: [name], target: book, targetColumns: ['id'], onUpdate: 'a', onDelete: 'a', definition: `FOREIGN KEY (${name}) REFERENCES ${book}(id) MATCH FULL` }],
        checks: [{ name: 'ck_line', expression: `(${name} > 0)`, columns: [name], definition: 'CHECK (…)' }],
        indexes: [{ name: 'ix_line', unique: false, method: 'btree', columns: ['note'], definition: `USING btree (…) INCLUDE (${name})` }],
    });
    const book = (name: string, key = 'id') => table(name, [{ ...ID, name: key }], { primaryKey: { name: 'book_pkey', columns: [key], definition: `PRIMARY KEY (${key})` } });

    test('of a column changes nothing else: its key, its foreign key and the index that includes it are what they were, under the new name', async () => {
        expect(await changes(model([book('book'), line('book_no', 'book')]), model([book('book'), line('book_id', 'book')])))
            .toEqual([{ kind: 'rename-column', table: 'line', from: 'book_id', to: 'book_no', undecided: false, described: expect.anything() }]);
    });

    test('of a table changes nothing else: the foreign keys that point to it name it as PostgreSQL then does', async () => {
        expect((await changes(model([book('volume'), line('book_id', 'volume')]), model([book('book'), line('book_id', 'book')]))).map(each => each.kind)).toEqual(['rename-table']);
    });

    test('of a column that a foreign key of another table points to changes nothing else', async () => {
        const pointing = (key: string) => ({ ...line('book_id', 'book'), foreignKeys: [{ name: 'fk_line_book', columns: ['book_id'], target: 'book', targetColumns: [key], onUpdate: 'a', onDelete: 'a',
            definition: `FOREIGN KEY (book_id) REFERENCES book(${key}) MATCH FULL` }] });

        expect((await changes(model([book('book', 'number'), pointing('number')]), model([book('book'), pointing('id')]))).map(each => each.kind)).toEqual(['rename-column']);
    });

    test('a name that needs quotes is written as PostgreSQL prints it', async () => {
        expect((await changes(model([book('book'), line('Book No', 'book')].map(each => (each.name === 'line' ? { ...each,
            uniques: [{ ...each.uniques[0], definition: 'UNIQUE ("Book No", note) DEFERRABLE' }],
            foreignKeys: [{ ...each.foreignKeys[0], definition: 'FOREIGN KEY ("Book No") REFERENCES book(id) MATCH FULL' }],
            checks: [{ ...each.checks[0], expression: '("Book No" > 0)' }],
            indexes: [{ ...each.indexes[0], definition: 'USING btree (…) INCLUDE ("Book No")' }] } : each))), model([book('book'), line('book_id', 'book')]))).map(each => each.kind)).toEqual(['rename-column']);
    });
});

// M7.41-AC-01: found by the tester on 1 January 2027. mig make wrote a new partition as an ordinary table, and that was proven.
describe('A table that is a partition', () => {
    const SALE = { ...table('sale', [ID, column('sold', 'date')]), partitioned: true as const };
    const YEAR = { ...table('sale_2027', [ID, column('sold', 'date')]), partition: true as const };

    test('that schema/ has and the database has not is no table to create: the change says that a person writes it', async () => {
        expect(await changes(model([SALE, YEAR]), model([SALE]))).toEqual([{ kind: 'partition-by-hand', table: 'sale_2027', what: 'comes' }]);
    });

    test('that the database has and schema/ has not is no table to drop', async () => {
        expect(await changes(model([SALE]), model([SALE, YEAR]))).toEqual([{ kind: 'partition-by-hand', table: 'sale_2027', what: 'goes' }]);
    });

    test('on one side and an ordinary table on the other, or a table that is partitioned on one side alone, is left to a person too, and nothing else of the table is written', async () => {
        const plain = table('sale_2027', [ID, column('sold', 'date'), column('note', 'text')]);

        expect(await changes(model([SALE, YEAR]), model([SALE, plain]))).toEqual([{ kind: 'partition-by-hand', table: 'sale_2027', what: 'changes' }]);
        expect(await changes(model([SALE]), model([table('sale', [ID, column('sold', 'date')])]))).toEqual([{ kind: 'partition-by-hand', table: 'sale', what: 'changes' }]);
    });

    test('that is one on both sides changes like every table', async () => {
        const wider = { ...YEAR, columns: [...YEAR.columns, column('note', 'text')] };

        expect((await changes(model([SALE, wider]), model([SALE, YEAR]))).map(each => each.kind)).toEqual(['add-column']);
    });

    test('is no candidate of a rename', async () => {
        const asked: string[] = [];

        await changes(model([SALE, YEAR]), model([SALE, { ...YEAR, name: 'sale_27' }]), async from => { asked.push(from); return true; });

        expect(asked).toEqual([]);
    });
});

describe('After a rename', () => {
    test('of a table, its constraints and indexes keep their names, and the foreign keys to it follow: only a new name of theirs is a change', async () => {
        const client = { ...CUSTOMER, name: 'client', primaryKey: { name: 'client_pkey', columns: ['id'] } };
        const orders = { ...ORDERS, foreignKeys: [{ ...ORDERS.foreignKeys[0], target: 'client' }] };

        expect(await changes(model([client, orders]), model([CUSTOMER, ORDERS]))).toEqual([
            { kind: 'rename-table', from: 'customer', to: 'client', undecided: false },
            { kind: 'rename-constraint', table: 'client', from: 'customer_pkey', to: 'client_pkey' },
        ]);
    });

    test('of a column, its keys, foreign keys, checks and indexes name it as before: nothing else changes', async () => {
        const before = table('orders', [ID, column('customer_id', 'bigint'), column('Total', 'integer')], {
            primaryKey: { name: 'orders_pkey', columns: ['id', 'customer_id'] }, uniques: [{ name: 'uq', columns: ['customer_id'] }],
            foreignKeys: [{ name: 'fk', columns: ['customer_id'], target: 'customer', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'no action' }],
            checks: [{ name: 'ck', expression: '((customer_id > 0) AND (customer_id_old IS NULL) AND ("Total" > 0))' }],
            indexes: [{ name: 'ix', unique: false, method: 'btree', columns: ['customer_id', 'lower((customer_id)::text)'], condition: '(customer_id > 5)' }],
        });
        const after = table('orders', [ID, column('buyer_id', 'bigint'), column('Sum Total', 'integer')], {
            primaryKey: { name: 'orders_pkey', columns: ['id', 'buyer_id'] }, uniques: [{ name: 'uq', columns: ['buyer_id'] }],
            foreignKeys: [{ ...before.foreignKeys[0], columns: ['buyer_id'] }],
            checks: [{ name: 'ck', expression: '((buyer_id > 0) AND (customer_id_old IS NULL) AND ("Sum Total" > 0))' }],
            indexes: [{ name: 'ix', unique: false, method: 'btree', columns: ['buyer_id', 'lower((buyer_id)::text)'], condition: '(buyer_id > 5)' }],
        });
        const referencing = (target: string) => table('note', [ID], { foreignKeys: [{ name: 'fk_note', columns: ['id'], target: 'orders', targetColumns: [target], onUpdate: 'no action', onDelete: 'no action' }] });

        expect(await changes(model([referencing('buyer_id'), after]), model([referencing('customer_id'), before]))).toEqual([
            { kind: 'rename-column', table: 'orders', from: 'customer_id', to: 'buyer_id', undecided: false, described: expect.anything() },
            { kind: 'rename-column', table: 'orders', from: 'Total', to: 'Sum Total', undecided: false, described: expect.anything() },
        ]);
    });

    test('of a column, what the new column has besides its name is a change of its own', async () => {
        expect(await changes(model([customerWith('mail', { name: 'email', default: "'none'::character varying", comment: 'Where the invoice goes' })]), model([CUSTOMER]))).toEqual([
            { kind: 'rename-column', table: 'customer', from: 'mail', to: 'email', undecided: false, described: expect.anything() },
            { kind: 'set-default', table: 'customer', column: 'email', default: "'none'::character varying" },
            { kind: 'set-comment', table: 'customer', column: 'email', comment: 'Where the invoice goes' },
        ]);
    });
});

describe('The order of the changes', () => {
    const ENUM = { name: 'customer_kind', labels: ['private'] };
    const SEQUENCE = { name: 'no_seq', type: 'bigint', start: '1', increment: '1', min: '1', max: '9', cache: '1', cycle: false };
    const VIEW = { name: 'mv_customers', columns: [], definition: ' SELECT 1;', indexes: [] };

    test('new types and sequences, the materialized views that go, the tables, the materialized views that come, the types and sequences that go', async () => {
        const a = model([CUSTOMER], { enums: [ENUM], materializedViews: [{ ...VIEW, definition: ' SELECT 2;' }] });
        const b = model([CUSTOMER, ORDERS], { sequences: [SEQUENCE], materializedViews: [VIEW, { ...VIEW, name: 'mv_old' }] });

        expect((await changes(a, b)).map(change => change.kind)).toEqual([
            'create-enum', 'drop-materialized-view', 'drop-materialized-view', 'drop-table', 'create-materialized-view', 'drop-sequence',
        ]);
    });

    test('in a table: its constraints and indexes that go, its columns, the columns that go, the constraints and indexes that come', async () => {
        const a = table('orders', [ID, column('buyer_id', 'bigint')], { indexes: [{ name: 'ix_orders_buyer', unique: false, method: 'btree', columns: ['buyer_id'] }] });

        expect((await changes(model([CUSTOMER, a]), model([CUSTOMER, ORDERS]), async () => false)).map(change => `${change.kind}${change.kind === 'add-column' ? ` ${change.column.name}` : change.kind === 'drop-column' ? ` ${change.column}` : ''}`)).toEqual([
            'drop-index', 'drop-foreign-key', 'drop-primary-key', 'add-column buyer_id', 'drop-column customer_id', 'drop-column total', 'add-index',
        ]);
    });
});

describe('The changes of a column that the database fills', () => {
    test('an identity that appears, changes or goes', async () => {
        expect(await changes(model([customerWith('id', { identity: 'always' })]), model([CUSTOMER]))).toEqual([{ kind: 'change-identity', table: 'customer', column: 'id', to: 'always' }]);
        expect(await changes(model([customerWith('id', { identity: 'always' })]), model([customerWith('id', { identity: 'by default' })])))
            .toEqual([{ kind: 'change-identity', table: 'customer', column: 'id', from: 'by default', to: 'always' }]);
        expect(await changes(model([CUSTOMER]), model([customerWith('id', { identity: 'always' })]))).toEqual([{ kind: 'change-identity', table: 'customer', column: 'id', from: 'always' }]);
    });

    // M7.41-AC-06
    test('an identity whose options differ is changed, and one that appears brings its options', async () => {
        const options = (increment: string) => ({ start: '1', increment, min: '1', max: '9223372036854775807', cache: '1', cycle: false });
        const numbered = (increment: string) => customerWith('id', { identity: 'always', identityOptions: options(increment) });

        expect(await changes(model([numbered('10')]), model([numbered('1')]))).toEqual([{ kind: 'identity-options', table: 'customer', column: 'id', from: options('1'), to: options('10') }]);
        expect(await changes(model([numbered('10')]), model([numbered('10')]))).toEqual([]);
        expect(await changes(model([numbered('10')]), model([CUSTOMER]))).toEqual([{ kind: 'change-identity', table: 'customer', column: 'id', to: 'always', options: options('10') }]);
    });

    test('an expression by which a column is computed, new, changed or gone', async () => {
        const computed = customerWith('mail', { generated: 'lower(name)' });

        expect(await changes(model([computed]), model([CUSTOMER]))).toEqual([{ kind: 'change-generated', table: 'customer', column: computed.columns[2] }]);
        expect(await changes(model([CUSTOMER]), model([computed]))).toEqual([{ kind: 'change-generated', table: 'customer', column: CUSTOMER.columns[2], from: 'lower(name)' }]);
    });

    // Found by the tester on 2 January 2027: from stored to virtual and back mig make wrote nothing.
    test('a computed column that is stored in one schema and computed when it is read in the other, with the same expression', async () => {
        const stored = customerWith('mail', { generated: 'lower(name)' });
        const virtual = customerWith('mail', { generated: 'lower(name)', virtual: true });

        expect(await changes(model([virtual]), model([stored]))).toEqual([{ kind: 'change-generated', table: 'customer', column: virtual.columns[2], from: 'lower(name)' }]);
        expect(await changes(model([stored]), model([virtual]))).toEqual([{ kind: 'change-generated', table: 'customer', column: stored.columns[2], from: 'lower(name)' }]);
        expect(await changes(model([virtual]), model([virtual]))).toEqual([]);
    });
});

// M6.1-AC-16
describe('Sequences, enums, domains and materialized views', () => {
    const SEQUENCE = { name: 'seq_orders', type: 'bigint', start: '1', increment: '1', min: '1', max: '9223372036854775807', cache: '1', cycle: false };
    const ENUM = { name: 'order_state', labels: ['new', 'paid'] };

    test('are created, changed or dropped', async () => {
        expect(await changes(model([], { sequences: [SEQUENCE], enums: [ENUM] }), model([]))).toEqual([
            { kind: 'create-sequence', sequence: SEQUENCE },
            { kind: 'create-enum', enum: ENUM },
        ]);
        expect(await changes(model([], { sequences: [{ ...SEQUENCE, increment: '50' }] }), model([], { sequences: [SEQUENCE] })))
            .toEqual([{ kind: 'change-sequence', from: SEQUENCE, to: { ...SEQUENCE, increment: '50' } }]);
        expect(await changes(model([]), model([], { sequences: [SEQUENCE], enums: [ENUM] }))).toEqual([
            { kind: 'drop-sequence', name: 'seq_orders' },
            { kind: 'drop-enum', name: 'order_state' },
        ]);
    });

    test('a new label at the end of an enum, and any other change of the labels', async () => {
        expect(await changes(model([], { enums: [{ ...ENUM, labels: ['new', 'paid', 'sent'] }] }), model([], { enums: [ENUM] })))
            .toEqual([{ kind: 'change-enum', from: ENUM, to: { ...ENUM, labels: ['new', 'paid', 'sent'] } }]);
    });
});

// M6.1-AC-04
describe('Views, functions, procedures, triggers and extensions', () => {
    test('are left to schema/, an extension to an administrator', async () => {
        const a = model([{ ...CUSTOMER, triggers: [{ name: 'tr_audit', timing: 'after', events: ['insert'], level: 'row', function: 'audit()' }] }], {
            views: [{ name: 'v_customers', definition: 'select 1' }],
            routines: [{ kind: 'function', name: 'audit', arguments: '', returns: 'trigger', language: 'plpgsql', body: 'begin end' }],
            extensions: [{ name: 'pg_trgm' }],
        });

        expect(await changes(a, model([CUSTOMER]))).toEqual([
            { kind: 'left-to-schema', what: 'trigger customer.tr_audit' },
            { kind: 'left-to-schema', what: 'view v_customers' },
            { kind: 'left-to-schema', what: 'function audit()' },
            { kind: 'extension', name: 'pg_trgm' },
        ]);
    });
});

describe('Changes that only some schemas have', () => {
    test('a comment on a table or a column that appears, changes or goes', async () => {
        const commented = table('customer', [{ ...CUSTOMER.columns[2], comment: 'Where the invoice goes' }, ...CUSTOMER.columns.slice(0, 2)], { primaryKey: CUSTOMER.primaryKey, comment: 'People who buy' });
        const plain = table('customer', [CUSTOMER.columns[2], ...CUSTOMER.columns.slice(0, 2)], { primaryKey: CUSTOMER.primaryKey });

        expect(await changes(model([commented]), model([plain]))).toEqual([
            { kind: 'set-comment', table: 'customer', comment: 'People who buy' },
            { kind: 'set-comment', table: 'customer', column: 'mail', comment: 'Where the invoice goes' },
        ]);
        expect(await changes(model([plain]), model([commented]))).toEqual([{ kind: 'set-comment', table: 'customer' }, { kind: 'set-comment', table: 'customer', column: 'mail' }]);
    });

    test('a foreign key or a check with the same definition and another name is renamed', async () => {
        const fk = { name: 'fk_a', columns: ['id'], target: 'book', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'no action' };
        const check = { name: 'ck_a', expression: '(id > 0)' };
        const before = table('customer', [ID], { foreignKeys: [fk], checks: [check] });
        const after = table('customer', [ID], { foreignKeys: [{ ...fk, name: 'fk_b' }], checks: [{ ...check, name: 'ck_b' }] });

        expect(await changes(model([after]), model([before]))).toEqual([
            { kind: 'rename-constraint', table: 'customer', from: 'fk_a', to: 'fk_b' },
            { kind: 'rename-constraint', table: 'customer', from: 'ck_a', to: 'ck_b' },
        ]);
    });

    test('a domain and a materialized view that appear, change or go', async () => {
        const domain = { name: 'positive', type: 'integer', nullable: true, checks: [] };
        const view = { name: 'mv_sales', columns: [], definition: ' SELECT 1;', indexes: [] };

        expect(await changes(model([], { domains: [domain], materializedViews: [view] }), model([]))).toEqual([
            { kind: 'create-domain', domain }, { kind: 'create-materialized-view', view },
        ]);
        expect(await changes(model([], { domains: [{ ...domain, type: 'bigint' }], materializedViews: [{ ...view, definition: ' SELECT 2;' }] }),
            model([], { domains: [domain], materializedViews: [view] }))).toEqual([
            { kind: 'change-domain', from: domain, to: { ...domain, type: 'bigint' }, used: false },
            { kind: 'drop-materialized-view', name: 'mv_sales' },
            { kind: 'create-materialized-view', view: { ...view, definition: ' SELECT 2;' } },
        ]);
        const using = (type: string) => model([table('customer', [column('points', type)])], { domains: [domain] });
        expect(await changes({ ...using('positive[]'), domains: [{ ...domain, nullable: false }] }, using('positive[]')))
            .toEqual([{ kind: 'change-domain', from: domain, to: { ...domain, nullable: false }, used: true }]);
        expect(await changes(model([]), model([], { domains: [domain], materializedViews: [view] }))).toEqual([
            { kind: 'drop-materialized-view', name: 'mv_sales' }, { kind: 'drop-domain', name: 'positive' },
        ]);
    });
});

// M7.39-AC-14: five ordinary changes of a Hibernate project made a new sequence that started at 1 for a table with rows.
describe('A sequence that goes while one comes with the same properties', () => {
    const SEQUENCE = { name: 'customer_seq', type: 'bigint', start: '1', increment: '1', min: '1', max: '9223372036854775807', cache: '1', cycle: false };
    const named = (name: string, more: Partial<typeof SEQUENCE> = {}) => ({ ...SEQUENCE, name, ...more });

    test('is renamed where the author says so, which keeps its position, and is a drop and a create where the author says no', async () => {
        const [a, b] = [model([], { sequences: [named('client_seq')] }), model([], { sequences: [named('customer_seq')] })];

        expect(await changes(a, b)).toEqual([{ kind: 'rename-sequence', from: 'customer_seq', to: 'client_seq', undecided: false }]);
        expect(await changes(a, b, async () => undefined)).toEqual([{ kind: 'rename-sequence', from: 'customer_seq', to: 'client_seq', undecided: true }]);
        expect(await changes(a, b, async () => false)).toEqual([{ kind: 'create-sequence', sequence: named('client_seq') }, { kind: 'drop-sequence', name: 'customer_seq' }]);
    });

    test('is asked about with both names, as a column is', async () => {
        const asked: string[][] = [];

        await changes(model([], { sequences: [named('client_seq')] }), model([], { sequences: [named('customer_seq')] }), async (from, to) => { asked.push([from, to]); return true; });

        expect(asked).toEqual([['sequence customer_seq', 'client_seq']]);
    });

    test('is no rename where the two differ in more than the name: another increment is another sequence', async () => {
        expect((await changes(model([], { sequences: [named('client_seq', { increment: '50' })] }), model([], { sequences: [named('customer_seq')] }))).map(change => change.kind))
            .toEqual(['create-sequence', 'drop-sequence']);
    });

    test('follows a table that is renamed in the same run: of two sequences that go, the one with the name of the table becomes the one with its new name', async () => {
        const client = { ...CUSTOMER, name: 'client' };
        const a = model([client], { sequences: [named('client_seq'), named('invoice_seq')] });
        const b = model([CUSTOMER], { sequences: [named('bill_seq'), named('customer_seq')] });

        expect((await changes(a, b)).filter(change => change.kind === 'rename-sequence')).toEqual([
            { kind: 'rename-sequence', from: 'customer_seq', to: 'client_seq', undecided: false },
            { kind: 'rename-sequence', from: 'bill_seq', to: 'invoice_seq', undecided: false },
        ]);
    });

    test('a default that takes its numbers from the sequence follows the new name: no second part changes the default', async () => {
        const withDefault = (sequence: string) => table('customer', [column('id', 'bigint', undefined, { nullable: false, default: `nextval('${sequence}'::regclass)` })]);

        expect(await changes(model([withDefault('client_seq')], { sequences: [named('client_seq')] }), model([withDefault('customer_seq')], { sequences: [named('customer_seq')] })))
            .toEqual([{ kind: 'rename-sequence', from: 'customer_seq', to: 'client_seq', undecided: false }]);
    });
});

// M7.39-AC-15: mig make wrote "create sequence … start with 1", the proof said "Proven", and the first row that the new
// application saved failed with a duplicate key.
describe('A new sequence that is to feed the key of a table', () => {
    const SEQUENCE = { name: 'orders_seq', type: 'bigint', start: '1', increment: '50', min: '1', max: '9223372036854775807', cache: '1', cycle: false };
    const created = async (a: SchemaModel, b: SchemaModel) => (await changes(a, b)).filter(change => change.kind === 'create-sequence');

    test('is known by its name, the name that Hibernate gives, <table>_seq: it feeds the key of that table, which has rows already', async () => {
        expect(await created(model([ORDERS], { sequences: [SEQUENCE] }), model([ORDERS]))).toEqual([{ kind: 'create-sequence', sequence: SEQUENCE, feeds: { table: 'orders', column: 'id' } }]);
    });

    test('is known by the column that has it as its default, whatever its name is', async () => {
        const numbered = (text?: string) => ({ ...ORDERS, columns: [column('id', 'bigint', undefined, { nullable: false, ...(text ? { default: text } : {}) }), ...ORDERS.columns.slice(1)] });
        const sequence = { ...SEQUENCE, name: 'numbers' };

        expect(await created(model([numbered("nextval('numbers'::regclass)")], { sequences: [sequence] }), model([numbered()])))
            .toEqual([{ kind: 'create-sequence', sequence, feeds: { table: 'orders', column: 'id' } }]);
    });

    // Found by the tester on 1 January 2027: a table with a key that is a text or a uuid, and a sequence of its name beside it.
    test('is not known by its name where the key of the table is no number: such a key takes no numbers from a sequence', async () => {
        const keyed = (type: string) => ({ ...ORDERS, columns: [column('id', type, undefined, { nullable: false }), ...ORDERS.columns.slice(1)] });

        for (const type of ['uuid', 'character varying', 'text']) {
            expect(await created(model([keyed(type)], { sequences: [SEQUENCE] }), model([keyed(type)])), type).toEqual([{ kind: 'create-sequence', sequence: SEQUENCE, feeds: 'unknown' }]);
        }
        for (const type of ['smallint', 'integer', 'bigint', 'numeric']) {
            expect(await created(model([keyed(type)], { sequences: [SEQUENCE] }), model([keyed(type)])), type).toEqual([{ kind: 'create-sequence', sequence: SEQUENCE, feeds: { table: 'orders', column: 'id' } }]);
        }
    });

    test('feeds nothing that is there where its table is new too: no row has a key yet', async () => {
        expect(await created(model([ORDERS], { sequences: [SEQUENCE] }), model([]))).toEqual([{ kind: 'create-sequence', sequence: SEQUENCE }]);
    });

    test('is asked about where no table says that it takes its numbers there, and the database has tables', async () => {
        const sequence = { ...SEQUENCE, name: 'numbers' };

        expect(await created(model([ORDERS], { sequences: [sequence] }), model([ORDERS]))).toEqual([{ kind: 'create-sequence', sequence, feeds: 'unknown' }]);
        // A table of that name whose key has two columns, or none, is no table that one sequence feeds.
        const twoColumns = { ...ORDERS, primaryKey: { name: 'orders_pkey', columns: ['id', 'customer_id'] } };
        expect(await created(model([twoColumns], { sequences: [SEQUENCE] }), model([twoColumns]))).toEqual([{ kind: 'create-sequence', sequence: SEQUENCE, feeds: 'unknown' }]);
    });
});
