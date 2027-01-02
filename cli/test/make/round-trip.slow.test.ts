import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { Questions } from '../../src/make/parts.js';
import { BATCH } from '../../src/make/questions.js';
import { roundTrips, YES } from './round-trip.js';

let trips: Awaited<ReturnType<typeof roundTrips>>;
beforeAll(async () => {
    trips = await roundTrips();
});
afterAll(() => trips.close());

/** A small bookshop, as PostgreSQL reads it. Every case changes it. */
const SHOP = `
create sequence bookshop_seq start with 1 increment by 50;

create table customer (
  id    bigint       not null,
  name  varchar(100) not null,
  email varchar(255),
  primary key (id)
);

create table book (
  id          bigint       not null,
  title       varchar(200) not null,
  author      varchar(200) not null,
  price_cents integer      not null,
  stock       integer      not null,
  primary key (id),
  constraint ck_book_price check (price_cents >= 0)
);

create table review (
  id          bigint  not null,
  book_id     bigint  not null,
  customer_id bigint  not null,
  stars       integer not null check (stars between 1 and 5),
  review_text varchar(2000),
  primary key (id),
  constraint fk_review_book foreign key (book_id) references book,
  constraint fk_review_customer foreign key (customer_id) references customer
);

create index ix_review_book on review (book_id);
`;

/** The shop with texts replaced; an empty text to replace appends. */
function shop(...edits: Array<[from: string, to: string]>): string {
    return edits.reduce((sql, [from, to]) => {
        if (!sql.includes(from)) {
            throw new Error(`The shop has no "${from}".`);
        }
        return from === '' ? `${sql}${to}` : sql.replace(from, to);
    }, SHOP);
}

const EMAIL = '  email varchar(255),\n';
const STOCK = '  stock       integer      not null,\n';
const NO: Questions = { ...YES, isRename: async () => false };

interface Case { before?: string, after: string, questions?: Questions, testData?: boolean, nothingToCopy?: boolean }

/** A customer whose column for the address has a default, a mandatory rule, a check, a unique constraint and three indexes. */
const withMore = (column: string, names = { index: 'ix_customer_mail', check: 'ck_customer_mail' }, more = '') => shop(
    [EMAIL, `  ${column} varchar(255) not null default 'none',\n  constraint ${names.check} check (${column} <> ''),\n  constraint uq_customer_mail unique (${column}, name),\n`],
    ['', `create index ${names.index} on customer (${column}, name);\ncreate unique index ux_customer_lower on customer (lower(${column})) where ${column} <> 'none';\n${more}`]);

