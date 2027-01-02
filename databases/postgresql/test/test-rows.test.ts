import { afterEach, describe, expect, test } from 'vitest';
import type { Database, PlanTestRow } from '@openbrod/migace-core';
import { PGLITE } from '../src/pglite-database.js';
import { computedColumns, RowRefused, rowWriter } from '../src/test-rows.js';
import { PostgresqlSchemaReader } from '../src/schema-reader.js';

const opened: Database[] = [];

async function database(...sql: string[]): Promise<Database> {
    const created = await PGLITE.create();
    opened.push(created);
    await created.send(`create schema shop; set search_path to shop; ${sql.join(';\n')}; set search_path to public`);
    return created;
}

afterEach(async () => {
    await Promise.all(opened.splice(0).map(each => each.close()));
});

const row = (table: string, fill: 'all' | 'required', values: PlanTestRow['values'] = {}, name?: string): PlanTestRow =>
    ({ moment: 'after', table, fill, values, ...(name ? { name } : {}), file: 'migrations/20260309-1400-review-table.migql.yaml', line: 12 });

const CUSTOMER = `create table customer (id bigint primary key, name varchar(12) not null, mail varchar(20), loyalty text, active boolean not null,
    born date, seen timestamp, changed timestamptz, at time, ref uuid, data jsonb, picture bytea, tags text[] , score numeric(8, 2), rate double precision)`;

// M5.3-AC-12, M5.3-AC-16
describe('A row with fill: all', () => {
    test('has a generated value in every column that the entry does not give, made of the name of the column', async () => {
        const target = await database(CUSTOMER);

        const inserted = await rowWriter(target, 'shop').insert(row('customer', 'all', { name: { sql: "'Maria'" } }));

        expect(inserted).toEqual({
            id: 9223372036854775807n, name: 'Maria', mail: 'mailmailmailmailmai1', loyalty: 'loyaltyloyaltyloyaltyloyaltyl1', active: true,
            born: new Date('2000-01-01T00:00:00.000Z'), seen: new Date(2000, 0, 1), changed: new Date('2000-01-01T00:00:00.000Z'), at: '00:00:00',
            ref: '00000000-0000-4000-8000-000000000001', data: {}, picture: new Uint8Array([0]), tags: ['tagstagstagstagstagstagstagst1'], score: '1.00', rate: 1,
        });
    });
});

// M7.40-AC-09: found by the tester on 1 January 2027. The generated number named no large object, so the conversion that reads
// the content failed in the proof, and the cast that keeps the number and loses the text was proven.
describe('A column of the type oid', () => {
    const CONTENT = "select convert_from(lo_get(notes), 'UTF8') as notes, convert_from(lo_get(portrait), 'UTF8') as portrait from shop.customer order by id desc";

    test('holds a real large object in a generated row, one of its own for each row and each column, whose content is the name of the column', async () => {
        const target = await database('create table customer (id bigint primary key, notes oid, portrait oid not null)');
        const writer = rowWriter(target, 'shop');

        const first = await writer.insert(row('customer', 'all'));
        const second = await writer.insert(row('customer', 'required'));

        expect(await target.query(CONTENT)).toEqual([{ notes: 'notes', portrait: 'portrait' }, { notes: null, portrait: 'portrait' }]);
        expect(new Set([first.notes, first.portrait, second.portrait]).size).toBe(3);
    });

    test('lets the conversion that mig make writes for such a column be proven: the text of the large object arrives, and the cast would leave a number', async () => {
        const target = await database('create table customer (id bigint primary key, notes oid, portrait oid not null)');
        await rowWriter(target, 'shop').insert(row('customer', 'all'));

        await target.send("alter table shop.customer alter column notes type character varying(4000) using convert_from(lo_get(notes), 'UTF8')");
        await target.send('alter table shop.customer alter column portrait type text');

        const [converted] = await target.query('select notes, portrait from shop.customer');
        expect(converted.notes).toBe('notes');
        expect(converted.portrait).toMatch(/^\d+$/);
    });

    test('keeps its large objects when the database is dumped and loaded again, as a baseline is', async () => {
        const target = await database('create table customer (id bigint primary key, notes oid, portrait oid not null)');
        await rowWriter(target, 'shop').insert(row('customer', 'all'));

        const again = await PGLITE.create();
        opened.push(again);
        await again.load(await target.dump());

        expect(await again.query(CONTENT)).toEqual([{ notes: 'notes', portrait: 'portrait' }]);
    });
});

