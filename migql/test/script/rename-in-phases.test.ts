import { describe, expect, test } from 'vitest';
import { compare, differencesText } from '@openbrod/migace-core';
import { fingerprintOf } from '@openbrod/migace-postgresql';
import { createScriptDatabase, scriptWith } from './support.js';

const { empty, exec, model, rows, run, runFailing, schema } = createScriptDatabase();

/** The customers of a shop: the column `mail` is mandatory, has a default, a unique and a check constraint, and two indexes of the author. */
const TABLES = [
    "create table shop_customer (id bigint primary key, mail varchar(100) not null default 'none', note text, constraint uq_shop_customer_mail unique (mail), "
    + "constraint ck_shop_customer_mail check (mail <> ''), constraint uq_note_mail unique (note, mail))",
    'create index ix_shop_customer_mail on shop_customer (lower(mail))',
    "create index ix_shop_customer_note on shop_customer (note) where mail <> 'x'",
    "comment on column shop_customer.mail is 'Where the shop writes to'",
    "insert into shop_customer (id, mail, note) select n, 'customer' || n || '@example.org', 'n' || n from generate_series(1, 300) as n",
];

const BEFORE = { '20260301-0900-r': ['parts:', '  - p:', '      do: alter table shop_customer add column r integer'] };
const RENAME = { ...BEFORE, '20260302-0900-a': ['parts:', '  - rename:', '      column-rename: { table: shop_customer, from: mail, to: email }'] };

const before = () => scriptWith(BEFORE, { ha: true });
const upgrade = async (snippets: Record<string, string[]> = RENAME) => scriptWith(snippets, { ha: true, compatible: [fingerprintOf(await before())!] });
const phase = (name: string) => ({ schema: schema(), phase: name });

/** A database that is finished at the release before the rename. */
async function finishedBefore(...tables: string[]): Promise<void> {
    await empty(...(tables.length > 0 ? tables : TABLES));
    await run(await before());
}

const columns = async (table = 'shop_customer') => (await rows(`select column_name, is_nullable, column_default from information_schema.columns where table_schema = '${schema()}' and table_name = '${table}' order by ordinal_position`))
    .map(row => `${row.column_name}${row.is_nullable === 'NO' ? ' not null' : ''}${row.column_default === null ? '' : ` default ${row.column_default}`}`);
const constraints = async () => (await rows(`select conname, pg_get_constraintdef(oid) as definition from pg_constraint where conrelid = 'shop_customer'::regclass and contype <> 'n' order by conname`))
    .map(row => `${row.conname}: ${row.definition}`);
const indexes = async () => (await rows("select indexname, indexdef from pg_indexes where tablename = 'shop_customer' and schemaname = current_schema() order by indexname"))
    .map(row => `${row.indexname}: ${String(row.indexdef).replace(/^CREATE (UNIQUE )?INDEX \S+ ON \S+ USING /, '$1')}`);
const ownObjects = async () => (await rows(`select 'trigger ' || tgname as name from pg_trigger where tgrelid = 'shop_customer'::regclass and not tgisinternal
    union all select 'function ' || proname from pg_proc where pronamespace = current_schema()::regnamespace order by name`)).map(row => row.name);
const differing = async () => (await rows('select count(*)::integer as rows from shop_customer where email is distinct from mail'))[0].rows;