const CASES: Record<string, Case> = {
    'a new optional column': { after: shop([EMAIL, `${EMAIL}  phone varchar(30),\n`]) },
    'a new mandatory column': { after: shop([EMAIL, `${EMAIL}  loyalty_level varchar(10) not null,\n`]) },
    'a new column with a comment': { after: shop([EMAIL, `${EMAIL}  phone varchar(30),\n`], ['', "comment on column customer.phone is 'With the country code';"]) },
    'new columns with defaults of every kind': { after: shop([STOCK, `${STOCK}  rating numeric(3, 1) default 0.0,\n  listed_at timestamp not null default now(),\n  visible boolean not null default true,\n` +
        "  lang char(2) default 'en',\n  weight double precision default -1.5,\n  added date default current_date,\n  token uuid default gen_random_uuid(),\n  tags text[] default '{}',\n  facts jsonb,\n  seen timestamp(3) with time zone,\n"]) },
    'a new column whose name is a key word': { after: shop([EMAIL, `${EMAIL}  "right" integer,\n  "where" integer not null,\n  "like" integer default 0,\n  "Mixed Case" integer,\n`]) },
    // M7.39-AC-07: the times were written in Berlin, and the part says so.
    'a time that gets a zone, and one that loses it': {
        before: shop([STOCK, `${STOCK}  listed_at timestamp,\n  sold_at timestamp with time zone,\n`]),
        after: shop([STOCK, `${STOCK}  listed_at timestamp with time zone,\n  sold_at timestamp,\n`]),
    },
    // M7.39-AC-15: the sequence that Hibernate names after an entity, for a table that is there.
    'a new sequence for the key of a table that is there': { after: shop(['', 'create sequence book_seq start with 1 increment by 50;']) },
    // M7.39-AC-14: the sequence keeps its position, which a new one would not have.
    'a sequence with another name': { after: shop(['create sequence bookshop_seq start with 1 increment by 50;', 'create sequence shop_seq start with 1 increment by 50;']) },
    // Found by the tester on 1 January 2027 (odd input).
    'a new column of the type "char", which is another type than char': { after: shop([EMAIL, `${EMAIL}  flag "char",\n`]) },
    'a new table whose name begins with a digit': { after: shop(['', 'create table "2fa_token" (id bigint not null, token varchar(40), primary key (id));']) },
    'a new column of a new enum': { after: shop(['create table customer', "create type customer_kind as enum ('private', 'company');\ncreate table customer"], [EMAIL, `${EMAIL}  kind customer_kind,\n`]) },
    // M6.4-AC-04
    'the date and the time of now, as defaults and in a check': { after: shop([STOCK, `${STOCK}  listed_on date not null default current_date constraint ck_book_listed check (listed_on <= current_date),\n  changed_at timestamp default current_timestamp,\n  seen_at timestamp default now(),\n`]) },
    // M7.5-AC-12: substr and char_length are functions of PostgreSQL and aliases in MigQL. A part that called them by the alias would create length and substring.
    'functions of PostgreSQL that are aliases in MigQL, as a default and in a check': { after: shop([EMAIL, `${EMAIL}  short_name text default substr('unknown', 1, 3) constraint ck_customer_short check (char_length(short_name) > 0 and char_length(substr(short_name, 1, 2)) < 3),\n`]) },
    'a new table with a check that calls functions of PostgreSQL that are aliases in MigQL': { after: shop(['', "create table label (id bigint not null, name text, primary key (id), constraint ck_label_name check (char_length(name) > 0 and char_length(substr(name, 1, 2)) < 3));"]) },
    'a new column of a new domain': { after: shop(['create table customer', 'create domain positive as integer not null default 1 check (value > 0);\ncreate table customer'], [EMAIL, `${EMAIL}  points positive,\n`]) },
    'a new column with a default from a new sequence': { after: shop(['create table customer', 'create sequence customer_no_seq;\ncreate table customer'], [EMAIL, `${EMAIL}  no bigint default nextval('customer_no_seq'),\n`]) },
    // No generated value is in the list: the author writes the test rows of such a column.
    'a new mandatory column with a check on a list of values': { after: shop([STOCK, `${STOCK}  format varchar(10) not null constraint ck_book_format check (format in ('x', 'PAPER')),\n`]), testData: false },
    'a removed column with its foreign key and its index': { after: shop(['  book_id     bigint  not null,\n', ''], ['  constraint fk_review_book foreign key (book_id) references book,\n', ''], ['create index ix_review_book on review (book_id);', '']) },
    'a removed column that another table references': {
        before: shop([EMAIL, `${EMAIL}  code varchar(10) constraint uq_customer_code unique,\n`], ['  customer_id bigint  not null,\n', '  customer_id bigint  not null,\n  customer_code varchar(10) constraint fk_review_code references customer (code),\n']),
        after: shop(),
    },
    'a renamed column, with its index and its foreign key': { after: shop(['  book_id     bigint  not null,', '  volume_id   bigint  not null,'], ['foreign key (book_id)', 'foreign key (volume_id)'], ['on review (book_id)', 'on review (volume_id)']) },
    'a renamed column with a new default and a comment': { after: shop([EMAIL, "  mail_address varchar(255) default 'none',\n"], ['', "comment on column customer.mail_address is 'Where the invoice goes';"]) },
    // M7.21-AC-10: the rename says what its new column has; the plain rename leaves that, and so does the rename in two phases.
    'a renamed column with a default, a mandatory rule, a check, a unique constraint and indexes': {
        before: withMore('email', undefined, 'create index ix_customer_words on customer using hash (email);\n'),
        after: withMore('mail_address', undefined, 'create index ix_customer_words on customer using hash (mail_address);\n'), testData: false },
    'a renamed column whose index and check have other names afterwards, with an index that goes and one that comes': {
        before: withMore('email', undefined, 'create index ix_customer_gone on customer (email);\n'),
        after: withMore('mail_address', { index: 'ix_customer_address', check: 'ck_customer_address' }, 'create index ix_customer_new on customer (name, mail_address);\n'), testData: false },
    // M7.24-AC-01: the wanted name is taken by something else when the rename starts.
    'a renamed column whose index gets a name that another index of the table has before, which goes': {
        before: withMore('email', undefined, 'create index ix_customer_address on customer (name);\n'),
        after: withMore('mail_address', { index: 'ix_customer_address', check: 'ck_customer_mail' }), testData: false },
    // M7.40-AC-04: a field that gets another name and one more change in the same commit; it was a drop and an add, and the values were gone.
    'a renamed column that also gets longer': { after: shop([EMAIL, '  mail_address varchar(500),\n']) },
    'a renamed column that also becomes mandatory': { after: shop([EMAIL, '  mail_address varchar(255) not null,\n']) },
    'a renamed column that also gets another type of its family': { after: shop([EMAIL, '  mail_address text,\n']) },
    // The two naming strategies of Hibernate against each other: every name of two words changes, and nothing else.
    'a naming strategy that takes the underscores away, from tables and from columns': { after: shop(['  price_cents integer      not null,', '  pricecents integer      not null,'], ['check (price_cents >= 0)', 'check (pricecents >= 0)'],
        ['  book_id     bigint  not null,', '  bookid     bigint  not null,'], ['  customer_id bigint  not null,', '  customerid bigint  not null,'], ['  review_text varchar(2000),', '  reviewtext varchar(2000),'],
        ['foreign key (book_id)', 'foreign key (bookid)'], ['foreign key (customer_id)', 'foreign key (customerid)'], ['on review (book_id)', 'on review (bookid)']) },
    'a naming strategy that quotes every name, with its capitals': { after: shop(['create table review (', 'create table "Review" ('], ['on review (book_id)', 'on "Review" ("bookId")'],
        ['  book_id     bigint  not null,', '  "bookId"     bigint  not null,'], ['  review_text varchar(2000),', '  "reviewText" varchar(2000),'], ['foreign key (book_id)', 'foreign key ("bookId")']) },
    'a renamed table with a new column': { after: shop(['create table review (', 'create table book_review ('], ['on review (book_id)', 'on book_review (book_id)'], ['  review_text varchar(2000),', '  review_text varchar(2000),\n  helpful integer,']) },
    'a renamed table whose column has another name and another length': { after: shop(['create table review (', 'create table book_review ('], ['on review (book_id)', 'on book_review (book_id)'], ['  review_text varchar(2000),', '  body varchar(4000),']) },
    // Found by the tester on 1 January 2027: the new check was written before the rename of its column.
    'a renamed column whose check gets another name and another text': { after: shop(['  price_cents integer      not null,', '  cents integer      not null,'], ['constraint ck_book_price check (price_cents >= 0)', 'constraint ck_book_cents check (cents >= 1)']) },
    // M7.41-AC-04: found by the tester on 1 January 2027. Each of these options was lost in the upgrade, and that was proven.
    'constraints and an index with options that MigQL has no word for': { after: shop(['', `
alter table customer add constraint uq_customer_name unique (name) deferrable initially deferred;
alter table customer add constraint uq_customer_email unique nulls not distinct (email);
alter table review add constraint fk_review_book_full foreign key (book_id) references book match full on delete set null (book_id);
alter table book add constraint ck_book_title check (title <> '') no inherit;
create index ix_book_author on book (author) include (title) with (fillfactor = 70);
`]) },
    'a new table with a key that is deferrable and a check that is not inherited': { after: shop(['', `
create table shelf (id bigint not null, place varchar(20), constraint shelf_pkey primary key (id) deferrable, constraint ck_shelf check (place <> '') no inherit);
`]) },
    // M7.41-AC-06: found by the tester on 1 January 2027. The identity started at 1 and counted by 1 in the upgraded database, and that was proven.
    'a new table whose key is an identity with a start and an increment of its own': { after: shop(['', '\ncreate table invoice (id bigint generated always as identity (start with 1000 increment by 10 maxvalue 999999), note varchar(50), primary key (id));\n']) },
    'an identity that gets another increment and another largest number': {
        before: shop(['', '\ncreate table invoice (id bigint generated always as identity, note varchar(50), primary key (id));\n']),
        after: shop(['', '\ncreate table invoice (id bigint generated always as identity (increment by 10 maxvalue 999999), note varchar(50), primary key (id));\n']),
    },
    // M7.41-AC-08: found by the tester on 1 January 2027. These comments reached a fresh install and no upgrade.
    'comments on a constraint, an index and a key that are there, and on a new index': { after: shop(['', `
comment on constraint ck_book_price on book is 'never below zero';
comment on constraint fk_review_book on review is 'the book that is reviewed';
comment on index ix_review_book is 'for the reviews of a book';
create index ix_book_title on book (title);
comment on index ix_book_title is 'for the search';
`]) },
    'a new table whose key, check and index have comments': { after: shop(['', `
create table shelf (id bigint not null, place varchar(20), constraint shelf_pkey primary key (id), constraint ck_shelf check (place <> ''));
create index ix_shelf_place on shelf (place);
comment on constraint shelf_pkey on shelf is 'one shelf';
comment on constraint ck_shelf on shelf is 'a shelf stands somewhere';
comment on index ix_shelf_place is 'by place';
`]) },
    // Found by the tester on 1 January 2027: a materialized view over another one was dropped in the order of the names, or forgotten.
    'a materialized view over another one, whose lower one changes: both go and come, the upper one first and last': {
        before: shop(['', '\ncreate materialized view a_long as select title from book;\ncreate materialized view b_best as select count(*) as n from a_long;\n']),
        after: shop(['', '\ncreate materialized view a_long as select upper(title) as title from book;\ncreate materialized view b_best as select count(*) as n from a_long;\n']),
    },
    'a materialized view over another one that is named behind it, and a column of their table that gets longer': {
        before: shop(['', '\ncreate materialized view z_long as select title from book;\ncreate materialized view b_best as select count(*) as n from z_long;\n']),
        after: shop(['  title       varchar(200) not null,', '  title       varchar(400) not null,'], ['', '\ncreate materialized view z_long as select title from book;\ncreate materialized view b_best as select count(*) as n from z_long;\n']),
    },
    'two materialized views, one over the other, that are new, and two that go': {
        before: shop(['', '\ncreate materialized view a_old as select title from book;\ncreate materialized view b_old as select count(*) as n from a_old;\n']),
        after: shop(['', '\ncreate materialized view z_new as select title from book;\ncreate materialized view b_new as select count(*) as n from z_new;\n']),
    },
    // Found by the tester on 1 January 2027: mig make dropped the sequence of a bigserial a second time, behind the table that owned it.
    'a table with a bigserial key that goes, and a bigserial column that goes from a table that stays': {
        before: shop(['', '\ncreate table device (id bigserial primary key, label varchar(20));\n'], ['  stock       integer      not null,', '  stock       integer      not null,\n  nr bigserial,']),
        after: SHOP, questions: YES,
    },
    // Found by the tester on 1 January 2027: the table could not go, because the sequence that it owned stays for another table.
    'a table with a bigserial that goes while another table goes on with its numbers': {
        before: shop(['', "\ncreate table device (id bigserial primary key);\ncreate table gadget (id bigint default nextval('device_id_seq') primary key);\n"]),
        after: shop(['', "\ncreate sequence device_id_seq;\ncreate table gadget (id bigint default nextval('device_id_seq') primary key);\n"]), questions: YES,
    },
    // Found by the tester on 2 January 2027: a virtual column became a stored one, and that was proven.
    'a new column that is computed when it is read, and a new table with one': {
        after: shop(['  stock       integer      not null,', '  stock       integer      not null,\n  twice integer generated always as (stock * 2) virtual,'],
            ['', '\ncreate table invoice (id bigint primary key, net integer not null, gross integer generated always as (net * 2) virtual);\n']),
    },
    'a column that is not a rename: one added, one removed': { after: shop([EMAIL, '  mail_address varchar(255),\n']), questions: NO },
    'a renamed table: its constraints and indexes follow': { after: shop(['create table review (', 'create table book_review ('], ['on review (book_id)', 'on book_review (book_id)']) },
    // M7.28-AC-06: not a rename, so the rows may still move: the removal is a todo that proposes the copy. Here the author takes it away.
    'a table that is not a rename: one created, one removed': { after: shop(['create table review (', 'create table book_review ('], ['on review (book_id)', 'on book_review (book_id)']), questions: NO, nothingToCopy: true },
    'a narrower type': { after: shop(['stock       integer', 'stock       smallint']) },
    'wider types': { after: shop(['review_text varchar(2000)', 'review_text text'], ['price_cents integer', 'price_cents bigint'], ['name  varchar(100)', 'name  varchar(150)']) },
    'a type with a conversion': { after: shop(['review_text varchar(2000)', 'review_text integer']), questions: { ...YES, conversion: async () => 'length(review_text)' } },
    'comments set, changed and removed': {
        before: shop(['', "comment on table book is 'Old'; comment on column book.title is 'Old'; comment on column book.author is 'Goes';"]),
        after: shop(['', "comment on table book is 'Books for sale'; comment on column book.stock is 'Copies in the store''s stock: counted'; comment on column book.title is 'New'; comment on table customer is 'x';"]),
    },
    'two new tables, the first references the second, with actions on delete and update': { after: shop(['', 'create table wishlist (id bigint not null, primary key (id));\n' +
        'create table a_item (id bigint not null, wishlist_id bigint not null, parent_id bigint references a_item, primary key (id),\n' +
        '  constraint fk_item_wishlist foreign key (wishlist_id) references wishlist on delete cascade on update cascade);']) },
    'two new tables that reference each other': { after: shop(['', 'create table shelf (id bigint not null, top_box_id bigint, primary key (id));\n' +
        'create table box (id bigint not null, shelf_id bigint not null references shelf, primary key (id));\nalter table shelf add constraint fk_shelf_box foreign key (top_box_id) references box;']) },
    'a new table with comments, a check on a list, a unique key and indexes': { after: shop(['', "create table wishlist (id bigint not null, note varchar(100), state varchar(10) not null default 'NEW' check (state in ('NEW', 'OLD')),\n" +
        "  customer_id bigint not null references customer, primary key (id), constraint uq_wishlist unique (customer_id, note));\ncomment on table wishlist is 'Books a customer wants';\n" +
        "comment on column wishlist.note is 'Free text';\ncreate index ix_wishlist_state on wishlist (state);\ncreate unique index ix_wishlist_note on wishlist (lower(note)) where state = 'NEW';"]) },
    'a new table whose names are key words or have upper case': { after: shop(['', 'create table "Wish" (id bigint not null, "left" integer, "like" integer not null default 0, "set" integer, "Mixed Case" integer, primary key (id));\n' +
        'create index "ix Wish" on "Wish" ("left", "set");']) },
    'a new table with an identity column and a generated column': { after: shop(['', 'create table invoice (id bigint generated by default as identity, no bigint generated always as identity, net integer not null,\n' +
        '  gross integer generated always as (net * 2) stored, primary key (id));']) },
    'a removed table that others reference and that references others': {
        before: shop(['', 'create table note (id bigint not null, review_id bigint not null references review, primary key (id));']),
        after: shop(['', 'create table note (id bigint not null, review_id bigint not null, primary key (id));']).replace(/create table review \([\s\S]*?\n\);\n/, '').replace('create index ix_review_book on review (book_id);', ''),
    },
    'indexes: descending, on an expression, partial, unique': { after: shop(['', 'create index ix_book_price on book (price_cents desc, title);\ncreate index ix_book_author on book (lower(author)) where stock > 0;\n' +
        'create unique index ix_book_title on book (title);\ncreate index ix_book_hash on book using hash (author);']) },
    'a unique constraint and a default on a column that exists': { after: shop([EMAIL, "  email varchar(255) default 'none' constraint uq_customer_email unique,\n"]) },
    'a check that MigQL can say, and a column that may be empty now': { after: shop(['check (price_cents >= 0)', 'check (price_cents >= 0),\n  constraint ck_book_stock check (stock >= 0)'], ['author      varchar(200) not null', 'author      varchar(200)']) },
    'a default removed, a column made mandatory': { before: shop([EMAIL, "  email varchar(255) default 'none',\n"]), after: shop([EMAIL, '  email varchar(255) not null,\n']) },
    'a changed unique key, a changed index and a changed check': {
        before: shop([EMAIL, `${EMAIL}  constraint uq_customer unique (name),\n`]),
        after: shop([EMAIL, `${EMAIL}  constraint uq_customer unique (name, email),\n`], ['on review (book_id)', 'on review (book_id, customer_id)'], ['check (price_cents >= 0)', 'check (price_cents > 0)']),
    },
    'a changed primary key': { after: shop(['  primary key (id),\n  constraint fk_review_book', '  constraint review_pkey primary key (id, book_id),\n  constraint fk_review_book']) },
    'a renamed constraint and a renamed index': { after: shop(['constraint ck_book_price check', 'constraint ck_book_price_positive check'], ['index ix_review_book on', 'index ix_review_by_book on'], ['constraint fk_review_book foreign', 'constraint fk_review_to_book foreign']) },
    'a foreign key that changes what a delete does': { after: shop(['references customer\n', 'references customer on delete cascade\n']) },
    'a foreign key to a unique column, and one over two columns': { after: shop([EMAIL, `${EMAIL}  constraint uq_customer_name unique (name, id),\n`],
        ['  constraint fk_review_customer', '  customer_name varchar(100),\n  constraint fk_review_name foreign key (customer_name, customer_id) references customer (name, id),\n  constraint fk_review_customer']) },
    'a changed sequence, a new one and a removed one': { after: shop(['create sequence bookshop_seq start with 1 increment by 50;', 'create sequence customer_seq increment by 10 minvalue 5 cycle;']),
        before: shop(['', 'create sequence old_seq;']) },
    'a sequence with another increment': { after: shop(['increment by 50', 'increment by 100']) },
    'an enum with new labels at its end': {
        before: shop(['create table customer', "create type customer_kind as enum ('private');\ncreate table customer"], [EMAIL, `${EMAIL}  kind customer_kind,\n`]),
        after: shop(['create table customer', "create type customer_kind as enum ('private', 'company', 'it''s');\ncreate table customer"], [EMAIL, `${EMAIL}  kind customer_kind,\n`]),
    },
    'a removed enum, domain and sequence with the columns that used them': {
        before: shop(['create table customer', "create type customer_kind as enum ('private');\ncreate domain positive as integer check (value > 0);\ncreate sequence no_seq;\ncreate table customer"],
            [EMAIL, `${EMAIL}  kind customer_kind,\n  points positive,\n  no bigint default nextval('no_seq'),\n`]),
        after: shop(),
    },
    'a changed domain that no column uses': {
        before: shop(['create table customer', 'create domain positive as integer check (value > 0);\ncreate table customer']),
        after: shop(['create table customer', 'create domain positive as bigint check (value >= 0);\ncreate table customer']),
    },
    'an identity column: new on a column that exists, changed, and gone': {
        before: shop(['', 'create table invoice (id bigint not null, no bigint generated by default as identity, old_no bigint generated always as identity, primary key (id));']),
        after: shop(['', 'create table invoice (id bigint generated by default as identity, no bigint generated always as identity, old_no bigint not null, primary key (id));']),
    },
    'a domain that a column uses: its default, whether it may be empty, and its checks': {
        before: shop(['create table customer', 'create domain positive as integer not null check (value > 0) constraint positive_small check (value < 1000);\ncreate table customer'], [EMAIL, `${EMAIL}  points positive,\n`]),
        after: shop(['create table customer', 'create domain positive as integer default 1 check (value >= 0);\ncreate table customer'], [EMAIL, `${EMAIL}  points positive,\n`]),
    },
    'a new enum for a new table and for an array column': { after: shop(['create table customer', "create type shelf_kind as enum ('floor', 'wall');\ncreate table customer"],
        ['', 'create table shelf (id bigint not null, kind shelf_kind not null, kinds shelf_kind[], primary key (id));']) },
    'a materialized view: new, with a comment on it and on a column': { after: shop(['', "create materialized view mv_titles as select id, title from book;\ncomment on materialized view mv_titles is 'The titles';\ncomment on column mv_titles.title is 'As printed';"]) },
    'a materialized view: new, with an index': { after: shop(['', 'create materialized view mv_stock as select author, sum(stock) as copies from book group by author;\ncreate unique index ix_mv_stock on mv_stock (author);']) },
    'a materialized view: changed and removed': {
        before: shop(['', 'create materialized view mv_stock as select author, sum(stock) as copies from book group by author;\ncreate materialized view mv_old as select count(*) as books from book;']),
        after: shop(['', 'create materialized view mv_stock as select author, max(stock) as copies from book group by author;']),
    },
    'a new table for a column of an old one, with its foreign key': { after: shop(['create table review', 'create table shop (id bigint not null, primary key (id));\ncreate table review'],
        ['  constraint fk_review_customer', '  shop_id bigint constraint fk_review_shop references shop,\n  constraint fk_review_customer']) },
};