// M7.41-AC-16, the owner's answer to question 194: found by the tester on 1 January 2027. The generated row of a baseline and that
// of a later snippet were equal in every column that is no key, and a unique constraint of a later release stopped at them.
describe('A generated value differs from row to row', () => {
    const NOTE = 'create table note (id bigint primary key, title varchar(12), body text, pages integer, price numeric(6, 2), weight real, written date, seen timestamp, at time, ref uuid)';

    test('a text ends with the number of its row in its table, within the length of its column, and a number, a date and a time move by that number', async () => {
        const target = await database(NOTE);
        const writer = rowWriter(target, 'shop');

        const rows = [await writer.insert(row('note', 'all')), await writer.insert(row('note', 'all')), await writer.insert(row('note', 'all'))];

        expect(rows.map(each => each.title)).toEqual(['titletitlet1', 'titletitlet2', 'titletitlet3']);
        expect(rows.map(each => each.body)).toEqual(['bodybodybodybodybodybodybodyb1', 'bodybodybodybodybodybodybodyb2', 'bodybodybodybodybodybodybodyb3']);
        expect(rows.map(each => each.pages)).toEqual([1, 2, 3]);
        expect(rows.map(each => each.price)).toEqual(['1.00', '2.00', '3.00']);
        expect(rows.map(each => each.weight)).toEqual([1, 2, 3]);
        expect(rows.map(each => (each.written as Date).toISOString().slice(0, 10))).toEqual(['2000-01-01', '2000-01-02', '2000-01-03']);
        expect(rows.map(each => each.at)).toEqual(['00:00:00', '00:00:01', '00:00:02']);
        expect(new Set(rows.map(each => each.ref)).size).toBe(3);
    });

    test('the number is that of the row in its table, whoever wrote the rows before: a second writer goes on where the table is, as a later snippet does after a baseline', async () => {
        const target = await database(NOTE);
        await rowWriter(target, 'shop').insert(row('note', 'all'));
        await target.send("insert into shop.note (id, title) values (5, 'by hand')");

        const later = await rowWriter(target, 'shop').insert(row('note', 'all'));

        expect(later).toMatchObject({ title: 'titletitlet3', pages: 3, ref: '00000000-0000-4000-8000-000000000003' });
    });

    test('a column that a check of its table names keeps one value for every row: the sixth row of a table whose stars go from 1 to 5 is no 6', async () => {
        const target = await database("create table review (id bigint primary key, stars integer not null check (stars between 1 and 5), code varchar(4) check (code ~ '^[a-z]+$'), pages integer)");
        const writer = rowWriter(target, 'shop');

        const rows = [];
        for (let each = 0; each < 6; each++) {
            rows.push(await writer.insert(row('review', 'all')));
        }

        expect(rows.map(each => each.stars)).toEqual([1, 1, 1, 1, 1, 1]);
        expect(rows.map(each => each.code)).toEqual(Array(6).fill('code'));
        expect(rows.map(each => each.pages)).toEqual([1, 2, 3, 4, 5, 6]);
    });

    test('a row with the mandatory columns alone has short values that differ too, and a value that the entry gives is never touched', async () => {
        const target = await database('create table note (id bigint primary key, title varchar(12) not null, code varchar(2) not null, pages integer not null)');
        const writer = rowWriter(target, 'shop');

        const rows = [await writer.insert(row('note', 'required')), await writer.insert(row('note', 'required', { title: { sql: "'mine'" } }))];

        expect(rows.map(each => each.title)).toEqual(['t1', 'mine']);
        expect(rows.map(each => each.code)).toEqual(['c1', 'c2']);
        expect(rows.map(each => each.pages)).toEqual([1, 2]);
    });
});

// Found by the tester on 2 January 2027: the writer asked for the next value of a unique column until the table did not have it,
// and for an enum, a bytea, a boolean and a jsonb every next value was the same one. mig baseline never ended, and said nothing.
describe('A unique column of a type whose made-up values run out', () => {
    test('a bytea and a jsonb get another value in each row', async () => {
        const target = await database('create table token (id bigint primary key, hash bytea unique, claims jsonb unique)');
        const writer = rowWriter(target, 'shop');

        const rows = [await writer.insert(row('token', 'all')), await writer.insert(row('token', 'all')), await writer.insert(row('token', 'all'))];

        expect(new Set(rows.map(each => Buffer.from(each.hash as Uint8Array).toString('hex'))).size).toBe(3);
        expect(new Set(rows.map(each => JSON.stringify(each.claims))).size).toBe(3);
    });

    test.each([
        ['an enum', "create type kind as enum ('mail', 'sms'); create table notice (id bigint primary key, kind kind unique)", 'notice', 'kind', 'shop.kind'],
        ['a boolean', 'create table setting (id bigint primary key, main boolean not null unique)', 'setting', 'main', 'boolean'],
    ])('%s has one made-up value: the second row is refused with a sentence, and the writer ends', async (_, schema, table, column, type) => {
        const target = await database(schema);
        const writer = rowWriter(target, 'shop');
        await writer.insert(row(table, 'all'));

        await expect(writer.insert(row(table, 'all'))).rejects.toThrow(
            `The table ${table} has a row with the one value that MIG-Ace makes up for the column ${column} (${type}), and a key or a unique rule of the table takes each value once. Give ${column} a value in the entry, under "row:".`);
    });
});