// M7.12-AC-05
describe('The rename of a column in the phase start', () => {
    test('adds the new column with the type, the comment and the mandatory rule of the old one, copies the values, and keeps the old column as it is', async () => {
        await finishedBefore();

        const notices = await run(await upgrade(), phase('start'));

        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(await columns()).toEqual(['id not null', "mail not null default 'none'::character varying", 'note', 'r', 'email not null']);
        expect(await rows("select format_type(atttypid, atttypmod) as type, col_description(attrelid, attnum) as comment from pg_attribute where attrelid = 'shop_customer'::regclass and attname = 'email'"))
            .toEqual([{ type: 'character varying(100)', comment: 'Where the shop writes to' }]);
        expect(await differing()).toBe(0);
        expect(await rows("select email from shop_customer where id = 7")).toEqual([{ email: 'customer7@example.org' }]);
    });

    test('creates the trigger of MIG-Ace and its function, with the prefix of the ledger, and nothing else of that kind', async () => {
        await finishedBefore();

        await run(await upgrade(), phase('start'));

        expect(await ownObjects()).toEqual(['function mig_sync_shop_customer_mail', 'trigger mig_sync_shop_customer_mail']);
    });

    test('makes the constraints and the indexes of the old column again on the new one, under names of MIG-Ace, and leaves the originals', async () => {
        await finishedBefore();

        await run(await upgrade(), phase('start'));

        const named = (list: string[]) => list.map(each => each.replace(/^mig_n_[0-9a-f]{24}: /, 'mig_n_…: ')).sort();
        expect(named(await constraints())).toEqual([
            "ck_shop_customer_mail: CHECK (((mail)::text <> ''::text))",
            "mig_n_…: CHECK (((email)::text <> ''::text))",
            'mig_n_…: UNIQUE (email)',
            'mig_n_…: UNIQUE (note, email)',
            'shop_customer_pkey: PRIMARY KEY (id)',
            'uq_note_mail: UNIQUE (note, mail)',
            'uq_shop_customer_mail: UNIQUE (mail)',
        ]);
        expect(named((await indexes()).filter(each => / btree \((lower|note\))/.test(each)))).toEqual([
            'ix_shop_customer_mail: btree (lower((mail)::text))',
            "ix_shop_customer_note: btree (note) WHERE ((mail)::text <> 'x'::text)",
            'mig_n_…: btree (lower((email)::text))',
            "mig_n_…: btree (note) WHERE ((email)::text <> 'x'::text)",
        ]);
    });

    test('keeps both columns the same for what each version of the application writes afterwards', async () => {
        await finishedBefore();
        await run(await upgrade(), phase('start'));

        // The older version knows mail, the new one email.
        await exec("insert into shop_customer (id, mail) values (1001, 'old@example.org')");
        await exec("insert into shop_customer (id, email) values (1002, 'new@example.org')");
        await exec("update shop_customer set mail = 'old-changed@example.org' where id = 1");
        await exec("update shop_customer set email = 'new-changed@example.org' where id = 2");
        await exec("update shop_customer set note = 'untouched' where id = 3");

        expect(await rows('select id, mail, email from shop_customer where id in (1, 2, 3, 1001, 1002) order by id')).toEqual([
            { id: 1, mail: 'old-changed@example.org', email: 'old-changed@example.org' },
            { id: 2, mail: 'new-changed@example.org', email: 'new-changed@example.org' },
            { id: 3, mail: 'customer3@example.org', email: 'customer3@example.org' },
            { id: 1001, mail: 'old@example.org', email: 'old@example.org' },
            { id: 1002, mail: 'new@example.org', email: 'new@example.org' },
        ]);
        expect(await differing()).toBe(0);
    });

    test('can be run again: a second start finds nothing to do', async () => {
        await finishedBefore();
        await run(await upgrade(), phase('start'));

        const again = await run(await upgrade(), phase('start'));

        expect(again.filter(notice => /: done$|FAILED/.test(notice))).toEqual([]);
    });
});

