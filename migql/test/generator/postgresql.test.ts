import { parseSync, loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { generatePart } from '../../generators/postgresql/index.js';
import { partsOf } from '../../src/model/snippet.js';
import { createMigql, lines } from '../support.js';

const { parse, clear } = createMigql();

beforeAll(() => loadModule());

/** The PostgreSQL text of a part whose body is given. */
async function generated(...body: string[]): Promise<string> {
    const document = await parse(lines('migration: 20260302-0900-x', 'parts:', '  - p:', ...body.map(line => '      ' + line)));
    expect(document).toHaveNoErrors();
    return generatePart(partsOf(document.parseResult.value)[0]);
}

async function statement(...text: string[]): Promise<string> {
    return generated('do: |', ...text.map(line => '  ' + line));
}

describe('PostgreSQL: schema statements', () => {
    test.each([
        ['alter table customer add column loyalty_level varchar(10)', 'alter table customer add column loyalty_level varchar(10);'],
        ['alter table orders drop column status', 'alter table orders drop column status;'],
        ['alter table customer alter column loyalty_level drop not null', 'alter table customer alter column loyalty_level drop not null;'],
        ['alter table orders alter column total_cents set data type bigint', 'alter table orders alter column total_cents type bigint;'],
        // M7.39-AC-13: mig make and the manual ask for the conversion "with using".
        ['alter table orders alter column total_cents type bigint using total_cents * 100', 'alter table orders alter column total_cents type bigint using total_cents * 100;'],
        ['alter table orders alter column note set data type integer using cast(trim(note) as integer)', 'alter table orders alter column note type integer using cast(trim(note) as integer);'],
        ["alter table orders alter column paid type boolean using case when paid = 'Y' then true else false end", "alter table orders alter column paid type boolean using case when paid = 'Y' then true else false end;"],
        ['alter table orders alter column "using" type text using "using" || status', 'alter table orders alter column "using" type text using "using" || status;'],
        ['alter table orders alter column total_cents type bigint', 'alter table orders alter column total_cents type bigint;'],
        ["alter table customer alter column loyalty_level set default 'BRONZE'", "alter table customer alter column loyalty_level set default 'BRONZE';"],
        ['alter table customer alter column loyalty_level drop default', 'alter table customer alter column loyalty_level drop default;'],
        ['alter table book add constraint ck_book_price check (price_cents >= 0)', 'alter table book add constraint ck_book_price check (price_cents >= 0);'],
        ['alter table t add constraint uq unique (a, b)', 'alter table t add constraint uq unique (a, b);'],
        ['alter table t add constraint pk primary key (id)', 'alter table t add constraint pk primary key (id);'],
        ['create index ix_review_book on review (book_id)', 'create index ix_review_book on review (book_id);'],
        ['create unique index ux on customer (mail, name)', 'create unique index ux on customer (mail, name);'],
        ['alter table review add foreign key (book_id) references book', 'alter table review add foreign key (book_id) references book;'],
        // M3.2-AC-01, M3.2-AC-02
        ['alter table customer rename column mail to email', 'alter table customer rename column mail to email;'],
        ['alter table customer alter column loyalty_level set not null', 'alter table customer alter column loyalty_level set not null;'],
        ['alter table review add constraint fk_review_book foreign key (book_id) references book (id)',
            'alter table review add constraint fk_review_book foreign key (book_id) references book (id);'],
        ['drop table order_status_legacy', 'drop table order_status_legacy;'],
    ])('%s', async (source, sql) => {
        expect(await statement(source)).toBe(sql);
    });

    test('create table puts every column and constraint on a line of its own', async () => {
        expect(await statement(
            'create table review (id bigint not null primary key, book_id bigint not null references book (id),',
            '  stars integer not null check (stars between 1 and 5), code varchar(20) unique,',
            '  primary key (id), constraint uq_review unique (book_id, stars))',
        )).toBe([
            'create table review (',
            '    id bigint not null primary key,',
            '    book_id bigint not null references book (id),',
            '    stars integer not null check (stars between 1 and 5),',
            '    code varchar(20) unique,',
            '    primary key (id),',
            '    constraint uq_review unique (book_id, stars)',
            ');',
        ].join('\n'));
    });
});

describe('PostgreSQL: statements that change rows', () => {
    test.each([
        ["update customer set loyalty_level = 'BRONZE'", "update customer set loyalty_level = 'BRONZE';"],
        ['update orders o set a = 1, b = o.c where o.status_id is null', 'update orders o set a = 1, b = o.c where o.status_id is null;'],
        ['delete from order_item where quantity = 0', 'delete from order_item where quantity = 0;'],
        ['delete from review r', 'delete from review r;'],
        ["insert into order_status (id, code) values (1, 'OPEN')", "insert into order_status (id, code) values (1, 'OPEN');"],
        ['insert into book_copy (id, title) select b.id, b.title from book b where b.stock > 0',
            'insert into book_copy (id, title) select b.id, b.title from book b where b.stock > 0;'],
    ])('%s', async (source, sql) => {
        expect(await statement(source)).toBe(sql);
    });
});

describe('PostgreSQL: expressions', () => {
    test.each([
        ["'it''s'", "'it''s'"],
        ['4.25 + 2', '4.25 + 2'],
        ["date '2026-01-31'", "date '2026-01-31'"],
        ['null', 'null'],
        ['true and not false', 'true and not false'],
        ['-(a + b) * c / d - e', '-(a + b) * c / d - e'],
        ["name || ' (old)'", "name || ' (old)'"],
        ['a <> 1 or b <= 2 and c >= 3', 'a <> 1 or b <= 2 and c >= 3'],
        ['a IS NOT NULL', 'a is not null'],
        ["a not in ('x', 'y')", "a not in ('x', 'y')"],
        ['a in (select id from t)', 'a in (select id from t)'],
        ['a not between 1 and 5', 'a not between 1 and 5'],
        ["a like 'x%'", "a like 'x%'"],
        ["case when stock = 0 then 'OUT' else 'OK' end", "case when stock = 0 then 'OUT' else 'OK' end"],
        ["case status when 'A' then 1 end", "case status when 'A' then 1 end"],
        ['cast(created_at as date)', 'cast(created_at as date)'],
        ['upper(trim(o.status))', 'upper(trim(o.status))'],
        ['count(*)', 'count(*)'],
        ["(select s.id from order_status s where s.code = 'X')", "(select s.id from order_status s where s.code = 'X')"],
        ['not exists (select 1 from orders)', 'not exists (select 1 from orders)'],
    ])('%s', async (source, sql) => {
        expect(await statement(`update t set c = ${source}`)).toBe(`update t set c = ${sql};`);
    });

    // M3-AC-08
    test('next value for a sequence is a call of nextval', async () => {
        expect(await statement('update t set c = next value for bookshop_seq')).toBe("update t set c = nextval('bookshop_seq');");
    });

    // M6.4-AC-01, M6.4-AC-02, M6.4-AC-03
    test('current_date and current_timestamp are the date and the time of now, in any case of letters; in quotes they are names of columns', async () => {
        expect(await statement('update orders set ship_by = current_date + days(7), created_at = CURRENT_TIMESTAMP where ship_by < Current_Date'))
            .toBe('update orders set ship_by = current_date + make_interval(days => 7), created_at = current_timestamp where ship_by < current_date;');
        expect(await statement('update orders set "current_date" = current_date where orders."current_timestamp" is null'))
            .toBe('update orders set "current_date" = current_date where orders."current_timestamp" is null;');
        expect(await statement('alter table book add column listed_at timestamp default current_timestamp'))
            .toBe('alter table book add column listed_at timestamp default current_timestamp;');
        expect(await statement("insert into orders (id, created_at, ship_by) values (1, current_timestamp, current_date)"))
            .toBe('insert into orders (id, created_at, ship_by) values (1, current_timestamp, current_date);');
    });

    // M7.7-AC-10
    test.each([
        ['substr(b, 1, 2)', 'substr(b, 1, 2)'], ['char_length(b)', 'char_length(b)'], ['len(b)', 'length(b)'], ['nvl(b, 0)', 'coalesce(b, 0)'], ['ifnull(b, 0)', 'coalesce(b, 0)'],
        ['ucase(b)', 'upper(b)'], ['lcase(b)', 'lower(b)'], ['SUBSTR(b, 1, 2)', 'substr(b, 1, 2)'], ['Char_Length(b)', 'char_length(b)'], ['NVL(b, 0)', 'coalesce(b, 0)'],
    ])('an alias generates the function of PostgreSQL that is nearest to its name: %s gives %s', async (written, generated) => {
        expect(await statement(`update t set a = ${written}`)).toBe(`update t set a = ${generated};`);
    });

    test('days is an interval', async () => {
        expect(await statement('update t set c = cast(created_at as date) + days(3)'))
            .toBe('update t set c = cast(created_at as date) + make_interval(days => 3);');
    });
});

// M1-AC-23, M3-AC-10
describe('PostgreSQL: insert in YAML form', () => {
    test('values give the same statement as the insert in SQL form', async () => {
        const yamlForm = await generated(
            'insert:', '  into: order_status', '  values:', '    id:    next value for bookshop_seq', "    code:  'UNKNOWN'", "    label: 'Unknown'",
        );
        const sqlForm = await statement(
            'insert into order_status (id, code, label)', "values (next value for bookshop_seq, 'UNKNOWN', 'Unknown')",
        );

        expect(yamlForm).toBe(sqlForm);
        expect(yamlForm).toBe("insert into order_status (id, code, label) values (nextval('bookshop_seq'), 'UNKNOWN', 'Unknown');");
    });

    test('rows give one statement with a line per row', async () => {
        expect(await generated(
            'insert:', '  into: order_status', '  rows:', "    - { id: 1, code: 'OPEN' }", "    - { id: 2, code: 'PAID' }",
        )).toBe([
            'insert into order_status (id, code) values',
            "    (1, 'OPEN'),",
            "    (2, 'PAID');",
        ].join('\n'));
    });
});

describe('PostgreSQL: other operations', () => {
    test('native SQL for PostgreSQL is used as it is', async () => {
        expect(await generated('native:', '  postgresql: |', '    create index ix_book_title_lower on book', '      (lower(title))'))
            .toBe('create index ix_book_title_lower on book\n  (lower(title));');
    });

    // M3-AC-12
    test('a native part without an entry for PostgreSQL is an error', async () => {
        await expect(generated('native:', '  oracle: select 1 from dual')).rejects.toThrow(
            'The part "p" has native SQL for oracle, but none for postgresql.');
    });
});

// M3.1-AC-10, M3-AC-03
describe('PostgreSQL: names', () => {
    test.each([
        ['update customer set loyalty_level = 1', 'update customer set loyalty_level = 1;'],
        ['update Customer set Loyalty_Level = 1', 'update "Customer" set "Loyalty_Level" = 1;'],
        ['update CUSTOMER set LEVEL = 1', 'update "CUSTOMER" set "LEVEL" = 1;'],
        ['update "customer" set "loyalty_level" = 1', 'update customer set loyalty_level = 1;'],
        ['update "Customer" set "Loyalty Level" = "Customer"."Old" where "naïve" = 1',
            'update "Customer" set "Loyalty Level" = "Customer"."Old" where "naïve" = 1;'],
        ['update "order" o set "index" = "table"."column", "user" = 1', 'update "order" o set index = "table"."column", "user" = 1;'],
        ['update t set value = key + date + type + data + next + required + finish', 'update t set value = key + date + type + data + next + required + finish;'],
        ['update update set table = column + index where create is null', 'update update set "table" = "column" + index where "create" is null;'],
        ['create index "Ix" on "order" ("index", id)', 'create index "Ix" on "order" (index, id);'],
        ['update t set c = next value for "Bookshop_Seq"', `update t set c = nextval('"Bookshop_Seq"');`],
        ['update t set c = next value for Bookshop_Seq', `update t set c = nextval('"Bookshop_Seq"');`],
        ['update t set c = next value for bookshop_seq', "update t set c = nextval('bookshop_seq');"],
        // M3.1-AC-03
        ["update customer C set name = 'x' where C.id = 1", `update customer "C" set name = 'x' where "C".id = 1;`],
        ['delete from review R where exists (select 1 from book B where B.id = R.book_id)',
            'delete from review "R" where exists (select 1 from book "B" where "B".id = "R".book_id);'],
    ])('%s', async (source, sql) => {
        expect(await statement(source)).toBe(sql);
    });

    // M3.1-AC-04
    test('keywords and functions are not case-sensitive, names are', async () => {
        expect(await statement('ALTER TABLE customer ADD COLUMN x INTEGER NOT NULL DEFAULT 0')).toBe('alter table customer add column x integer not null default 0;');
        await clear();
        expect(await statement('UPDATE t SET c = UPPER(Trim(Name)) WHERE Coalesce(c, 1) IS NULL')).toBe('update t set c = upper(trim("Name")) where coalesce(c, 1) is null;');
    });
});

// M3.1-AC-08, M3.1-AC-09
describe('PostgreSQL: types', () => {
    test.each([
        ['VARCHAR(20)', 'varchar(20)'],
        ['Integer', 'integer'],
        ['bigint', 'bigint'],
        ['NUMERIC(12, 2)', 'numeric(12, 2)'],
        ['Timestamp', 'timestamp'],
        ['loyalty_level', 'loyalty_level'],
        ['Loyalty_Level', '"Loyalty_Level"'],
        ['"Loyalty Level"', '"Loyalty Level"'],
        ['"varchar"', 'varchar'],
        // Found by the tester on 1 January 2027: in quotes this is the type of one byte of PostgreSQL's catalogs, and without them character(1).
        ['"char"', '"char"'],
    ])('the type %s is generated as %s', async (type, generated) => {
        expect(await statement(`alter table customer add column c ${type}`)).toBe(`alter table customer add column c ${generated};`);
    });

    test('a cast uses the same rule', async () => {
        expect(await statement('update t set c = cast(a as DATE), d = cast(b as Mood)')).toBe('update t set c = cast(a as date), d = cast(b as "Mood");');
    });
});

// M3.1-AC-11
describe('PostgreSQL: names in texts and in queries of the catalog', () => {
    test('column-set-not-null names its helper constraint with the exact names', async () => {
        expect(await generated('column-set-not-null: { table: "Orders", column: "Due Date" }')).toBe([
            '-- step 1 of 4',
            '-- undo: alter table "Orders" drop constraint if exists "Orders_Due Date_not_null"',
            'alter table "Orders" add constraint "Orders_Due Date_not_null" check ("Due Date" is not null) not valid;',
            '-- step 2 of 4',
            'alter table "Orders" validate constraint "Orders_Due Date_not_null";',
            '-- step 3 of 4',
            'alter table "Orders" alter column "Due Date" set not null;',
            '-- step 4 of 4',
            'alter table "Orders" drop constraint "Orders_Due Date_not_null";',
        ].join('\n'));
    });

    test('column-ensure looks for the exact names', async () => {
        const sql = await generated('column-ensure: { table: Orders, column: DueDate, type: Mood }');

        expect(sql).toContain(`    where a.attrelid = '"Orders"'::regclass and a.attname = 'DueDate' and a.attnum > 0 and not a.attisdropped;`);
        expect(sql).toContain('        alter table "Orders" add column "DueDate" "Mood";');
        expect(sql).toContain(`    elsif existing.atttypid = '"Mood"'::regtype and existing.atttypmod = -1 then`);
        expect(sql).toContain(`raise exception 'column-ensure Orders.DueDate "Mood": the column exists as %. It can neither be kept nor widened.', existing.type;`);
    });
});

// M3.1-AC-12
describe('PostgreSQL: hostile names', () => {
    const HOSTILE = ["x'; drop table customer; --", 'x; drop table customer', '-- drop table customer', 'back\\slash', "a'b\\'c", '$ensure$; drop table customer; --', '100% %s'];

    test.each(HOSTILE)('the name %s cannot end an identifier and start a new statement', async hostile => {
        const sql = await statement(`update "${hostile}" set "${hostile}" = next value for "${hostile}" where "${hostile}"."${hostile}" = 1`);

        const parsed = parseSync(sql);
        expect(parsed.stmts).toHaveLength(1);
        expect(Object.keys(parsed.stmts![0].stmt!)).toEqual(['UpdateStmt']);
    });

    test.each(HOSTILE)('the name %s cannot leave the code of column-ensure', async hostile => {
        const sql = await generated('column-ensure:', `  table: "${hostile}"`, `  column: "${hostile}"`, `  type: "${hostile}"`);

        const parsed = parseSync(sql);
        expect(parsed.stmts).toHaveLength(1);
        expect(Object.keys(parsed.stmts![0].stmt!)).toEqual(['DoStmt']);
    });

    test.each(HOSTILE)('the name %s cannot leave the steps of column-set-not-null', async hostile => {
        const sql = await generated('column-set-not-null:', `  table: "${hostile}"`, `  column: "${hostile}"`);

        expect(parseSync(sql).stmts!.map(each => Object.keys(each.stmt!)[0])).toEqual(['AlterTableStmt', 'AlterTableStmt', 'AlterTableStmt', 'AlterTableStmt']);
    });
});

// M4.8-AC-22, M5.5-AC-14: table … has rows asks a function of the script, without the XML functions of PostgreSQL
describe('PostgreSQL: the conditions of a part', () => {
    test('stand as comment lines in front of its statements, so that the catalogue shows the SQL of a question', async () => {
        expect(await generated('when: table review has rows', 'verify-before: column book.isbn is nullable', 'verify-after:',
            '  - none: book.isbn is null', 'do: update book set isbn = \'\' where isbn is null')).toBe([
            "-- when: pg_temp.migace_has_rows('review')",
            '-- verify-before: exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace ' +
                "where n.nspname = current_schema() and c.relname = 'book' and a.attname = 'isbn' and a.attnum > 0 and not a.attisdropped and not a.attnotnull)",
            '-- verify-after: not exists (select 1 from book where (book.isbn is null))',
            "update book set isbn = '' where isbn is null;",
        ].join('\n'));
    });
});

// M3-AC-04
describe('PostgreSQL: text literals', () => {
    test('a quote inside a text is doubled', async () => {
        expect(await statement("update customer set name = 'O''Brien'")).toBe("update customer set name = 'O''Brien';");
    });

    test('a value cannot end the literal and start a new statement', async () => {
        const hostile = "x''; drop table customer; --";
        const sql = await statement(`update customer set name = '${hostile}', note = '\\'' or 1=1 --'`);

        expect(sql).toBe("update customer set name = 'x''; drop table customer; --', note = '\\'' or 1=1 --';");
        const parsed = parseSync(sql);
        expect(parsed.stmts).toHaveLength(1);
        expect(Object.keys(parsed.stmts![0].stmt!)).toEqual(['UpdateStmt']);
    });

    test('a text in YAML form is written as a literal too', async () => {
        const sql = await generated('insert:', '  into: customer', '  rows:', "    - { name: 'x''); drop table customer; --' }");

        expect(sql).toBe("insert into customer (name) values ('x''); drop table customer; --');");
        expect(parseSync(sql).stmts).toHaveLength(1);
    });
});

// M3-AC-05
describe('PostgreSQL: formatting of the snippet', () => {
    test('the same statement gives the same text, however it is written', async () => {
        const oneLine = await statement("update orders o set status_id = (select s.id from order_status s where s.code = upper(trim(o.status))) where o.status_id is null");
        await clear();
        const formatted = await statement(
            'UPDATE   orders o', '  SET status_id = ( SELECT s.id   FROM order_status s -- look it up',
            '                     WHERE s.code = UPPER( TRIM( o.status ) ) )', '', 'WHERE  o.status_id   IS NULL');

        expect(formatted).toBe(oneLine);
    });
});

// M3-AC-11
describe('PostgreSQL: upsert', () => {
    test('is one statement that inserts missing rows and updates existing ones by the key', async () => {
        expect(await generated(
            'upsert:', '  into: order_status', '  key: code', '  rows:', "    - { id: 1, code: 'OPEN', label: 'Open' }", "    - { id: 2, code: 'PAID', label: 'Paid' }",
        )).toBe([
            'insert into order_status (id, code, label) values',
            "    (1, 'OPEN', 'Open'),",
            "    (2, 'PAID', 'Paid')",
            'on conflict (code) do update set id = excluded.id, label = excluded.label;',
        ].join('\n'));
    });

    test('a key of several columns', async () => {
        expect(await generated(
            'upsert:', '  into: book_price', '  key: [book_id, currency]', '  rows:', "    - { book_id: 1, currency: 'EUR', price_cents: 990 }",
        )).toBe("insert into book_price (book_id, currency, price_cents) values (1, 'EUR', 990)\non conflict (book_id, currency) do update set price_cents = excluded.price_cents;");
    });

    test('rows that hold nothing but the key change nothing where the row exists', async () => {
        expect(await generated('upsert:', '  into: tag', '  key: name', '  rows:', "    - { name: 'new' }"))
            .toBe("insert into tag (name) values ('new')\non conflict (name) do nothing;");
    });

    test('every row needs the same columns', async () => {
        await expect(generated('upsert:', '  into: tag', '  key: name', '  rows:', "    - { name: 'a', label: 'A' }", "    - { name: 'b' }"))
            .rejects.toThrow('The rows of the part "p" have different columns. Every row of an upsert or an insert gives the same columns.');
    });
});

// M3.2-AC-14, M3.2-AC-15
describe('PostgreSQL: actions', () => {
    // M3-AC-13, M3-AC-16
    test('column-set-not-null is four steps', async () => {
        expect(await generated('column-set-not-null: { table: customer, column: loyalty_level }')).toBe([
            '-- step 1 of 4',
            // M7.28-AC-01: a part that starts again takes away what its first step added.
            '-- undo: alter table customer drop constraint if exists customer_loyalty_level_not_null',
            'alter table customer add constraint customer_loyalty_level_not_null check (loyalty_level is not null) not valid;',
            '-- step 2 of 4',
            'alter table customer validate constraint customer_loyalty_level_not_null;',
            '-- step 3 of 4',
            'alter table customer alter column loyalty_level set not null;',
            '-- step 4 of 4',
            'alter table customer drop constraint customer_loyalty_level_not_null;',
        ].join('\n'));
    });

    // M3-AC-14
    test('constraint-add-foreign-key is two steps', async () => {
        expect(await generated('constraint-add-foreign-key: { name: fk_review_book, table: review, columns: book_id, references: book, referenced-columns: id }')).toBe([
            '-- step 1 of 2',
            // M7.28-AC-01: a constraint that was added and never validated goes before a part that starts again adds its own.
            '-- undo: alter table review drop constraint if exists fk_review_book',
            // Before version 18 PostgreSQL takes no "not valid" for a foreign key of a partitioned table: the step asks the database.
            'do $migace$',
            'begin',
            "    if current_setting('server_version_num')::integer < 180000",
            "            and exists (select 1 from pg_class c where c.oid = to_regclass('review') and c.relkind = 'p') then",
            '        alter table review add constraint fk_review_book foreign key (book_id) references book (id);',
            '    else',
            '        alter table review add constraint fk_review_book foreign key (book_id) references book (id) not valid;',
            '    end if;',
            'end',
            '$migace$;',
            '-- step 2 of 2',
            'alter table review validate constraint fk_review_book;',
        ].join('\n'));
    });

    test('constraint-add-foreign-key with several columns and without the columns of the other table', async () => {
        expect(await generated('constraint-add-foreign-key:', '  name: fk', '  table: book_price', '  columns: [book_id, currency]', '  references: book_edition')).toBe([
            '-- step 1 of 2',
            '-- undo: alter table book_price drop constraint if exists fk',
            'do $migace$',
            'begin',
            "    if current_setting('server_version_num')::integer < 180000",
            "            and exists (select 1 from pg_class c where c.oid = to_regclass('book_price') and c.relkind = 'p') then",
            '        alter table book_price add constraint fk foreign key (book_id, currency) references book_edition;',
            '    else',
            '        alter table book_price add constraint fk foreign key (book_id, currency) references book_edition not valid;',
            '    end if;',
            'end',
            '$migace$;',
            '-- step 2 of 2',
            'alter table book_price validate constraint fk;',
        ].join('\n'));
    });

    test('constraint-add-check is two steps', async () => {
        expect(await generated('constraint-add-check:', '  name: ck_book_price', '  table: book', '  check: price_cents >= 0')).toBe([
            '-- step 1 of 2',
            '-- undo: alter table book drop constraint if exists ck_book_price',
            'alter table book add constraint ck_book_price check (price_cents >= 0) not valid;',
            '-- step 2 of 2',
            'alter table book validate constraint ck_book_price;',
        ].join('\n'));
    });

    test('column-rename is a plain rename', async () => {
        expect(await generated('column-rename: { table: customer, from: mail, to: email }')).toBe('alter table customer rename column mail to email;');
    });

    // M3.2-AC-07
    test('the form on one line and the block form give the same statements', async () => {
        const oneLine = await generated('column-ensure: { table: orders, column: note, type: varchar(500) }');
        await clear();
        const block = await generated('column-ensure:', '  table: orders', '  column: note', '  type: varchar(500)');

        expect(block).toBe(oneLine);
    });

    test('column-ensure is code that decides on the database', async () => {
        expect(await generated('column-ensure: { table: orders, column: note, type: varchar(500) }')).toBe(`do $ensure$
declare
    existing record;
begin
    select a.atttypid, a.atttypmod, format_type(a.atttypid, a.atttypmod) as type into existing
    from pg_attribute a
    where a.attrelid = 'orders'::regclass and a.attname = 'note' and a.attnum > 0 and not a.attisdropped;
    if not found then
        alter table orders add column note varchar(500);
    elsif existing.atttypid = 'varchar'::regtype and existing.atttypmod = 504 then
        null;
    elsif existing.atttypid = 'varchar'::regtype and existing.atttypmod between 5 and 503 then
        alter table orders alter column note type varchar(500);
    else
        raise exception 'column-ensure orders.note varchar(500): the column exists as %. It can neither be kept nor widened.', existing.type;
    end if;
end
$ensure$;`);
    });

    test('column-ensure adds the column with its default and as mandatory', async () => {
        const sql = await generated('column-ensure:', '  table: orders', '  column: note', '  type: varchar(500)', "  default: 'none'", '  not-null: true');

        expect(sql).toContain("        alter table orders add column note varchar(500) default 'none' not null;");
    });

    test('a type without details is kept if it is the same', async () => {
        const sql = await generated('column-ensure: { table: orders, column: ship_by, type: date }');

        expect(sql).toContain("    elsif existing.atttypid = 'date'::regtype and existing.atttypmod = -1 then\n        null;\n    else\n");
    });
});

// M3-AC-15
describe('PostgreSQL: statements outside a transaction', () => {
    test('an index that is built concurrently runs outside a transaction', async () => {
        expect(await statement('create index concurrently ix_orders_customer on orders (customer_id)'))
            .toBe('-- outside transaction\ncreate index concurrently ix_orders_customer on orders (customer_id);');
        await clear();
        expect(await statement('drop index concurrently ix_orders_customer'))
            .toBe('-- outside transaction\ndrop index concurrently ix_orders_customer;');
    });
});
