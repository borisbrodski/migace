import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { QUESTION_FUNCTIONS } from '@openbrod/migace-postgresql';
import { expression } from '../../generators/postgresql/expressions.js';
import { isWhenEntry } from '../../src/generated/ast.js';
import { createMigql, lines } from '../support.js';

const { parse } = createMigql();
const database = new PGlite();

/** The schema of the run is shop. The schema other, in the search path behind it, has relations of the same names, with other columns and rows. */
beforeAll(async () => {
    await database.exec(`
        create schema shop;
        create schema other;
        create table shop.book (id bigint primary key, isbn varchar(20), title character varying(200) not null, price numeric(10, 2),
            pages int, published timestamp(3), constraint book_price_positive check (price > 0));
        create type shop.book_state as enum ('new', 'sold');
        alter table shop.book add column state shop.book_state;
        create table shop.review (id bigint primary key);
        create sequence shop.book_seq;
        create table other.review (id bigint primary key, note text not null);
        insert into other.review values (1, 'x');
        create table other.orders (id bigint);
        insert into other.orders values (1);
        create sequence other.order_seq;
        create table other.book (id bigint, isbn varchar(20) not null, constraint other_check check (id > 0));
        -- A run puts the schemas of extra_schemas behind the schema of the run.
        set search_path = shop, other;
    `);
    // The functions of the script that the questions call, as a run creates them.
    for (const definition of QUESTION_FUNCTIONS) {
        await database.exec(definition);
    }
});

afterAll(() => database.close());

/** The answer of a question of MigQL in the schema of the run. */
async function answer(question: string): Promise<boolean> {
    const document = await parse(lines('migration: 20260302-0900-x', `when: ${question}`));
    expect(document).toHaveNoErrors();
    const sql = expression(document.parseResult.value.entries.filter(isWhenEntry)[0].condition);
    const { rows } = await database.query<{ answer: boolean }>(`select (${sql}) as answer`);
    return rows[0].answer;
}

// M4.8-AC-17, M4.8-AC-18
describe('The questions of the part API in the schema of the run', () => {
    test.each([
        ['table book exists', true],
        ['table orders exists', false],
        ['column book.isbn exists', true],
        ['column review.note exists', false],
        ['index book_pkey exists', true],
        ['constraint book.book_price_positive exists', true],
        ['constraint book.other_check exists', false],
        ['sequence book_seq exists', true],
        ['sequence order_seq exists', false],
        ['column book.isbn is nullable', true],
        ['column book.isbn is not nullable', false],
        ['column book.title is not nullable', true],
        ['table review has rows', false],
        ['not table review has rows', true],
    ])('%s is %s, whatever the schema other has', async (question, expected) => {
        expect(await answer(question)).toBe(expected);
    });

    test('table … has rows is true when the table of the run has a row', async () => {
        await database.exec('insert into shop.review values (1)');

        expect(await answer('table review has rows')).toBe(true);

        await database.exec('delete from shop.review');
    });
});

// M4.8-AC-19
describe('has type', () => {
    test.each([
        ['column book.isbn has type varchar(20)', true],
        ['column book.isbn has type character varying(20)', true],
        ['column book.isbn has type VARCHAR(20)', true],
        ['column book.isbn has type varchar(21)', false],
        ['column book.isbn has type text', false],
        ['column book.title has type varchar(200)', true],
        ['column book.price has type numeric(10, 2)', true],
        ['column book.price has type decimal(10, 2)', true],
        ['column book.price has type numeric(10, 3)', false],
        ['column book.price has type numeric', false],
        ['column book.pages has type int', true],
        ['column book.pages has type integer', true],
        ['column book.pages has type int4', true],
        ['column book.pages has type bigint', false],
        ['column book.id has type bigint', true],
        ['column book.published has type timestamp(3)', true],
        ['column book.published has type timestamp(3) without time zone', true],
        ['column book.published has type timestamp', false],
        ['column book.state has type book_state', true],
        ['column book.state has type "book_state"', true],
        ['column book.state has type text', false],
    ])('%s is %s', async (question, expected) => {
        expect(await answer(question)).toBe(expected);
    });
});

// M4.8-AC-20
describe('A question about a table or a column that does not exist', () => {
    test.each([
        'column orders.id exists', 'column orders.id is nullable', 'column orders.id is not nullable', 'column orders.id has type bigint',
        'column book.missing is nullable', 'column book.missing is not nullable', 'column book.missing has type bigint',
        'table orders has rows', 'constraint orders.other_check exists',
    ])('%s is false, and no error', async question => {
        expect(await answer(question)).toBe(false);
    });
});