// Found by the tester on 2 January 2027: a tree whose root is its own parent got no baseline, "no row can be the first".
describe('A table whose foreign key to itself cannot be empty', () => {
    test('gets a first row that refers to itself, and the next row refers to a row that is there', async () => {
        const target = await database('create table category (id bigint primary key, name varchar(40) not null, parent_id bigint not null, constraint parent foreign key (parent_id) references category (id))');
        const writer = rowWriter(target, 'shop');

        const first = await writer.insert(row('category', 'all'));
        const second = await writer.insert(row('category', 'required'));
        await writer.complete();

        expect(first.parent_id).toEqual(first.id);
        expect(second.parent_id).toEqual(first.id);
        expect(second.id).not.toEqual(first.id);
    });

    test('with a key of two columns too, and a value that the entry gives for the key is the one that the row refers to', async () => {
        const target = await database('create table part (shop bigint not null, no bigint not null, of_shop bigint not null, of_no bigint not null, primary key (shop, no), foreign key (of_shop, of_no) references part (shop, no))');

        const first = await rowWriter(target, 'shop').insert(row('part', 'all', { no: { sql: '7' } }));

        expect([first.of_shop, first.of_no]).toEqual([first.shop, first.no]);
        expect(Number(first.no)).toBe(7);
    });
});

describe('A column of a domain', () => {
    test('that does not allow empty values is mandatory: with fill: required it has a value too', async () => {
        const target = await database('create domain points as integer not null', 'create domain note as varchar(5)', 'create table customer (id bigint primary key, score points, remark note)');

        expect(await rowWriter(target, 'shop').insert(row('customer', 'required'))).toEqual({ id: 9223372036854775807n, score: 1, remark: null });
    });
});

// M5.3-AC-15, M5.3-AC-16
describe('A row with fill: required', () => {
    test('has a value in the mandatory columns only, short and with the number of its row; every other column is empty', async () => {
        const target = await database(CUSTOMER);

        const inserted = await rowWriter(target, 'shop').insert(row('customer', 'required'));

        expect(inserted).toEqual({
            id: 9223372036854775807n, name: 'n1', mail: null, loyalty: null, active: false, born: null, seen: null, changed: null, at: null,
            ref: null, data: null, picture: null, tags: null, score: null, rate: null,
        });
    });
});

// M5.3-AC-15
describe('A column with a default, an identity column and a computed column', () => {
    test('are left to the database, and with fill: required a column with a default that may be empty is empty', async () => {
        const target = await database(`create table book (id bigint generated always as identity primary key, title text not null default 'untitled',
            note text default 'none', pages integer, double_pages integer generated always as (pages * 2) stored)`);
        const writer = rowWriter(target, 'shop');

        expect(await writer.insert(row('book', 'all'))).toEqual({ id: 1, title: 'untitled', note: 'none', pages: 1, double_pages: 2 });
        expect(await writer.insert(row('book', 'required'))).toEqual({ id: 2, title: 'untitled', note: null, pages: null, double_pages: null });
    });
});

const ORDERS = [
    'create table customer (id bigint primary key, name text not null)',
    'create table orders (id bigint primary key, customer_id bigint not null references customer, helper_id bigint references customer, status varchar(10))',
];

