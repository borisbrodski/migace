import { describe, expect, test } from 'vitest';
import type { ForeignKey, SchemaModel, Table } from '@openbrod/migace-core';
import type { Change } from '../../src/make/changes.js';
import { copyProposal, holdsItsRows, readByCopy, withMoves } from '../../src/make/moves.js';
import { column, ID, model, table } from './models.js';

const STREET = column('street', 'character varying', '200');
const CITY = column('city', 'character varying', '100');
const key = (columns: string[], target: string, targetColumns = ['id']): ForeignKey => ({ name: `fk_${columns.join('_')}`, columns, target, targetColumns, onUpdate: 'no action', onDelete: 'no action' });
const keyed = (name: string, columns: ReturnType<typeof column>[], more: Partial<Table> = {}) => table(name, [ID, ...columns], { primaryKey: { name: `${name}_pkey`, columns: ['id'] }, ...more });
const CUSTOMER_WITH_ADDRESS = keyed('customer', [column('name', 'character varying', '100'), STREET, CITY]);
const CUSTOMER = keyed('customer', [column('name', 'character varying', '100')]);
const ADDRESS = keyed('address', [column('customer_id', 'bigint', undefined, { nullable: false }), STREET, CITY], { foreignKeys: [key(['customer_id'], 'customer')] });
const dropColumn = (tableName: string, name: string): Change => ({ kind: 'drop-column', table: tableName, column: name });
const movesOf = (changes: Change[], reached: SchemaModel) => withMoves(changes, reached).map(change => ('moved' in change ? change.moved : undefined));

// M7.40-AC-05: found by the tester on 1 January 2027. A book had one author and has several from the next release on;
// Hibernate names the column of the new table after the field, so no name says that the links move, and every link was lost.
describe('A reference that goes while a table comes that refers to both tables', () => {
    const AUTHOR = keyed('author', [column('name', 'character varying', '50')]);
    const BOOK = keyed('book', [column('title', 'character varying', '50'), column('author_id', 'bigint')], { foreignKeys: [key(['author_id'], 'author')] });
    const BOOK_ALONE = keyed('book', [column('title', 'character varying', '50')]);
    const LINK = table('book_author', [column('book_id', 'bigint', undefined, { nullable: false }), column('authors_id', 'bigint', undefined, { nullable: false })],
        { primaryKey: { name: 'book_author_pkey', columns: ['book_id', 'authors_id'] }, foreignKeys: [key(['book_id'], 'book'), key(['authors_id'], 'author')] });
    const toMany = { to: 'book_author', columns: ['author_id'], created: true, link: { own: 'book_id', other: 'authors_id', key: 'id' } };
    const toOne = { to: 'book', columns: ['author_id'], created: false, choice: { own: 'book_id', other: 'authors_id', key: 'id' } };
    const after = model([AUTHOR, BOOK_ALONE, LINK]);
    const before = model([AUTHOR, BOOK]);

    test('is a move of the links, found by the two foreign keys and not by a name', () => {
        expect(movesOf([{ kind: 'create-table', table: LINK }, dropColumn('book', 'author_id')], before)).toEqual([undefined, [toMany]]);
    });

    test('is none when the new table refers to one of the two tables only, or twice to one of them, or when the column refers to nothing', () => {
        const oneKey = { ...LINK, foreignKeys: [key(['book_id'], 'book')] };
        const twice = { ...LINK, foreignKeys: [key(['book_id'], 'book'), key(['authors_id'], 'author'), key(['book_id'], 'author')] };

        expect(movesOf([{ kind: 'create-table', table: oneKey }, dropColumn('book', 'author_id')], before)).toEqual([undefined, undefined]);
        expect(movesOf([{ kind: 'create-table', table: twice }, dropColumn('book', 'author_id')], before)).toEqual([undefined, undefined]);
        expect(movesOf([{ kind: 'create-table', table: LINK }, dropColumn('book', 'title')], before)).toEqual([undefined, undefined]);
    });

    test('stays the move by the name where the new table has a column of the same name and type', () => {
        const named = { ...LINK, columns: [LINK.columns[0], column('author_id', 'bigint')], foreignKeys: [key(['book_id'], 'book'), key(['author_id'], 'author')] };

        expect(movesOf([{ kind: 'create-table', table: named }, dropColumn('book', 'author_id')], before)).toEqual([undefined, [{ to: 'book_author', columns: ['author_id'], created: true }]]);
    });

    test('the other direction: the table of the links goes while a column comes that refers to the other table, and a copy has to choose', () => {
        const changes: Change[] = [
            { kind: 'add-column', table: 'book', column: BOOK.columns[2] }, { kind: 'add-foreign-key', table: 'book', foreignKey: BOOK.foreignKeys[0] },
            { kind: 'drop-table', table: 'book_author', references: ['book', 'author'], frees: [] },
        ];

        expect(movesOf(changes, after)).toEqual([undefined, undefined, [toOne]]);
    });

    test('the copy of the links inserts a row for every reference that is there, and the copy that chooses takes one of the links', () => {
        expect(copyProposal('book', toMany, after, before)).toBe('insert into book_author (book_id, authors_id) select id, author_id from book where author_id is not null for key share');
        expect(copyProposal('book_author', toOne, before, after)).toBe('update book set author_id = (select min(o.authors_id) from book_author o where o.book_id = book.id)');
        expect(readByCopy('book', toMany, after, before)).toEqual(['book.id']);
        expect(readByCopy('book_author', toOne, before, after)).toEqual(['book.id']);
    });
});