// M7.28-AC-05: two test rows of such a table would point to the same row of the parent, and repeat its key.
const PROFILE = 'create table customer_profile (customer_id bigint not null, about varchar(100), primary key (customer_id), constraint fk_profile_customer foreign key (customer_id) references customer);\n';
Object.assign(CASES, {
    'a new table whose primary key is a foreign key': { after: shop(['', PROFILE]) },
    'a new table with a mandatory unique column that is a foreign key': { after: shop(['',
        'create table loyalty_card (id bigint not null, customer_id bigint not null, primary key (id), constraint uq_card_customer unique (customer_id), constraint fk_card_customer foreign key (customer_id) references customer);']) },
    'a new table whose primary key is two foreign keys': { after: shop(['',
        'create table wish (customer_id bigint not null, book_id bigint not null, primary key (customer_id, book_id), constraint fk_wish_customer foreign key (customer_id) references customer, constraint fk_wish_book foreign key (book_id) references book);']) },
    'two new tables, each with a primary key that is a foreign key, one on the other': { after: shop(['',
        `${PROFILE}create table profile_note (profile_id bigint not null, note varchar(100) not null, primary key (profile_id), constraint fk_note_profile foreign key (profile_id) references customer_profile);`]) },
    'a primary key that is a foreign key, on a table that exists': {
        before: shop(['', 'create table customer_profile (customer_id bigint not null, about varchar(100), primary key (customer_id), constraint fk_profile_customer foreign key (customer_id) references customer);']),
        after: shop(['', PROFILE.replace('about varchar(100)', 'about varchar(100), level varchar(10)')]),
    },
} satisfies Record<string, Case>);