// M5.3-AC-13, M5.3-AC-15
describe('A column with a foreign key', () => {
    test('takes the smallest key of the referenced table, with fill: all also when it may be empty; with fill: required only when it is mandatory', async () => {
        const target = await database(...ORDERS, "insert into customer values (7, 'Jo'), (3, 'Maria')");
        const writer = rowWriter(target, 'shop');

        expect(await writer.insert(row('orders', 'all', { status: { sql: "'PAID'" } }))).toMatchObject({ customer_id: 3, helper_id: 3, status: 'PAID' });
        expect(await writer.insert(row('orders', 'required'))).toMatchObject({ customer_id: 3, helper_id: null, status: null });
    });

    test('any takes the same key; on a column without a foreign key it is an error', async () => {
        const target = await database(...ORDERS, "insert into customer values (3, 'Maria')");
        const writer = rowWriter(target, 'shop');

        expect(await writer.insert(row('orders', 'required', { helper_id: { any: true } }))).toMatchObject({ helper_id: 3 });
        await expect(writer.insert(row('orders', 'all', { status: { any: true } }))).rejects.toThrow('"any" stands for a row of the referenced table, and the column status of orders has no foreign key.');
    });

    // M5.4-AC-12
    test('any with a place takes the referenced rows in turn, so that rows spread over them', async () => {
        const target = await database(...ORDERS, "insert into customer values (7, 'Jo'), (3, 'Maria')");
        const writer = rowWriter(target, 'shop');
        const insert = (nth: number) => writer.insert({ table: 'orders', fill: 'all', values: { customer_id: { any: true, nth }, helper_id: { any: true, nth } } });

        expect([await insert(0), await insert(1), await insert(2)].map(each => each.customer_id)).toEqual([3, 7, 3]);
    });

    test('whose referenced table is empty is an error that says to add a row for it first', async () => {
        const target = await database(...ORDERS);

        await expect(rowWriter(target, 'shop').insert(row('orders', 'required'))).rejects.toThrow('The table customer has no row for the column customer_id of orders. Add a row for it first.');
    });

    // M5.3-AC-18
    test('of several columns takes all its columns from the same row of the referenced table', async () => {
        const target = await database('create table shelf (room text, number integer, primary key (room, number))',
            'create table place (id bigint primary key, room text not null, number integer not null, foreign key (room, number) references shelf)',
            "insert into shelf values ('b', 1), ('a', 2), ('a', 9)");

        expect(await rowWriter(target, 'shop').insert(row('place', 'all'))).toMatchObject({ room: 'a', number: 2 });
    });
});

// M5.3-AC-14
describe('A column of a named row', () => {
    test('is the value that the row has in the database, also when the database gave it', async () => {
        const target = await database(...ORDERS);
        const writer = rowWriter(target, 'shop');
        await writer.insert(row('customer', 'all', {}, 'maria'));

        expect(await writer.insert(row('orders', 'required', { customer_id: { row: 'maria', column: 'id' } }))).toMatchObject({ customer_id: 9223372036854775807n });
    });
});

// M5.3-AC-17, M5.3-AC-20
describe('A key that the database does not give', () => {
    test('counts down from the largest value of its type; a text ends with a number; every row has its own', async () => {
        const target = await database('create table tag (id integer primary key, code varchar(6) not null unique, label text)', "insert into tag values (2147483646, 'x', 'x')");
        const writer = rowWriter(target, 'shop');

        const first = await writer.insert(row('tag', 'all'));
        const second = await writer.insert(row('tag', 'required'));

        expect([first, second].map(each => [each.id, each.code])).toEqual([[2147483647, 'codec1'], [2147483645, 'c2']]);
    });

    // Found by the tester on 1 January 2027: the lines of an order, and the history tables of Hibernate Envers. Only the first
    // column of a key got another value in each row, and a foreign key takes the row that is there.
    test('a key that begins with a foreign key is made different by its first column that refers to nothing', async () => {
        const target = await database('create table orders (id bigint primary key)', 'insert into orders values (7)',
            'create table order_line (order_id bigint not null references orders, line integer not null, amount integer, primary key (order_id, line))');
        const writer = rowWriter(target, 'shop');

        const lines = [await writer.insert(row('order_line', 'all')), await writer.insert(row('order_line', 'required'))];

        expect(lines.map(each => [Number(each.order_id), each.line])).toEqual([[7, 2147483647], [7, 2147483646]]);
    });

    test('a key that does not begin with a foreign key is made different by its first column, as ever, and the others have the values of their row', async () => {
        const target = await database('create table orders (id bigint primary key)', 'insert into orders values (7)',
            'create table note (no integer not null, order_id bigint not null references orders, part integer not null, primary key (no, order_id, part))');
        const writer = rowWriter(target, 'shop');

        const notes = [await writer.insert(row('note', 'all')), await writer.insert(row('note', 'all'))];

        expect(notes.map(each => [each.no, Number(each.order_id), each.part])).toEqual([[2147483647, 7, 1], [2147483646, 7, 2]]);
    });

    test('are the same in two proofs of the same rows', async () => {
        const rows = async () => {
            const target = await database(CUSTOMER);
            const writer = rowWriter(target, 'shop');
            return [await writer.insert(row('customer', 'all')), await writer.insert(row('customer', 'required'))];
        };

        expect(await rows()).toEqual(await rows());
    });
});

