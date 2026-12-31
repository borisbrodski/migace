import type { Database } from '@openbrod/migace-core';
import { PGLITE, readModel, rowWriter, type RowRequest } from '@openbrod/migace-postgresql';
import { loadModule } from 'libpg-query';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { testEntries, type TestEntry } from '../../src/make/files.js';
import type { GeneratedSnippet } from '../../src/make/order.js';
import { type CheckQuestion, NoValueForCheck, passingEntries } from '../../src/make/passing-rows.js';

let database: Database;
beforeAll(async () => {
    await loadModule();
    database = await PGLITE.create();
});
afterAll(() => database.close());

const NOBODY: CheckQuestion = async () => undefined;

/** The entries of one snippet, tried on a new schema with these tables. */
async function passing(sql: string, entries: TestEntry[], ask: CheckQuestion = NOBODY, rows: RowRequest[] = []) {
    await database.send(`drop schema if exists shop cascade; create schema shop; set search_path to shop; ${sql}`);
    const model = await readModel(database, 'shop', 'mig_');
    const snippet: GeneratedSnippet = { name: 'book', parts: [], entries };
    const result = await passingEntries([snippet], each => each.entries ?? testEntries(each), rows, model, rowWriter(database, 'shop'), ask);
    return { entries: result.snippets[0].entries, warnings: result.warnings, llm: result.llm };
}

const BOOK = "create table book (id bigint primary key, title varchar(100) not null, format varchar(10) not null constraint ck_book_format check (format in ('PAPER', 'EBOOK')), " +
    'stars integer check (stars between 1 and 5), pages integer constraint ck_book_pages check (pages >= 10))';
const BOTH: TestEntry[] = [{ table: 'book', fill: 'all' }, { table: 'book', fill: 'required' }];

// M6.4-AC-07, M6.4-AC-08
describe('A test row that a check refuses', () => {
    test('gets the value that is read from the check, in the columns that need one; a generated value that passes stays generated', async () => {
        expect(await passing(BOOK, BOTH)).toEqual({
            entries: [
                { table: 'book', fill: 'all', row: [['format', "'PAPER'"], ['pages', '10']] },
                { table: 'book', fill: 'required', row: [['format', "'PAPER'"]] },
            ],
            warnings: [], llm: { rows: 0, values: 0 },
        });
        expect(await database.query('select format, stars, pages from shop.book order by pages')).toEqual([{ format: 'PAPER', stars: 1, pages: 10 }, { format: 'PAPER', stars: null, pages: null }]);
    });

    test('gets a value that all checks of the column allow, not only the one that refused it', async () => {
        const result = await passing('create table shelf (id bigint primary key, floor integer not null constraint ck_a check (floor >= 10) constraint ck_b check (floor in (5, 12)))', [{ table: 'shelf', fill: 'all' }]);

        expect(result.entries).toEqual([{ table: 'shelf', fill: 'all', row: [['floor', '12']] }]);
    });

    test('stays as it is when no check refuses it', async () => {
        const result = await passing('create table shelf (id bigint primary key, floor integer check (floor >= 0))', [{ table: 'shelf', fill: 'all' }]);

        expect(result.entries).toEqual([{ table: 'shelf', fill: 'all' }]);
    });
});

// M6.4-AC-09
describe('A test row with values of an LLM', () => {
    test('keeps them, apart from the one that a check refuses, which the value of the check replaces', async () => {
        expect(await passing(BOOK, [{ table: 'book', fill: 'all', row: [['title', "'Middlemarch'"], ['format', "'Hardcover'"], ['stars', '5']] }])).toEqual({
            entries: [{ table: 'book', fill: 'all', row: [['title', "'Middlemarch'"], ['format', "'PAPER'"], ['stars', '5'], ['pages', '10']] }],
            warnings: [], llm: { rows: 1, values: 2 },
        });
    });

    test('loses them with a warning when PostgreSQL refuses the row for another reason, and then gets the values of the checks', async () => {
        const entries: TestEntry[] = [{ table: 'book', fill: 'all', row: [['title', "'Emma'"], ['format', "'EBOOK'"]] }, { table: 'book', fill: 'required', row: [['title', "'Emma'"], ['format', "'EBOOK'"]] }];

        expect(await passing(`${BOOK}; alter table book add constraint uq_book_title unique (title)`, entries)).toEqual({
            entries: [{ table: 'book', fill: 'all', row: [['title', "'Emma'"], ['format', "'EBOOK'"], ['pages', '10']] }, { table: 'book', fill: 'required', row: [['format', "'PAPER'"]] }],
            warnings: ['the values of the LLM for a row of book (fill: required) in book are not used: duplicate key value violates unique constraint "uq_book_title"'],
            llm: { rows: 1, values: 2 },
        });
    });
});