// M7.28-AC-06: columns that move. The author decides about the rows; the schema is reached either way.
const NOTE_OF_A_REVIEW = 'create table review_note (review_id bigint not null, review_text varchar(2000), primary key (review_id), constraint fk_note_review foreign key (review_id) references review);\n';
Object.assign(CASES, {
    'a split: a column leaves a table for a new one': { after: shop(['  review_text varchar(2000),\n', ''], ['', NOTE_OF_A_REVIEW]), nothingToCopy: true },
    'a join: a table goes, and another table gets its column': { before: shop(['  review_text varchar(2000),\n', ''], ['', NOTE_OF_A_REVIEW]), after: SHOP, nothingToCopy: true },
    'a column that moves to a table that exists': { after: shop([EMAIL, ''], [STOCK, `${STOCK}  email varchar(255),\n`]), nothingToCopy: true },
} satisfies Record<string, Case>);

// M6.4-AC-19, M6.4-AC-20: rings of foreign keys, each created, changed and dropped.
const RINGS: Record<string, { tables: string, change: [from: string, to: string] }> = {
    'two tables': { change: ['note varchar(10)', 'note varchar(20) not null'], tables: `
create table shelf (id bigint not null, top_box_id bigint, note varchar(10), primary key (id));
create table box (id bigint not null, shelf_id bigint not null, note varchar(10), primary key (id), constraint fk_box_shelf foreign key (shelf_id) references shelf);
alter table shelf add constraint fk_shelf_box foreign key (top_box_id) references box;
` },
    'three tables': { change: ['note varchar(10)', 'note varchar(20) not null'], tables: `
create table shop (id bigint not null, owner_id bigint, note varchar(10), primary key (id));
create table team (id bigint not null, shop_id bigint not null, note varchar(10), primary key (id), constraint fk_team_shop foreign key (shop_id) references shop);
create table person (id bigint not null, team_id bigint not null, note varchar(10), primary key (id), constraint fk_person_team foreign key (team_id) references team);
alter table shop add constraint fk_shop_owner foreign key (owner_id) references person;
` },
    'a table that points to itself': { change: ['note varchar(10)', 'note varchar(20) not null'], tables: `
create table category (id bigint not null, parent_id bigint, note varchar(10), primary key (id), constraint fk_category_parent foreign key (parent_id) references category);
` },
    'two tables with mandatory keys, one of them deferrable': { change: ['note varchar(10)', 'note varchar(20) not null'], tables: `
create table invoice (id bigint not null, first_line_id bigint not null, note varchar(10), primary key (id));
create table invoice_line (id bigint not null, invoice_id bigint not null, note varchar(10), primary key (id), constraint fk_line_invoice foreign key (invoice_id) references invoice);
alter table invoice add constraint fk_invoice_line foreign key (first_line_id) references invoice_line deferrable initially deferred;
` },
};
for (const [name, { tables, change: [from, to] }] of Object.entries(RINGS)) {
    CASES[`a ring of ${name}, created`] = { after: shop(['', tables]) };
    CASES[`a ring of ${name}, changed`] = { before: shop(['', tables]), after: shop(['', tables.replaceAll(from, to)]) };
    CASES[`a ring of ${name}, dropped`] = { before: shop(['', tables]), after: shop() };
}