// M7.28-AC-06
describe('Columns that leave a table while another table gets columns of the same names and types', () => {
    test('a split: each column that goes names the new table, with all the columns that go there', () => {
        const changes: Change[] = [{ kind: 'create-table', table: ADDRESS }, dropColumn('customer', 'street'), dropColumn('customer', 'city')];
        const move = [{ to: 'address', columns: ['street', 'city'], created: true }];

        expect(movesOf(changes, model([CUSTOMER_WITH_ADDRESS]))).toEqual([undefined, move, move]);
    });

    test('a column that stays in its table does not move, also when the new table has a column of the same name and type', () => {
        const withName = { ...ADDRESS, columns: [...ADDRESS.columns, column('name', 'character varying', '100')] };
        const changes: Change[] = [{ kind: 'create-table', table: withName }, dropColumn('customer', 'street')];

        expect(movesOf(changes, model([CUSTOMER_WITH_ADDRESS]))[1]).toEqual([{ to: 'address', columns: ['street'], created: true }]);
    });

    test('a split into a table that exists and gets the columns', () => {
        const changes: Change[] = [{ kind: 'add-column', table: 'address', column: STREET }, dropColumn('customer', 'street'), dropColumn('customer', 'city')];

        expect(movesOf(changes, model([CUSTOMER_WITH_ADDRESS, keyed('address', [CITY])]))).toEqual([undefined, [{ to: 'address', columns: ['street'], created: false, alsoLost: ['city'] }], undefined]);
    });

    // M7.40-AC-06: found by the tester on 1 January 2027, with a hierarchy of Hibernate that goes from one table to joined ones.
    test('a table that loses columns to two tables: each move names the other table, and the columns that leave the table and move nowhere', () => {
        const payment = keyed('payment', [column('dtype', 'character varying', '31'), column('cents', 'bigint'), column('digits', 'character varying', '4'), column('till', 'character varying', '50')]);
        const changes: Change[] = [
            { kind: 'create-table', table: keyed('card', [column('digits', 'character varying', '4')]) }, { kind: 'create-table', table: keyed('cash', [column('till', 'character varying', '50')]) },
            dropColumn('payment', 'dtype'), dropColumn('payment', 'digits'), dropColumn('payment', 'till'),
        ];

        expect(movesOf(changes, model([payment]))).toEqual([undefined, undefined, undefined,
            [{ to: 'card', columns: ['digits'], created: true, among: ['card', 'cash'], alsoLost: ['dtype'] }],
            [{ to: 'cash', columns: ['till'], created: true, among: ['card', 'cash'], alsoLost: ['dtype'] }],
        ]);
    });

    test('a join: a table that goes names the table that gets its columns', () => {
        const changes: Change[] = [{ kind: 'add-column', table: 'customer', column: STREET }, { kind: 'add-column', table: 'customer', column: CITY }, { kind: 'drop-table', table: 'address', references: ['customer'], frees: [] }];

        expect(movesOf(changes, model([CUSTOMER, ADDRESS]))[2]).toEqual([{ to: 'customer', columns: ['street', 'city'], created: false }]);
    });

    test('a column counts only with the same name, the same type and the same length, in another table, and not as a column of a primary key', () => {
        const others = keyed('shop', [column('street', 'text'), column('city', 'character varying', '50'), column('town', 'character varying', '100')]);
        const changes: Change[] = [{ kind: 'create-table', table: others }, { kind: 'add-column', table: 'customer', column: CITY },
            dropColumn('customer', 'street'), dropColumn('customer', 'city'), { kind: 'drop-table', table: 'address', references: [], frees: [] }];

        // The table address goes with id, customer_id, street and city: only its key has a twin in shop, and a key is not data that moves.
        expect(movesOf(changes, model([CUSTOMER_WITH_ADDRESS, { ...ADDRESS, columns: ADDRESS.columns.filter(each => each.name !== 'city') }]))).toEqual([undefined, undefined, undefined, undefined, undefined]);
    });

    // M7.35-AC-02
    test('in a project with rolling upgrades a move says that the older version writes the columns between the phases', () => {
        const changes: Change[] = [{ kind: 'create-table', table: ADDRESS }, dropColumn('customer', 'street')];

        expect(withMoves(changes, model([CUSTOMER_WITH_ADDRESS]), true).map(change => ('moved' in change ? change.moved : undefined)))
            .toEqual([undefined, [{ to: 'address', columns: ['street'], created: true, betweenThePhases: true }]]);
        expect(movesOf(changes, model([CUSTOMER_WITH_ADDRESS]))[1]).toEqual([{ to: 'address', columns: ['street'], created: true }]);
    });

    test('a change that is not a removal stays as it is, and so does a removal without a twin', () => {
        const changes: Change[] = [{ kind: 'add-column', table: 'customer', column: STREET }, dropColumn('customer', 'name')];

        expect(withMoves(changes, model([CUSTOMER]))).toEqual(changes);
    });
});