const CODE = 'create table shelf (id bigint primary key, code varchar(10) not null constraint ck_shelf_code check (upper(code) = code and code <> lower(code)))';

// M6.4-AC-10, M6.4-AC-11
describe('A check that tells no value', () => {
    test('is a question to the author, asked again while the row is refused', async () => {
        const asked: string[] = [];
        const answers = ["'abc'", "'ABC'", "'DEF'"];
        const result = await passing(CODE, [{ table: 'shelf', fill: 'all' }, { table: 'shelf', fill: 'required' }], async (row, check, columns, column) => {
            asked.push(`${row.table} ${row.fill} ${check.name} ${check.expression} [${columns.join(', ')}] ${column}`);
            return answers.shift();
        });

        const question = 'ck_shelf_code ((upper((code)::text) = (code)::text) AND ((code)::text <> lower((code)::text))) [code] code';
        expect(asked).toEqual([`shelf all ${question}`, `shelf all ${question}`, `shelf required ${question}`]);
        expect(result.entries).toEqual([{ table: 'shelf', fill: 'all', row: [['code', "'ABC'"]] }, { table: 'shelf', fill: 'required', row: [['code', "'DEF'"]] }]);
    });

    test('fails when there is nobody to ask, and names the table, the check and the column', async () => {
        const failure = await passing(CODE, [{ table: 'shelf', fill: 'required' }]).catch((error: unknown) => error);

        expect(failure).toBeInstanceOf(NoValueForCheck);
        expect((failure as Error).message).toBe('a test row of shelf (fill: required) does not pass the check ck_shelf_code, ' +
            '((upper((code)::text) = (code)::text) AND ((code)::text <> lower((code)::text))), and there is no value for code');
    });

    test('is asked after a value that was read from the check did not pass either', async () => {
        const asked: string[] = [];
        const result = await passing('create table shelf (id bigint primary key, floor integer not null constraint ck_floor check (floor > 2 and floor % 2 = 0))', [{ table: 'shelf', fill: 'all' }],
            async (_row, _check, _columns, column) => {
                asked.push(column);
                return '4';
            });

        expect(asked).toEqual(['floor']);
        expect(result.entries).toEqual([{ table: 'shelf', fill: 'all', row: [['floor', '4']] }]);
    });
});

// M6.4-AC-13
describe('A check over several columns', () => {
    test('is not read: the author is asked for each of its columns, and the question names them all', async () => {
        const asked: string[] = [];
        const result = await passing('create table loan (id bigint primary key, lent integer not null, back integer not null, constraint ck_loan check (back > lent + 5))',
            [{ table: 'loan', fill: 'all' }], async (_row, check, columns, column) => {
                asked.push(`${check.name} [${columns.join(', ')}] ${column}`);
                return column === 'back' ? '20' : '3';
            });

        expect(asked).toEqual(['ck_loan [back, lent] back', 'ck_loan [back, lent] lent']);
        expect(result.entries).toEqual([{ table: 'loan', fill: 'all', row: [['back', '20'], ['lent', '3']] }]);
    });
});

describe('A check over several columns next to a check of one of them', () => {
    test('is a question too: the value of the other check is not taken for it', async () => {
        const asked: string[] = [];
        await passing('create table loan (id bigint primary key, lent integer not null, back integer not null, constraint ck_a check (back <> lent), constraint ck_b check (back in (2, 1)))',
            [{ table: 'loan', fill: 'all' }], async (_row, check, _columns, column) => {
                asked.push(`${check.name} ${column}`);
                return column === 'back' ? '2' : '3';
            });

        expect(asked).toEqual(['ck_a back', 'ck_a lent']);
    });
});

describe('A row that PostgreSQL refuses for a reason that is no check', () => {
    test('stays as it is: the proof reports it', async () => {
        const result = await passing('create table shop (id bigint primary key); create table shelf (id bigint primary key, shop_id bigint not null references shop)', [{ table: 'shelf', fill: 'all' }]);

        expect(result).toEqual({ entries: [{ table: 'shelf', fill: 'all' }], warnings: [], llm: { rows: 0, values: 0 } });
    });
});