// M6.5-AC-16: the harness installs each schema once, see round-trip.ts.
describe('The snippets of mig make, run on the schema before, reach the schema after', () => {
    for (const [name, { before, after, ...options }] of Object.entries(CASES)) {
        for (const single of [false, true]) {
            test(`${name}${single ? ', in one snippet' : ''}`, async () => {
                const trip = await trips.run(before ?? SHOP, after, { ...options, single });

                expect({ failure: trip.failure, differences: trip.differences, uncovered: trip.uncovered, parts: trip.parts }).toEqual({ failure: undefined, differences: [], uncovered: [], parts: trip.parts });
                expect(trip.parts.filter(part => part.endsWith('(todo)'))).toEqual([]);
            });
        }
    }
});

// M7.40-AC-02, M7.40-AC-04: reaching the schema is not enough here, a drop and an add reach it too, with the rows gone.
describe('The snippets of mig make for a thing that got another name and one more change rename it, and take nothing away', () => {
    test.each([
        ['a renamed column that also gets longer', ['column']],
        ['a renamed column that also becomes mandatory', ['column']],
        ['a renamed column that also gets another type of its family', ['column']],
        ['a naming strategy that takes the underscores away, from tables and from columns', ['column', 'column', 'column', 'column']],
        ['a naming strategy that quotes every name, with its capitals', ['table', 'column', 'column']],
        ['a renamed table with a new column', ['table']],
        ['a renamed table whose column has another name and another length', ['table', 'column']],
    ])('%s', async (name, renames) => {
        const parts = (await trips.run(SHOP, CASES[name].after, { testData: false })).snippets.flatMap(snippet => snippet.parts);

        expect(parts.flatMap(part => /rename-(table|column)/.exec(part.name)?.[1] ?? []).sort()).toEqual([...renames].sort());
        expect(parts.map(part => part.construct).filter(construct => construct === 'drop-table' || construct === 'alter-table-drop-column' || construct === 'create-table')).toEqual([]);
    });

    test('without an answer every such rename is a todo that names both readings, so that the build does not pass before a person has chosen', async () => {
        const undecided: Questions = { ...YES, isRename: async () => undefined };

        const parts = (await trips.run(SHOP, CASES['a renamed table whose column has another name and another length'].after, { testData: false, questions: undecided })).snippets.flatMap(snippet => snippet.parts);

        expect(parts.flatMap(part => (part.todo ? [part.todo] : []))).toEqual([
            'Decide whether the table review is renamed to book_review; if not, create book_review and remove review',
            'Decide whether book_review.review_text is renamed to book_review.body; if not, add book_review.body and remove book_review.review_text',
        ]);
    });
});

