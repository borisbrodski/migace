import { describe, expect, test } from 'vitest';
import { expressionProblem, statementProblem } from '../src/expression-check.js';

// M6.1-AC-21: the value for the rows that exist is a MigQL expression.
describe('The check of an expression', () => {
    test.each([["'BRONZE'"], ['0'], ['current_timestamp'], ["upper('a') || 'b'"], ['-1.5'], ['null'], ["date '2026-01-01'"]])('%s is one', async text => {
        expect(await expressionProblem(text)).toBeUndefined();
    });

    test.each([
        ["'BRONZE", 'Unexpected character'],
        ['1 +', 'Expected'],
        ['1 2', 'complete before'],
        ['?', 'todo'],
        ['1; drop table customer', ''],
        ['1\n      do: delete from customer', 'one line'],
    ])('%s is none, with the message of the parser', async (text, part) => {
        const problem = await expressionProblem(text);

        expect(problem).toBeDefined();
        expect(problem).toContain(part);
    });
});

describe('The check of a statement', () => {
    test.each([
        ['alter table customer add column phone varchar(30)'],
        ["alter table book add column visible boolean not null default true"],
        ['create table wishlist (\n  id bigint not null,\n  constraint wishlist_pkey primary key (id)\n)'],
        ['create index concurrently ix_review_book on review (book_id)'],
        ['alter table "Wish" add column "where" integer'],
        ['alter table customer add column kind customer_kind'],
    ])('%s is one', async text => {
        expect(await statementProblem(text)).toBeUndefined();
    });

    test.each([
        ['alter table book add column listed_at timestamp default now()', 'Unknown function "now"'],
        ['alter table customer add column where integer', 'keyword'],
        ['create index ix_book on book (lower(author))', ''],
        ['drop table a; drop table b', ''],
        ['', ''],
    ])('%s is none, with the message of the parser', async (text, part) => {
        const problem = await statementProblem(text);

        expect(problem).toBeDefined();
        expect(problem).toContain(part);
    });
});