// M5.3-AC-16, M5.3-AC-17
describe('Keys and arrays of other types', () => {
    test('a key of numeric, floating point, uuid and date counts as well; an array of numbers has one number', async () => {
        const target = await database('create table measure (amount numeric(6, 2) primary key, ratio double precision unique not null, ref uuid unique not null, ' +
            'day date unique not null, at timestamptz unique not null, sizes integer[] not null)');
        const writer = rowWriter(target, 'shop');

        const first = await writer.insert(row('measure', 'all'));
        const second = await writer.insert(row('measure', 'required'));

        expect(first).toMatchObject({ amount: '9999.00', ratio: 1000000000, ref: '00000000-0000-4000-8000-000000000001', sizes: [1] });
        expect(second).toMatchObject({ amount: '9998.00', ratio: 999999999, ref: '00000000-0000-4000-8000-000000000002', sizes: [] });
        expect(second.day).not.toEqual(first.day);
    });

    test('a table whose only column the database fills gets a row of defaults', async () => {
        const target = await database('create table counter (id bigint generated always as identity primary key)');

        expect(await rowWriter(target, 'shop').insert(row('counter', 'all'))).toEqual({ id: 1 });
    });

    test('a check that refuses a value that the entry gave has no hint', async () => {
        const target = await database('create table review (id bigint primary key, stars integer not null check (stars between 1 and 5))');

        const refused = await rowWriter(target, 'shop').insert(row('review', 'all', { stars: { sql: '9' } })).catch(error => error as RowRefused);

        expect(refused.message).toMatch(/violates check constraint "review_stars_check"/);
        expect(refused.hint).toBeUndefined();
    });
});

// M5.3-AC-16
describe('An enumeration', () => {
    test('takes its first label', async () => {
        const target = await database("create type mood as enum ('calm', 'busy')", 'create table day (id bigint primary key, mood mood not null)');

        expect(await rowWriter(target, 'shop').insert(row('day', 'required'))).toMatchObject({ mood: 'calm' });
    });

    test('in an array: with fill: all the array has the first label, with fill: required it is empty', async () => {
        const target = await database("create type shelf_kind as enum ('floor', 'wall')", 'create table shelf (id bigint primary key, kinds shelf_kind[] not null)');
        const writer = rowWriter(target, 'shop');

        // The database gives an array of an enumeration back as its text.
        expect((await writer.insert(row('shelf', 'all'))).kinds).toBe('{floor}');
        expect((await writer.insert(row('shelf', 'required'))).kinds).toBe('{}');
    });
});

describe('The computed columns of a schema', () => {
    test('are those that the database computes, as table.column', async () => {
        const target = await database('create table book (id bigint primary key, pages integer, double_pages integer generated always as (pages * 2) stored)');

        expect(await computedColumns(target, 'shop')).toEqual(new Set(['book.double_pages']));
    });
});

// M5.3-AC-19
describe('A column of a type that the generator does not know', () => {
    test('is an error that names the table, the column and the type', async () => {
        const target = await database('create table shape (id bigint primary key, area box not null)');

        await expect(rowWriter(target, 'shop').insert(row('shape', 'required'))).rejects.toThrow(
            'The column area of shape has the type box, for which no value is generated. Give a value in the entry.');
    });
});

// M5.3-AC-21, M5.3-AC-22, M5.3-AC-23
describe('A row that cannot be inserted', () => {
    test('that PostgreSQL refuses names the statement and the message of PostgreSQL', async () => {
        const target = await database('create table review (id bigint primary key, stars integer not null)');

        const refused = await rowWriter(target, 'shop').insert(row('review', 'all', { stars: { sql: "'many'" } })).catch(error => error as RowRefused);

        expect(refused).toBeInstanceOf(RowRefused);
        expect(refused.statement).toMatch(/^insert into "shop"\."review" \("id", "stars"\) values/);
        expect(refused.message).toBe('invalid input syntax for type integer: "many"');
    });

    test('that a check constraint refused names the generated column that it checks', async () => {
        const target = await database('create table review (id bigint primary key, stars integer not null check (stars between 2 and 5))');

        const refused = await rowWriter(target, 'shop').insert(row('review', 'all')).catch(error => error as RowRefused);

        expect(refused.hint).toBe('The check constraint review_stars_check refused the generated value of stars: give this column a value in the entry.');
    });

    test('for a table or a column that does not exist names the moment', async () => {
        const target = await database('create table review (id bigint primary key)');
        const writer = rowWriter(target, 'shop');

        await expect(writer.insert({ ...row('rating', 'all'), moment: 'before' })).rejects.toThrow('The table rating does not exist before the snippet runs.');
        await expect(writer.insert(row('review', 'all', { stars: { sql: '5' } }))).rejects.toThrow('The table review has no column stars after the snippet ran.');
    });
});

const SHELVES = ['create table shelf (id bigint primary key, top_box_id bigint)', 'create table box (id bigint primary key, shelf_id bigint not null references shelf)',
    'alter table shelf add constraint fk_shelf_box foreign key (top_box_id) references box'];