// M7.21-AC-10: the same snippets in a project with rolling upgrades, where a rename builds its column a second time from what its part says.
describe('The snippets of mig make for a renamed column, compiled for rolling upgrades and run in one go, reach the schema after', () => {
    for (const name of Object.keys(CASES).filter(each => each.startsWith('a renamed column'))) {
        test(name, async () => {
            const { before, after, ...options } = CASES[name];

            const trip = await trips.run(before ?? SHOP, after, { ...options, ha: true });

            expect({ failure: trip.failure, differences: trip.differences }).toEqual({ failure: undefined, differences: [] });
        });
    }

    test('the part of the rename has the list new-column, with a statement for everything that the column has', async () => {
        const { before, after } = CASES['a renamed column with a default, a mandatory rule, a check, a unique constraint and indexes'];

        const [rename] = (await trips.run(before!, after, { testData: false })).snippets.flatMap(snippet => snippet.parts).filter(part => part.name === 'customer-rename-column-email');

        expect((rename.body as { newColumn: string[] }).newColumn).toEqual([
            "alter table customer add column mail_address varchar(255) not null default 'none'",
            'create index ix_customer_mail on customer (mail_address, name)',
            'postgresql: create index ix_customer_words on customer using hash (mail_address)',
            "postgresql: create unique index ux_customer_lower on customer using btree (lower((mail_address)::text)) where ((mail_address)::text <> 'none'::text)",
            'alter table customer add constraint uq_customer_mail unique (mail_address, name)',
            "postgresql: alter table customer add constraint ck_customer_mail check ((mail_address)::text <> ''::text)",
        ]);
    });
});