// M7.12-AC-05
describe('The rename of a column in the phase finish', () => {
    test('removes the trigger, its function and the old column, moves the default, and gives the copies the names of the originals', async () => {
        await finishedBefore();
        await run(await upgrade(), phase('start'));

        const notices = await run(await upgrade(), phase('finish'));

        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(await ownObjects()).toEqual([]);
        expect(await columns()).toEqual(['id not null', 'note', 'r', "email not null default 'none'::character varying"]);
        expect(await constraints()).toEqual([
            "ck_shop_customer_mail: CHECK (((email)::text <> ''::text))",
            'shop_customer_pkey: PRIMARY KEY (id)',
            'uq_note_mail: UNIQUE (note, email)',
            'uq_shop_customer_mail: UNIQUE (email)',
        ]);
        expect((await indexes()).filter(each => / btree \((lower|note\))/.test(each))).toEqual([
            'ix_shop_customer_mail: btree (lower((email)::text))',
            "ix_shop_customer_note: btree (note) WHERE ((email)::text <> 'x'::text)",
        ]);
        expect(await rows('select count(*)::integer as rows from shop_customer where email is null')).toEqual([{ rows: 0 }]);
    });

    test('leaves the schema that a plain rename leaves: the same tables, constraints and indexes, by the comparison of the proof', async () => {
        await finishedBefore();
        await run(await upgrade(), phase('start'));
        await run(await upgrade(), phase('finish'));
        const inPhases = await model();
        // The same snippets in a project without rolling upgrades: one statement.
        await empty(...TABLES);
        await run(await scriptWith(RENAME));
        const plain = await model();

        expect(differencesText(compare(plain, inPhases))).toBe('');
        expect(plain.tables[0].columns.map(column => column.name).sort()).toEqual(['email', 'id', 'note', 'r']);
    });

    test('is what a run without a phase does too, in one go', async () => {
        await finishedBefore();
        await run(await upgrade());
        const whole = await model();
        await empty(...TABLES);
        await run(await scriptWith(RENAME));

        expect(differencesText(compare(await model(), whole))).toBe('');
        expect(await ownObjects()).toEqual([]);
    });

    test('keeps a sequence that gives the old column its values: it belongs to the new column afterwards', async () => {
        await finishedBefore('create table shop_customer (id bigint primary key, number serial, note text)', "insert into shop_customer (id) values (1), (2)");
        const snippets = { ...BEFORE, '20260302-0900-a': ['parts:', '  - rename:', '      column-rename: { table: shop_customer, from: number, to: customer_number }'] };
        await run(await upgrade(snippets), phase('start'));
        await exec('insert into shop_customer (id) values (3)');

        await run(await upgrade(snippets), phase('finish'));
        await exec('insert into shop_customer (id) values (4)');

        expect(await rows('select id, customer_number from shop_customer order by id')).toEqual([
            { id: 1, customer_number: 1 }, { id: 2, customer_number: 2 }, { id: 3, customer_number: 3 }, { id: 4, customer_number: 4 },
        ]);
        expect(await rows("select pg_get_serial_sequence('shop_customer', 'customer_number') is not null as owned")).toEqual([{ owned: true }]);
    });
});

describe('The rename of a column with more to it', () => {
    test('gives the new column the collation of the old one', async () => {
        await finishedBefore('create table shop_customer (id bigint primary key, mail varchar(100) collate "C", note text)');

        await run(await upgrade(), phase('start'));

        expect(await rows("select a.attname, c.collname from pg_attribute a join pg_collation c on c.oid = a.attcollation where a.attrelid = 'shop_customer'::regclass and a.attname in ('mail', 'email') order by a.attname"))
            .toEqual([{ attname: 'email', collname: 'C' }, { attname: 'mail', collname: 'C' }]);
    });

    test('makes a foreign key of the old column again on the new one, and it has the name of the original after finish', async () => {
        await finishedBefore('create table shop_group (code text primary key)', "insert into shop_group values ('a')",
            'create table shop_customer (id bigint primary key, group_code text constraint fk_customer_group references shop_group (code) on delete cascade)', "insert into shop_customer values (1, 'a')");
        const snippets = { ...BEFORE, '20260302-0900-a': ['parts:', '  - rename:', '      column-rename: { table: shop_customer, from: group_code, to: customer_group }'] };
        const keys = async () => (await rows("select conname, pg_get_constraintdef(oid) as definition from pg_constraint where conrelid = 'shop_customer'::regclass and contype = 'f' order by 2"))
            .map(row => `${String(row.conname).replace(/^mig_n_[0-9a-f]{24}$/, 'mig_n_…')}: ${row.definition}`);

        await run(await upgrade(snippets), phase('start'));
        expect(await keys()).toEqual([
            'mig_n_…: FOREIGN KEY (customer_group) REFERENCES shop_group(code) ON DELETE CASCADE',
            'fk_customer_group: FOREIGN KEY (group_code) REFERENCES shop_group(code) ON DELETE CASCADE',
        ]);
        await run(await upgrade(snippets), phase('finish'));

        expect(await keys()).toEqual(['fk_customer_group: FOREIGN KEY (customer_group) REFERENCES shop_group(code) ON DELETE CASCADE']);
    });

    test('copies the values in portions, each committed on its own: the rows of a table of many blocks are written by more than one transaction', async () => {
        await finishedBefore('create table shop_customer (id bigint primary key, mail text not null, note text)',
            "insert into shop_customer (id, mail, note) select n, 'customer ' || n, repeat('x', 100) from generate_series(1, 20000) as n");
        expect((await rows("select pg_relation_size('shop_customer') / current_setting('block_size')::bigint as blocks"))[0].blocks).toBeGreaterThan(128);

        await run(await upgrade(), phase('start'));

        expect(await differing()).toBe(0);
        expect(Number((await rows('select count(distinct xmin::text)::integer as transactions from shop_customer'))[0].transactions)).toBeGreaterThan(2);
    });

    test('copies the values of a table in partitions too, where the portions by blocks reach only the first blocks of every partition', async () => {
        await finishedBefore('create table shop_customer (id bigint, mail text not null, note text) partition by range (id)',
            'create table shop_customer_low partition of shop_customer for values from (0) to (100000)', 'create table shop_customer_high partition of shop_customer for values from (100000) to (200000)',
            "insert into shop_customer (id, mail, note) select n, 'c' || n, repeat('x', 100) from generate_series(1, 20000) as n", "insert into shop_customer (id, mail) values (150000, 'high')");
        expect((await rows("select pg_relation_size('shop_customer_low') / current_setting('block_size')::bigint as blocks"))[0].blocks).toBeGreaterThan(128);

        await run(await upgrade(), phase('start'));

        expect(await differing()).toBe(0);
        expect(await rows('select count(*)::integer as rows from shop_customer where email is not null')).toEqual([{ rows: 20001 }]);
    });
});