const LATER = ['create table a (id bigint primary key, b_id bigint not null)', 'create table b (id bigint primary key, a_id bigint not null constraint fk_b_a references a)',
    'alter table a add constraint fk_a_b foreign key (b_id) references b deferrable'];
const [HIGHEST, SECOND] = [9223372036854775807n, 9223372036854775806n];

// M6.4-AC-15
describe('A reference in a ring of foreign keys that may be empty', () => {
    test('is empty until complete() sets it, when the row to point to is there', async () => {
        const target = await database(...SHELVES);
        const writer = rowWriter(target, 'shop');

        expect(await writer.insert(row('shelf', 'all'))).toEqual({ id: HIGHEST, top_box_id: null });
        await writer.insert(row('shelf', 'required'));
        await writer.insert(row('box', 'all'));
        await writer.complete();

        expect(await target.query('select * from shop.shelf order by id desc')).toEqual([{ id: HIGHEST, top_box_id: HIGHEST }, { id: SECOND, top_box_id: null }]);
        // What is set is set: a second call has nothing to do.
        await target.send('update shop.shelf set top_box_id = null');
        await writer.complete();
        expect(await target.query('select count(top_box_id)::int as set from shop.shelf')).toEqual([{ set: 0 }]);
    });

    test('is filled at once when the row to point to is there already', async () => {
        const writer = rowWriter(await database(...SHELVES, 'insert into shelf values (1), (2)', 'insert into box values (7, 1)'), 'shop');

        expect(await writer.insert(row('shelf', 'all'))).toEqual({ id: HIGHEST, top_box_id: 7 });
    });

    test('to its own table points to another row, or to the row itself when there is no other', async () => {
        const CATEGORY = 'create table category (id bigint primary key, parent_id bigint references category)';
        const [two, one] = [await database(CATEGORY), await database(CATEGORY)];
        const [writer, alone] = [rowWriter(two, 'shop'), rowWriter(one, 'shop')];
        await writer.insert(row('category', 'all', { id: { sql: '1' } }));
        await writer.insert(row('category', 'required', { id: { sql: '2' } }));
        await writer.complete();
        await alone.insert(row('category', 'all', { id: { sql: '1' } }));
        await alone.complete();

        expect(await two.query('select * from shop.category order by id')).toEqual([{ id: 1, parent_id: 2 }, { id: 2, parent_id: null }]);
        expect(await one.query('select * from shop.category')).toEqual([{ id: 1, parent_id: 1 }]);
    });

    test('written as "any" waits too, and a row with a name has the reference afterwards', async () => {
        const target = await database(...SHELVES, 'create table label (id bigint primary key, box bigint)');
        const writer = rowWriter(target, 'shop');
        await writer.insert(row('shelf', 'required', { top_box_id: { any: true } }, 'first'));
        await writer.insert(row('box', 'all', { id: { sql: '7' } }));
        await writer.complete();

        expect(await writer.insert(row('label', 'all', { box: { row: 'first', column: 'top_box_id' } }))).toEqual({ id: HIGHEST, box: 7 });
    });

    test('written as a place in turn gets the row at that place', async () => {
        const target = await database(...SHELVES);
        const writer = rowWriter(target, 'shop');
        await writer.insert(row('shelf', 'required', { id: { sql: '1' } }));
        await writer.insert({ table: 'shelf', fill: 'all', values: { id: { sql: '2' }, top_box_id: { any: true, nth: 1 } } });
        await writer.insert(row('box', 'all', { id: { sql: '7' } }));
        await writer.insert(row('box', 'all', { id: { sql: '8' } }));
        await writer.complete();

        expect(await target.query('select * from shop.shelf order by id')).toEqual([{ id: 1, top_box_id: null }, { id: 2, top_box_id: 8 }]);
    });

    test('over two columns, of which the entry gives one, does not wait: the value of the entry is never replaced', async () => {
        const writer = rowWriter(await database('create table shelf (id bigint primary key, floor integer, top_box_id bigint)',
            'create table box (id bigint, floor integer, shelf_id bigint not null references shelf, primary key (id, floor))',
            'alter table shelf add foreign key (top_box_id, floor) references box (id, floor)'), 'shop');

        await expect(writer.insert(row('shelf', 'all', { floor: { sql: '2' } }))).rejects.toThrow('The table box has no row for the column top_box_id of shelf. Add a row for it first.');
    });

    test('of a row without a value in any key is refused: the row cannot be found again', async () => {
        const writer = rowWriter(await database('create table category (code varchar(5) unique, parent varchar(5) not null references category (code) deferrable)'), 'shop');
        await writer.insert(row('category', 'required'));

        await expect(writer.complete()).rejects.toThrow('A row of category refers to a row that comes later, and it has no key by which it can be found again.');
    });

    test('over two columns, of which one is mandatory, is empty in the other one', async () => {
        const target = await database('create table shelf (id bigint primary key, floor integer not null, top_box_id bigint)',
            'create table box (id bigint, floor integer, shelf_id bigint not null references shelf, primary key (id, floor))',
            'alter table shelf add foreign key (top_box_id, floor) references box (id, floor)');
        const writer = rowWriter(target, 'shop');

        expect(await writer.insert(row('shelf', 'all', { id: { sql: '1' } }))).toEqual({ id: 1, floor: 1, top_box_id: null });
        await writer.insert(row('box', 'all', { id: { sql: '7' }, floor: { sql: '3' } }));
        await writer.complete();

        expect(await target.query('select * from shop.shelf')).toEqual([{ id: 1, floor: 3, top_box_id: 7 }]);
    });

    test('over two columns stays empty in a minimal row', async () => {
        const target = await database('create table shelf (id bigint primary key, floor integer not null, top_box_id bigint)',
            'create table box (id bigint, floor integer, shelf_id bigint not null references shelf, primary key (id, floor))',
            'alter table shelf add foreign key (top_box_id, floor) references box (id, floor)');
        const writer = rowWriter(target, 'shop');
        await writer.insert(row('shelf', 'required', { id: { sql: '1' } }));
        await writer.insert(row('box', 'all', { id: { sql: '7' }, floor: { sql: '3' } }));
        await writer.complete();

        expect(await target.query('select * from shop.shelf')).toEqual([{ id: 1, floor: 1, top_box_id: null }]);
    });

    test('of a table whose only key is a unique constraint finds its row by that constraint', async () => {
        const target = await database('create table category (note text, code varchar(5) unique, parent varchar(5) references category (code))');
        const writer = rowWriter(target, 'shop');
        await writer.insert(row('category', 'all', { code: { sql: "'A'" } }));
        await writer.insert(row('category', 'required', { code: { sql: "'B'" } }));
        await writer.complete();

        expect(await target.query('select code, parent from shop.category order by code')).toEqual([{ code: 'A', parent: 'B' }, { code: 'B', parent: null }]);
    });

    test('to a table that got no row is refused at the end, with the row that has it', async () => {
        const writer = rowWriter(await database(...SHELVES), 'shop');
        const shelf = row('shelf', 'all');
        await writer.insert(shelf);

        const refused = await writer.complete().catch((error: unknown) => error as RowRefused);

        expect(refused).toBeInstanceOf(RowRefused);
        expect(refused).toMatchObject({ message: 'The table box has no row for the column top_box_id of shelf. Add a row for it first.', row: shelf });
    });

    test('that a check refuses is refused at the end, with the statement', async () => {
        const writer = rowWriter(await database('create table category (id bigint primary key, parent_id bigint references category, constraint ck_parent check (parent_id <> id))'), 'shop');
        await writer.insert(row('category', 'all'));

        await expect(writer.complete()).rejects.toMatchObject({ message: expect.stringContaining('violates check constraint "ck_parent"') as string, statement: expect.stringMatching(/^update /) as string });
        // The row is given up: it does not stand in the way of the next ones.
        await writer.complete();
    });
});

