import { afterEach, describe, expect, test } from 'vitest';
import type { Database, PlanTestRow } from '@migace/core';
import { PGLITE } from '../src/pglite-database.js';
import { computedColumns, RowRefused, rowWriter } from '../src/test-rows.js';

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
            id: 9223372036854775807n, name: 'Maria', mail: 'mailmailmailmailmail', loyalty: 'loyaltyloyaltyloyaltyloyaltylo', active: true,
            born: new Date('2000-01-01T00:00:00.000Z'), seen: new Date(2000, 0, 1), changed: new Date('2000-01-01T00:00:00.000Z'), at: '00:00:00',
            ref: '00000000-0000-4000-8000-000000000001', data: {}, picture: new Uint8Array([0]), tags: ['tagstagstagstagstagstagstagsta'], score: '1.00', rate: 1,
        });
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
    test('has a value in the mandatory columns only, of one character; every other column is empty', async () => {
        const target = await database(CUSTOMER);

        const inserted = await rowWriter(target, 'shop').insert(row('customer', 'required'));

        expect(inserted).toEqual({
            id: 9223372036854775807n, name: 'n', mail: null, loyalty: null, active: false, born: null, seen: null, changed: null, at: null,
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