// M7.24-AC-01
describe('The names of the indexes and constraints of a renamed column, in the list new-column that mig make writes', () => {
    const made = async (name: string) => {
        const { before, after } = CASES[name];
        const trip = await trips.run(before!, after, { testData: false });
        const [rename] = trip.snippets.flatMap(snippet => snippet.parts).filter(part => part.name === 'customer-rename-column-email');
        return { items: (rename.body as { newColumn: string[] }).newColumn, parts: trip.parts };
    };

    test('are those of schema/: a name that changes is written as schema/ has it, and no second part renames the index or the constraint', async () => {
        const { items, parts } = await made('a renamed column whose index and check have other names afterwards, with an index that goes and one that comes');

        expect(items).toContain('create index ix_customer_address on customer (mail_address, name)');
        expect(items).toContain("postgresql: alter table customer add constraint ck_customer_address check ((mail_address)::text <> ''::text)");
        expect(items.join('\n')).not.toMatch(/ix_customer_mail|ck_customer_mail/);
        expect(parts.filter(part => /rename-(index|constraint)|alter index|rename constraint/.test(part))).toEqual([]);
    });

    test('a name that another index of the table has before is written too, and that index goes in a part before the rename', async () => {
        const { items, parts } = await made('a renamed column whose index gets a name that another index of the table has before, which goes');

        expect(items).toContain('create index ix_customer_address on customer (mail_address, name)');
        const [drop, rename] = [parts.findIndex(part => /customer-drop-ix-customer-address/.test(part)), parts.findIndex(part => /customer-rename-column-email/.test(part))];
        expect([drop, rename]).toEqual([0, 1]);
        expect(parts).toHaveLength(2);
    });
});

// M7.28-AC-06
describe('The snippets of mig make for columns that move', () => {
    test.each([
        ['a split: a column leaves a table for a new one', '- review-drop-column-review-text (todo)', 'insert into review_note (review_id, review_text) select id, review_text from review for key share'],
        ['a join: a table goes, and another table gets its column', '- review-note-drop-table (todo)', 'update review set review_text = (select o.review_text from review_note o where o.review_id = review.id)'],
        ['a column that moves to a table that exists', '- customer-drop-column-email (todo)', 'update book set email = (select o.email from customer o where o.? = book.?)'],
    ])('%s: one snippet, with the removal as its last part and as a todo that proposes the copy', async (name, removal, proposal) => {
        const { before, after } = CASES[name];
        const trip = await trips.run(before ?? SHOP, after);

        expect(trip.snippets).toHaveLength(1);
        expect(trip.parts.at(-1)).toBe(removal);
        expect(trip.parts.filter(part => part.endsWith('(todo)'))).toEqual([removal]);
        expect(trip.failure).toContain('a todo is left: Copy the rows first if their values move');
        expect(trip.failure).toContain(`such as "${proposal}". `);
        expect(trip.failure).toContain('Then take this todo away');
    });

    // M7.40-AC-05: found by the tester on 1 January 2027. A book had one author and has several now; no book had an author after the upgrade, and nothing said so.
    const ONE_AUTHOR = 'create table author (id bigint primary key, name varchar(50) not null);\ncreate table book (id bigint primary key, title varchar(50) not null, author_id bigint references author);\n';
    const MANY_AUTHORS = 'create table author (id bigint primary key, name varchar(50) not null);\ncreate table book (id bigint primary key, title varchar(50) not null);\n'
        + 'create table book_author (book_id bigint not null references book, authors_id bigint not null references author, primary key (book_id, authors_id));\n';

    test('a reference that becomes a table of links, with the names of Hibernate: one snippet, and the removal is a todo with the copy of the links', async () => {
        const trip = await trips.run(ONE_AUTHOR, MANY_AUTHORS, { testData: false });

        expect(trip.snippets).toHaveLength(1);
        expect(trip.parts.filter(part => part.endsWith('(todo)'))).toEqual(['- book-drop-column-author-id (todo)']);
        expect(trip.parts.at(-1)).toBe('- book-drop-column-author-id (todo)');
        expect(trip.failure).toContain('a todo is left: Copy the links first if they stay. book loses author_id, a reference, and the new table book_author refers to both tables. '
            + 'A part before this one can copy them, such as "insert into book_author (book_id, authors_id) select id, author_id from book where author_id is not null for key share". The statement holds the rows that it reads, so that a row which the application deletes meanwhile does not stop the copy; MigQL has no such clause, so write it as a native part.');
    });

    test('a table of links that becomes a reference: the removal of the table is a todo that says that a copy has to choose', async () => {
        const trip = await trips.run(MANY_AUTHORS, ONE_AUTHOR, { testData: false });

        expect(trip.snippets).toHaveLength(1);
        expect(trip.parts.filter(part => part.endsWith('(todo)'))).toEqual(['- book-author-drop-table (todo)']);
        expect(trip.failure).toContain('a todo is left: Choose which link stays if the links move. book_author goes, and book gets the reference author_id. '
            + 'A row of book can have several links there and keeps one, so a copy has to choose, such as "update book set author_id = (select min(o.authors_id) from book_author o where o.book_id = book.id)", which takes the smallest.');
    });

    // M7.40-AC-06: found by the tester on 1 January 2027. The proposed copies made every payment a card and cash, and the column that says the kind went before them.
    test('a hierarchy that goes from one table to joined ones: the column that says the kind goes behind both copies, and each todo names it', async () => {
        const before = "create table payment (id bigint primary key, dtype varchar(31) not null, cents bigint, digits varchar(4), till varchar(50));\n";
        const after = 'create table payment (id bigint primary key, cents bigint);\ncreate table card (id bigint primary key references payment, digits varchar(4));\n'
            + 'create table cash (id bigint primary key references payment, till varchar(50));\n';

        const trip = await trips.run(before, after, { testData: false });

        const removals = trip.parts.filter(part => part.includes('-drop-column-'));
        expect(removals).toEqual(['- payment-drop-column-digits (todo)', '- payment-drop-column-till (todo)', '- payment-drop-column-dtype']);
        const todos = trip.snippets.flatMap(snippet => snippet.parts).flatMap(part => (part.todo ? [part.todo] : []));
        expect(todos).toHaveLength(2);
        expect(todos[0]).toContain('such as "insert into card (id, digits) select id, digits from payment for key share". The statement holds the rows that it reads, so that a row which the application deletes meanwhile does not stop the copy; MigQL has no such clause, so write it as a native part. '
            + 'payment loses columns to card and cash, and a copy of every row into each of them is hardly meant. '
            + 'payment also loses dtype, in a part behind the copies, which may tell which rows belong where');
        expect(todos[1]).toContain('such as "insert into cash (id, till) select id, till from payment for key share". ');
    });

    // M7.40-AC-07: found by the tester on 1 January 2027. An entity became an embedded value, and the copy that was put "before this part" read a column that an earlier part had dropped.
    test('a table that is taken into the one that refers to it: the todo stands at the part that drops the reference, which the copy reads', async () => {
        const before = 'create table address (id bigint primary key, street varchar(50));\ncreate table customer (id bigint primary key, name varchar(50), home_id bigint unique references address);\n';
        const after = 'create table customer (id bigint primary key, name varchar(50), street varchar(50));\n';

        const trip = await trips.run(before, after, { testData: false });

        const todo = trip.parts.findIndex(part => part.endsWith('(todo)'));
        expect(trip.parts.filter(part => part.endsWith('(todo)'))).toEqual(['- customer-drop-column-home-id (todo)']);
        expect(trip.parts.slice(todo)).toEqual(['- customer-drop-column-home-id (todo)', '- address-drop-table']);
        expect(trip.failure).toContain('such as "update customer set street = (select o.street from address o where o.id = customer.home_id)"');
    });
});