// M6.4-AC-16
describe('A ring of mandatory foreign keys of which one is deferrable', () => {
    test('is inserted in one transaction that checks the key at its end', async () => {
        const target = await database(...LATER);
        const writer = rowWriter(target, 'shop');
        await writer.insert(row('a', 'all'));
        await writer.insert(row('a', 'required'));
        await writer.insert(row('b', 'all', { id: { sql: '5' } }));
        await writer.complete();
        await target.send('rollback');

        expect(await target.query('select * from shop.a order by id desc')).toEqual([{ id: HIGHEST, b_id: 5 }, { id: SECOND, b_id: 5 }]);
        expect(await target.query('select * from shop.b')).toEqual([{ id: 5, a_id: SECOND }]);
        // The next row is inserted on its own again.
        expect(await writer.insert(row('b', 'all', { id: { sql: '6' } }))).toEqual({ id: 6, a_id: SECOND });
    });

    test('goes on after a row that is refused in between', async () => {
        const target = await database(...LATER);
        const writer = rowWriter(target, 'shop');
        await writer.insert(row('a', 'all', { id: { sql: '1' } }));
        await expect(writer.insert(row('b', 'all', { id: { sql: "'x'" } }))).rejects.toThrow(/invalid input syntax/);
        await writer.insert(row('b', 'all', { id: { sql: '5' } }));
        await writer.complete();

        expect(await target.query('select * from shop.a')).toEqual([{ id: 1, b_id: 5 }]);
    });

    test('leaves no row and no open transaction when it cannot be completed', async () => {
        const target = await database(...LATER);
        const writer = rowWriter(target, 'shop');
        await writer.insert(row('a', 'all'));

        await expect(writer.complete()).rejects.toThrow('The table b has no row for the column b_id of a. Add a row for it first.');
        expect(await target.query('select count(*)::int as rows from shop.a')).toEqual([{ rows: 0 }]);
        const notices: string[] = [];
        await target.send('rollback', notice => notices.push(notice));
        expect(notices).toEqual(['there is no transaction in progress']);
    });

    test('is refused at the end when another row points nowhere', async () => {
        const target = await database(...LATER);
        const writer = rowWriter(target, 'shop');
        const first = row('a', 'all');
        await writer.insert(first);
        await writer.insert(row('a', 'all', { b_id: { sql: '99' } }));
        await writer.insert(row('b', 'all', { id: { sql: '5' } }));

        await expect(writer.complete()).rejects.toMatchObject({ message: expect.stringContaining('violates foreign key constraint "fk_a_b"') as string, row: first });
    });
});