describe('The rename of a column that may be empty', () => {
    const NULLABLE = ['create table shop_customer (id bigint primary key, mail varchar(100), note text)', "insert into shop_customer (id, mail) values (1, 'a@example.org'), (2, null)"];

    test('leaves the new column one that may be empty, and takes an empty value from either version', async () => {
        await finishedBefore(...NULLABLE);
        await run(await upgrade(), phase('start'));

        await exec('update shop_customer set mail = null where id = 1');
        await exec("update shop_customer set email = 'b@example.org' where id = 2");
        await exec('insert into shop_customer (id) values (3)');

        expect(await columns()).toEqual(['id not null', 'mail', 'note', 'r', 'email']);
        expect(await rows('select id, mail, email from shop_customer order by id')).toEqual([
            { id: 1, mail: null, email: null }, { id: 2, mail: 'b@example.org', email: 'b@example.org' }, { id: 3, mail: null, email: null },
        ]);
    });
});

describe('A rename that a rolling upgrade cannot make by way of a second column', () => {
    const refusal = async (tables: string[], from: string, to = 'renamed') => {
        await finishedBefore(...tables);
        const snippets = { ...BEFORE, '20260302-0900-a': ['parts:', '  - rename:', `      column-rename: { table: shop_customer, from: ${from}, to: ${to} }`] };
        return (await runFailing(await upgrade(snippets), phase('start'))).error.replace(/^.*?: column-rename/, 'column-rename');
    };
    const WAY_OUT = 'Rename it with the application stopped, in a native part.';

    test('stops at its first step and says why: a column of the primary key, an identity column, a column that another table refers to', async () => {
        expect(await refusal(['create table shop_customer (id bigint primary key, note text)'], 'id'))
            .toBe(`column-rename shop_customer.id to renamed: the column is in the primary key of the table. A rolling upgrade cannot rename it by way of a second column. ${WAY_OUT}`);
        expect(await refusal(['create table shop_customer (id bigint primary key, number bigint generated always as identity)'], 'number'))
            .toBe('column-rename shop_customer.number to renamed: the column is an identity column or one that the database computes. '
                + `A rolling upgrade renames a column by way of a second one, which such a column cannot have. ${WAY_OUT}`);
        expect(await refusal(['create table shop_customer (id bigint primary key, code text unique)', 'create table shop_order (id bigint primary key, customer_code text references shop_customer (code))'], 'code'))
            .toBe(`column-rename shop_customer.code to renamed: a foreign key of another table refers to the column. A rolling upgrade cannot rename it by way of a second column. ${WAY_OUT}`);
    });

    test('stops when the column is not there, or the new name is taken, and changes nothing', async () => {
        const table = 'create table shop_customer (id bigint primary key, mail text, note text)';

        expect(await refusal([table], 'post')).toBe('column-rename shop_customer.post to renamed: the table has no column post.');
        expect(await refusal([table], 'mail', 'note')).toBe('column-rename shop_customer.mail to note: the table has the column note already.');
        expect(await ownObjects()).toEqual([]);
    });
});