describe('The copy that the todo of such a removal proposes', () => {
    const after = model([CUSTOMER, ADDRESS]);

    test('into a new table: an insert from the old table, with the column of the foreign key that points back to it', () => {
        expect(copyProposal('customer', { to: 'address', columns: ['street', 'city'], created: true }, after, model([CUSTOMER_WITH_ADDRESS])))
            .toBe('insert into address (customer_id, street, city) select id, street, city from customer for key share');
    });

    // M7.40-AC-08: found by the tester on 1 January 2027. The copy reads the rows as they were when it began, and the foreign key of
    // the new table is checked against the rows of now: a row that the application deleted meanwhile stopped the phase start.
    test('holds the rows that it reads where the new rows refer to them, and only there', () => {
        const alone = model([CUSTOMER, { ...ADDRESS, foreignKeys: [] }]);
        const inserted = { to: 'address', columns: ['street'], created: true };

        expect(holdsItsRows(copyProposal('customer', inserted, after, model([CUSTOMER_WITH_ADDRESS])))).toBe(true);
        expect(holdsItsRows(copyProposal('customer', inserted, alone, model([CUSTOMER_WITH_ADDRESS])))).toBe(false);
        expect(holdsItsRows(copyProposal('customer', { ...inserted, created: false }, after, model([CUSTOMER_WITH_ADDRESS, ADDRESS])))).toBe(false);
    });

    test('into a new table without a foreign key to the old one: the columns alone', () => {
        const alone = model([CUSTOMER, { ...ADDRESS, foreignKeys: [] }]);

        expect(copyProposal('customer', { to: 'address', columns: ['street'], created: true }, alone, model([CUSTOMER_WITH_ADDRESS]))).toBe('insert into address (street) select street from customer');
    });

    test('into a table that exists: an update with the rows of the old table that the foreign key joins, in either direction', () => {
        const move = { to: 'address', columns: ['street', 'city'], created: false };
        expect(copyProposal('customer', move, after, model([CUSTOMER_WITH_ADDRESS, ADDRESS])))
            .toBe('update address set street = (select o.street from customer o where o.id = address.customer_id), city = (select o.city from customer o where o.id = address.customer_id)');
        // A join: the table that goes pointed to the table that stays.
        expect(copyProposal('address', { to: 'customer', columns: ['street'], created: false }, model([CUSTOMER_WITH_ADDRESS]), model([CUSTOMER, ADDRESS])))
            .toBe('update customer set street = (select o.street from address o where o.customer_id = customer.id)');
    });

    test('without a foreign key between the two, or with two of them, the columns that join the rows are left to the author', () => {
        const twice = { ...ADDRESS, foreignKeys: [key(['customer_id'], 'customer'), key(['id'], 'customer')] };

        expect(copyProposal('address', { to: 'customer', columns: ['street'], created: false }, model([CUSTOMER_WITH_ADDRESS]), model([CUSTOMER, { ...ADDRESS, foreignKeys: [] }])))
            .toBe('update customer set street = (select o.street from address o where o.? = customer.?)');
        expect(copyProposal('address', { to: 'customer', columns: ['street'], created: false }, model([CUSTOMER_WITH_ADDRESS]), model([CUSTOMER, twice]))).toContain('where o.? = customer.?');
    });

    // M7.40-AC-07
    test('reads the columns that join the rows, in both tables; nothing where the join is left to the author or the rows are inserted', () => {
        const home = keyed('customer', [column('name', 'character varying', '100'), column('home_id', 'bigint')], { foreignKeys: [key(['home_id'], 'address')] });
        const place = keyed('address', [STREET]);

        expect(readByCopy('address', { to: 'customer', columns: ['street'], created: false }, model([keyed('customer', [column('name', 'character varying', '100'), STREET])]), model([home, place])))
            .toEqual(['address.id', 'customer.home_id']);
        expect(readByCopy('address', { to: 'customer', columns: ['street'], created: false }, model([CUSTOMER_WITH_ADDRESS]), model([CUSTOMER, ADDRESS]))).toEqual(['address.customer_id', 'customer.id']);
        expect(readByCopy('address', { to: 'customer', columns: ['street'], created: false }, model([CUSTOMER_WITH_ADDRESS]), model([CUSTOMER, { ...ADDRESS, foreignKeys: [] }]))).toEqual([]);
        expect(readByCopy('customer', { to: 'address', columns: ['street', 'city'], created: true }, after, model([CUSTOMER_WITH_ADDRESS]))).toEqual(['customer.id']);
        // Each table points to the other: which key joins the rows is the author's to say, so the copy names no column.
        const both = model([{ ...home, columns: [...home.columns] }, { ...ADDRESS, columns: [ID, column('customer_id', 'bigint'), STREET] }]);
        expect(copyProposal('address', { to: 'customer', columns: ['street'], created: false }, model([CUSTOMER_WITH_ADDRESS]), both)).toContain('where o.? = customer.?');
        expect(readByCopy('address', { to: 'customer', columns: ['street'], created: false }, model([CUSTOMER_WITH_ADDRESS]), both)).toEqual([]);
    });

    test('names are written as MigQL reads them', () => {
        const odd = model([keyed('Shop Owner', [column('Street', 'text')]), keyed('order', [column('Street', 'text')])]);

        expect(copyProposal('order', { to: 'Shop Owner', columns: ['Street'], created: true }, odd, odd)).toBe('insert into "Shop Owner" ("Street") select "Street" from "order"');
    });
});