// M6.4-AC-18
describe('A ring in which no foreign key can wait', () => {
    test('refuses its first row with the tables and the foreign keys', async () => {
        const writer = rowWriter(await database(...LATER.map(sql => sql.replace(' deferrable', ''))), 'shop');

        await expect(writer.insert(row('a', 'all'))).rejects.toThrow(/^No row of a can be inserted: the tables a, b refer to each other with the foreign keys fk_a_b, fk_b_a, which can neither/);
    });
});

// M7.32-AC-20: a row that a walk of the proof writes between the phases keeps the rules of schema/.
describe('A row of a walk, written with what schema/ wants', () => {
    const BOOK = 'create table book (id bigint primary key, title varchar(20) not null, publisher_id bigint)';
    const PUBLISHER = 'create table publisher (id bigint primary key, name varchar(20) not null)';
    /** schema/ as the reader gives it: here read from a second database that has the foreign key. */
    const wanted = async () => {
        const full = await database(PUBLISHER, BOOK, 'alter table book add constraint fk_book_publisher foreign key (publisher_id) references publisher (id)');
        return new PostgresqlSchemaReader((sql, parameters) => full.query(sql, parameters), { schema: 'shop' }).read();
    };

    test('a foreign key that the database has and whose table has no row: the row of that table is made first, and the row refers to it', async () => {
        const target = await database(PUBLISHER, BOOK, 'alter table book add constraint fk_book_publisher foreign key (publisher_id) references publisher (id)');

        const inserted = await rowWriter(target, 'shop', () => true, await wanted()).insert(row('book', 'all'));

        const publishers = await target.query('select id from shop.publisher');
        expect(publishers).toHaveLength(1);
        expect(inserted.publisher_id).toBe(publishers[0].id);
    });

    test('a foreign key that only schema/ has yet, because a part of the phase finish adds it: the value is a row of the referenced table, not a number that the key would refuse later', async () => {
        const target = await database(PUBLISHER, BOOK);

        const inserted = await rowWriter(target, 'shop', () => true, await wanted()).insert(row('book', 'all'));

        expect(await target.query('select id from shop.publisher')).toEqual([{ id: inserted.publisher_id }]);
        // The key that the phase finish adds finds every row in order.
        await target.send('alter table shop.book add constraint fk_book_publisher foreign key (publisher_id) references shop.publisher (id)');
    });

    test('without schema/ a row is written as before: a table without a row to refer to is refused, with the way out for the author', async () => {
        const target = await database(PUBLISHER, BOOK, 'alter table book add constraint fk_book_publisher foreign key (publisher_id) references publisher (id)');

        await expect(rowWriter(target, 'shop').insert(row('book', 'all'))).rejects.toThrow('The table publisher has no row for the column publisher_id of book. Add a row for it first.');
    });

    test('a key of schema/ whose column or table the database does not have yet is left alone', async () => {
        const target = await database('create table book (id bigint primary key, title varchar(20) not null)');

        expect(await rowWriter(target, 'shop', () => true, await wanted()).insert(row('book', 'all'))).toMatchObject({ title: 'titletitletitletitl1' });

        // The column is there and the table that it will refer to is not: the value is a number, as for a column without a key.
        const withColumn = await database(BOOK);
        expect(typeof (await rowWriter(withColumn, 'shop', () => true, await wanted()).insert(row('book', 'all'))).publisher_id).toBe('number');
    });
});