describe('The rows that every table gets first', () => {
    // M6.4-AC-15, M6.4-AC-16
    test.each([['bigint', ''], ['bigint not null', ' deferrable']])('of a ring of foreign keys have their references before the entries are tried: %s', async (type, deferrable) => {
        const result = await passing(`create table shelf (id bigint primary key, top_box_id ${type}); create table box (id bigint primary key, shelf_id bigint not null references shelf);
            alter table shelf add foreign key (top_box_id) references box${deferrable}`, [{ table: 'shelf', fill: 'all' }], NOBODY, [{ table: 'shelf', fill: 'all', values: {} }, { table: 'box', fill: 'all', values: {} }]);
        await database.send('rollback');

        expect(result.entries).toEqual([{ table: 'shelf', fill: 'all' }]);
        expect(await database.query('select count(*)::int as rows, count(top_box_id)::int as set from shop.shelf')).toEqual([{ rows: 2, set: 2 }]);
    });

    test('keep a reference empty that a check refuses', async () => {
        const result = await passing('create table category (id bigint primary key, parent_id bigint references category, constraint ck_parent check (parent_id is null))', [{ table: 'category', fill: 'required' }],
            NOBODY, [{ table: 'category', fill: 'all', values: {} }]);

        expect(result.entries).toEqual([{ table: 'category', fill: 'required' }]);
    });

    const SHOP = "create table shop (id bigint primary key, kind varchar(10) not null check (kind in ('CITY', 'WEB'))); create table shelf (id bigint primary key, shop_id bigint not null references shop)";

    test('pass their checks too, so that a foreign key of an entry finds a row', async () => {
        const result = await passing(SHOP, [{ table: 'shelf', fill: 'all' }], NOBODY, [{ table: 'shop', fill: 'all', values: {} }]);

        expect(result.entries).toEqual([{ table: 'shelf', fill: 'all' }]);
        expect(await database.query('select s.kind from shop.shelf f join shop.shop s on s.id = f.shop_id')).toEqual([{ kind: 'CITY' }]);
    });

    test('are left out when no value passes their check; nobody is asked for them', async () => {
        const result = await passing(CODE, [], async () => {
            throw new Error('asked');
        }, [{ table: 'shelf', fill: 'all', values: {} }]);

        expect(result.entries).toEqual([]);
        expect(await database.query('select count(*)::int as rows from shop.shelf')).toEqual([{ rows: 0 }]);
    });
});

// M7.28-AC-05
describe('Test rows that point to a row with a name', () => {
    const TABLES = 'create table customer (id bigint primary key, name varchar(100) not null); '
        + "create table customer_profile (customer_id bigint primary key references customer, level varchar(10) not null constraint ck_level check (level in ('NEW', 'GOLD')))";
    const ENTRIES: TestEntry[] = [
        { table: 'customer', fill: 'all', as: 'customer_1' },
        { table: 'customer_profile', fill: 'all', refers: [['customer_id', 'customer_1', 'id']] },
        { table: 'customer', fill: 'required', as: 'customer_2' },
        { table: 'customer_profile', fill: 'required', refers: [['customer_id', 'customer_2', 'id']] },
    ];

    test('are inserted with it, each for its own row, and keep the name and the reference beside the value that a check needed', async () => {
        const result = await passing(TABLES, ENTRIES);

        expect(result.entries).toEqual([
            ENTRIES[0], { ...ENTRIES[1], row: [['level', "'NEW'"]] }, ENTRIES[2], { ...ENTRIES[3], row: [['level', "'NEW'"]] },
        ]);
        expect(await database.query('select count(*)::integer as profiles, count(distinct p.customer_id)::integer as customers from shop.customer_profile p join shop.customer c on c.id = p.customer_id')).toEqual([{ profiles: 2, customers: 2 }]);
    });

    test('point to the row that they name, not to the row that happens to be first', async () => {
        const tables = 'create table customer (id bigint primary key, name varchar(100) not null, mail varchar(100)); create table customer_profile (customer_id bigint primary key references customer, about varchar(100))';

        await passing(tables, [
            { table: 'customer', fill: 'all', as: 'with_mail' },
            { table: 'customer', fill: 'required', as: 'without_mail' },
            { table: 'customer_profile', fill: 'all', refers: [['customer_id', 'without_mail', 'id']] },
            { table: 'customer_profile', fill: 'required', refers: [['customer_id', 'with_mail', 'id']] },
        ]);

        expect(await database.query('select p.about is not null as full_profile, c.mail is not null as with_mail from shop.customer_profile p join shop.customer c on c.id = p.customer_id order by 1 desc'))
            .toEqual([{ full_profile: true, with_mail: false }, { full_profile: false, with_mail: true }]);
    });

    test('without them the second row of such a table is refused: both take the first row of the parent', async () => {
        const rows: RowRequest[] = [{ table: 'customer', fill: 'all', values: {} }];
        const result = await passing(TABLES, [{ table: 'customer_profile', fill: 'all', row: [['level', "'GOLD'"]] }, { table: 'customer_profile', fill: 'required', row: [['level', "'GOLD'"]] }], NOBODY, rows);

        expect(result.warnings).toEqual([expect.stringContaining('duplicate key value violates unique constraint "customer_profile_pkey"')]);
    });
});