describe('The snippets of mig make when nobody answers', () => {
    for (const [name, { before, after }] of Object.entries(CASES)) {
        test(`${name}: they load, and only their todo parts stop the script`, async () => {
            const trip = await trips.run(before ?? SHOP, after, { questions: BATCH });
            const todos = trip.parts.filter(part => part.endsWith('(todo)'));

            if (todos.length === 0) {
                expect({ failure: trip.failure, differences: trip.differences }).toEqual({ failure: undefined, differences: [] });
            } else {
                expect((trip.failure ?? '').split('\n').filter(line => !line.includes('a todo is left: '))).toEqual([]);
                expect(trip.failure!.split('\n').length).toBe(todos.length);
            }
        });
    }
});

// M6.4-AC-19, M6.4-AC-20
describe('The tables of a ring', () => {
    const namesOf = async (name: string) => {
        const { before, after, ...options } = CASES[name];
        const trip = await trips.run(before ?? SHOP, after, options);
        return trip.snippets.map(snippet => [snippet.name, snippet.parts.map(part => part.name)]);
    };

    test('are one snippet, named after the first table, when they are created and when they change', async () => {
        expect((await namesOf('a ring of three tables, created')).map(([snippet]) => snippet)).toEqual(['person']);
        expect((await namesOf('a ring of three tables, changed')).map(([snippet]) => snippet)).toEqual(['person']);
    });

    test('are dropped after their foreign keys', async () => {
        expect(await namesOf('a ring of two tables, dropped')).toEqual([['box', ['box-drop-fk-box-shelf', 'shelf-drop-fk-shelf-box', 'box-drop-table', 'shelf-drop-table']]]);
    });
});

// M6.4-AC-04
describe('The date and the time of now', () => {
    test('are MigQL as a default and in a check; now() stays native', async () => {
        const trip = await trips.run(SHOP, CASES['the date and the time of now, as defaults and in a check'].after);

        expect(trip.parts).toEqual(['+ book-add-column-listed-on', '+ book-add-column-changed-at', '+ book-add-column-seen-at (native)', '+ book-add-ck-book-listed']);
    });

    // M6.4-AC-05
    test('are an answer for the rows that exist', async () => {
        const trip = await trips.run(SHOP, shop([STOCK, `${STOCK}  listed_on date not null,\n  changed_at timestamp not null,\n`]),
            { questions: { ...YES, valueForRows: async (_, column) => (column.name === 'listed_on' ? 'current_date' : 'CURRENT_TIMESTAMP') } });

        expect({ failure: trip.failure, differences: trip.differences }).toEqual({ failure: undefined, differences: [] });
        expect(trip.snippets.flatMap(snippet => snippet.parts).filter(part => part.kind === 'fill').map(part => part.body)).toEqual([
            { do: 'update book set listed_on = current_date where listed_on is null' },
            { do: 'update book set changed_at = CURRENT_TIMESTAMP where changed_at is null' },
        ]);
    });
});

describe('What only the author can decide', () => {
    test('another type for a domain in use, another expression for a computed column, other labels of an enum: a todo each, and nothing else', async () => {
        const before = shop(['create table customer', "create domain positive as integer;\ncreate type customer_kind as enum ('a', 'b');\ncreate table customer"],
            [EMAIL, `${EMAIL}  points positive,\n  kind customer_kind,\n  shout text generated always as (upper(name)) stored,\n`]);
        const after = shop(['create table customer', "create domain positive as bigint;\ncreate type customer_kind as enum ('b', 'a');\ncreate table customer"],
            [EMAIL, `${EMAIL}  points positive,\n  kind customer_kind,\n  shout text generated always as (lower(name)) stored,\n`]);

        expect((await trips.run(before, after)).parts).toEqual(['~ customer-kind-change-enum (native) (todo)', '~ positive-change-domain (native) (todo)', '~ customer-change-generated-shout (native) (todo)']);
    });
});
