import { describe, expect, test } from 'vitest';
import { compare, differencesText } from '@openbrod/migace-core';
import { fingerprintOf } from '@openbrod/migace-postgresql';
import { nameBetweenThePhases, nameBetweenThePhasesBefore, nameBetweenThePhasesSql } from '../../generators/postgresql/rename-in-phases.js';
import { createScriptDatabase, leavingWhatItMade, scriptWith } from './support.js';

const { empty, exec, model, rows, run, runFailing, schema } = createScriptDatabase();

/** The customers of a shop: the column `mail` is mandatory, has a default, two unique constraints and two indexes of the author. */
const TABLES = [
    "create table shop_customer (id bigint primary key, mail varchar(100) not null default 'none', note text, constraint uq_shop_customer_mail unique (mail), "
    + 'constraint uq_note_mail unique (note, mail))',
    'create index ix_shop_customer_mail on shop_customer (mail desc, note)',
    'create index ix_shop_customer_note on shop_customer (note) include (mail) where id > 0',
    "comment on column shop_customer.mail is 'Where the shop writes to'",
    "insert into shop_customer (id, mail, note) select n, 'customer' || n || '@example.org', 'n' || n from generate_series(1, 300) as n",
];
const BEFORE = { '20260301-0900-r': ['parts:', '  - p:', '      do: alter table shop_customer add column r integer'] };
/** A rename that says nothing about its new column: the column alone, as the old one is. */
const RENAME = { ...BEFORE, '20260302-0900-a': ['parts:', '  - rename:', '      column-rename: { table: shop_customer, from: mail, to: email }'] };
/** The rename with what the new column has: everything that the old one has, with the new name in it. */
const NEW_COLUMN = [
    '      new-column:',
    "        - alter table shop_customer add column email varchar(100) not null default 'none'",
    '        - postgresql: create index ix_shop_customer_mail on shop_customer (email desc, note)',
    '        - postgresql: create index ix_shop_customer_note on shop_customer (note) include (email) where id > 0',
    '        - alter table shop_customer add constraint uq_shop_customer_mail unique (email)',
    '        - alter table shop_customer add constraint uq_note_mail unique (note, email)',
];
const DESCRIBED = { ...BEFORE, '20260302-0900-a': [...RENAME['20260302-0900-a'], ...NEW_COLUMN] };

const before = () => scriptWith(BEFORE, { ha: true });
/** The script of the upgrade. No `schema/` is given: the rename reads none. */
const upgrade = async (snippets: Record<string, string[]> = DESCRIBED) => scriptWith(snippets, { ha: true, compatible: [fingerprintOf(await before())!] });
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
    test('adds the new column with the type and the mandatory rule that the part says and the comment of the old one, copies the values, and keeps the old column as it is', async () => {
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

        expect(await ownObjects()).toEqual(['function mig_sync_shop_customer_mail', 'trigger ~mig_sync_shop_customer_mail']);
    });

    // M7.21-AC-11
    test('builds the unique constraints and the indexes that the part gives the new column, under names of MIG-Ace, and leaves those of the old column', async () => {
        await finishedBefore();

        await run(await upgrade(), phase('start'));

        const named = (list: string[]) => list.map(each => each.replace(/^mig_n_[0-9a-f]{8}_\w+: /, 'mig_n_…: ')).sort();
        expect(named(await constraints())).toEqual([
            'mig_n_…: UNIQUE (email)',
            'mig_n_…: UNIQUE (note, email)',
            'shop_customer_pkey: PRIMARY KEY (id)',
            'uq_note_mail: UNIQUE (note, mail)',
            'uq_shop_customer_mail: UNIQUE (mail)',
        ]);
        expect(named((await indexes()).filter(each => !/pkey|uq_|UNIQUE/i.test(each)))).toEqual([
            'ix_shop_customer_mail: btree (mail DESC, note)',
            'ix_shop_customer_note: btree (note) INCLUDE (mail) WHERE (id > 0)',
            'mig_n_…: btree (email DESC, note)',
            'mig_n_…: btree (note) INCLUDE (email) WHERE (id > 0)',
        ]);
        expect(await rows('select count(*)::integer as invalid from pg_index where not indisvalid')).toEqual([{ invalid: 0 }]);
    });

    // M7.17-AC-14, M7.21-AC-11
    test('works in this order: the column, the trigger, the indexes and unique constraints while the column is empty, the copy, the mandatory rule', async () => {
        await finishedBefore();

        await run(await upgrade(), phase('start'));

        const steps = (await rows("select sql from mig_part_run where part = 'rename' and state = 'done' order by step")).map(row => String(row.sql)
            .replace(/mig_n_[0-9a-f]{8}_\w+/g, 'mig_n_…').replace(/\n[\s\S]*$/, ' …'));
        expect(steps).toEqual([
            'do $migace$ …',
            'create function mig_sync_shop_customer_mail() returns trigger language plpgsql as $migace_sync$ …',
            "create trigger \"~mig_sync_shop_customer_mail\" before insert or update on shop_customer for each row execute function mig_sync_shop_customer_mail('mail', 'email')",
            // The names of the list that the old column has, kept for the phase finish.
            'do $migace$ …',
            'create index concurrently if not exists mig_n_… on shop_customer (email desc, note)',
            'create index concurrently if not exists mig_n_… on shop_customer (note) include (email) where id > 0',
            'create unique index concurrently if not exists mig_n_… on shop_customer (email)',
            'alter table shop_customer add constraint mig_n_… unique using index mig_n_…',
            'create unique index concurrently if not exists mig_n_… on shop_customer (note, email)',
            'alter table shop_customer add constraint mig_n_… unique using index mig_n_…',
            'do $migace$ …',
            'do $migace$ …',
            'do $migace$ …',
            'alter table shop_customer add constraint mig_sync_shop_customer_mail_set check (email is not null) not valid',
            'alter table shop_customer validate constraint mig_sync_shop_customer_mail_set',
            'alter table shop_customer alter column email set not null',
            'alter table shop_customer drop constraint mig_sync_shop_customer_mail_set',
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

    // M7.40-AC-16: PostgreSQL fires the before triggers of a row in the order of their names, and the trigger of MIG-Ace came
    // before set_…, trg_… and update_…: it carried a value over, and then the trigger of the application changed one of the two.
    test('its trigger fires behind the triggers of the application, whatever their names are: what such a trigger makes of a row is in both columns', async () => {
        const LOWER = ["create function lower_mail() returns trigger language plpgsql as $$ begin new.mail := lower(new.mail); return new; end $$",
            'create trigger set_lower_mail before insert or update on shop_customer for each row execute function lower_mail()'];
        await finishedBefore(...TABLES, ...LOWER);
        await run(await upgrade(), phase('start'));

        await exec("update shop_customer set mail = 'LOUD@EXAMPLE.ORG' where id = 1");
        await exec("insert into shop_customer (id, mail) values (1001, 'NEW@EXAMPLE.ORG')");

        expect(await rows('select id, mail, email from shop_customer where id in (1, 1001) order by id')).toEqual([
            { id: 1, mail: 'loud@example.org', email: 'loud@example.org' }, { id: 1001, mail: 'new@example.org', email: 'new@example.org' }]);
        expect(await differing()).toBe(0);
        // The order in which PostgreSQL fires them is that of their names as bytes.
        expect((await rows(`select tgname::text as name from pg_trigger where tgrelid = 'shop_customer'::regclass and not tgisinternal order by tgname collate "C"`)).map(row => row.name).at(-1))
            .toBe('~mig_sync_shop_customer_mail');
    });

    test('stops before it changes anything where a trigger of the application would still fire later, and names it', async () => {
        await finishedBefore(...TABLES, "create function noted() returns trigger language plpgsql as $$ begin return new; end $$",
            'create trigger "~~last" before update on shop_customer for each row execute function noted()');

        const { error } = await runFailing(await upgrade(), phase('start'));

        expect(error.replace(/^.*?: column-rename/, 'column-rename')).toBe('column-rename shop_customer.mail to email: the trigger ~~last of the table fires behind the trigger with which the rename keeps its two columns the same, '
            + 'because PostgreSQL fires the triggers of a row in the order of their names. What it writes into one of the two columns would not reach the other. Give it a name that sorts before ~mig_sync_shop_customer_mail.');
        expect(await columns()).not.toContain("email not null default 'none'::character varying");
    });

    test('the phase finish looks again: a trigger that came to the table between the phases and fires later stops it before the old column goes', async () => {
        await finishedBefore();
        await run(await upgrade(), phase('start'));
        await exec("create function noted() returns trigger language plpgsql as $$ begin return new; end $$");
        await exec('create trigger "~~late" before update on shop_customer for each row execute function noted()');

        const { error } = await runFailing(await upgrade(), phase('finish'));

        expect(error).toContain('the trigger ~~late of the table fires behind the trigger with which the rename keeps its two columns the same');
        expect(await columns()).toContain("mail not null default 'none'::character varying");
    });

    test('a trigger that fires for a statement, or after the row is written, changes no column and stops nothing, whatever its name is', async () => {
        await finishedBefore(...TABLES, "create function noted() returns trigger language plpgsql as $$ begin return null; end $$",
            'create trigger "~~statement" before update on shop_customer for each statement execute function noted()',
            'create trigger "~~after" after update on shop_customer for each row execute function noted()');

        await run(await upgrade(), phase('start'));

        expect((await columns()).filter(column => column.startsWith('email'))).toHaveLength(1);
    });

    // Found by the tester on 2 January 2027: the look stopped at three triggers that cannot do anything, and missed one of a partition.
    test.each([
        ['is switched off', 'create trigger "~~z" before update on shop_customer for each row execute function noted()', 'alter table shop_customer disable trigger "~~z"'],
        ['fires for rows of a replication alone', 'create trigger "~~z" before update on shop_customer for each row execute function noted()', 'alter table shop_customer enable replica trigger "~~z"'],
        ['fires when a row is deleted, and for nothing else', 'create trigger "~~z" before delete on shop_customer for each row execute function noted()', 'select 1'],
    ])('a later trigger that %s stops nothing', async (_, create, set) => {
        await finishedBefore(...TABLES, "create function noted() returns trigger language plpgsql as $$ begin return coalesce(new, old); end $$", create, set);

        await run(await upgrade(), phase('start'));

        expect((await columns()).filter(column => column.startsWith('email'))).toHaveLength(1);
    });

    test('a later trigger that hangs on one partition alone stops the start too, with its name and its partition', async () => {
        await finishedBefore('create table shop_customer (id bigint not null, mail varchar(100), note text) partition by range (id)',
            'create table shop_customer_low partition of shop_customer for values from (0) to (1000)', 'create table shop_customer_high partition of shop_customer for values from (1000) to (2000)',
            "create function noted() returns trigger language plpgsql as $$ begin return new; end $$",
            'create trigger "~~z" before update on shop_customer_high for each row execute function noted()');
        const snippets = { ...BEFORE, '20260302-0900-a': ['parts:', '  - rename:', '      column-rename: { table: shop_customer, from: mail, to: email }'] };

        const { error } = await runFailing(await upgrade(snippets), phase('start'));

        expect(error).toContain('column-rename shop_customer.mail to email: the trigger ~~z of the partition shop_customer_high fires behind the trigger with which the rename keeps its two columns the same');
    });

    test('the phase finish takes the trigger away also under the name that a start of an older build gave it, without the sign', async () => {
        await finishedBefore();
        await run(await upgrade(), phase('start'));
        await exec('alter trigger "~mig_sync_shop_customer_mail" on shop_customer rename to mig_sync_shop_customer_mail');

        await run(await upgrade(), phase('finish'));

        expect(await ownObjects()).toEqual([]);
    });

    test('can be run again: a second start finds nothing to do', async () => {
        await finishedBefore();
        await run(await upgrade(), phase('start'));

        const again = await run(await upgrade(), phase('start'));

        expect(again.filter(notice => /: done$|FAILED/.test(notice))).toEqual([]);
    });
});

// M7.12-AC-05
// M7.39-AC-04: before, the trigger stayed when the copy stopped, and with a type that it could not compare every write of the older version failed from then on.
describe('A rename whose phase start stops at a step', () => {
    /** The rename with a check that one row of before does not pass: the copy stops at that row. */
    const CHECKED = { ...BEFORE, '20260302-0900-a': [...RENAME['20260302-0900-a'], '      new-column:', "        - alter table shop_customer add column email varchar(100) not null default 'none'",
        "        - alter table shop_customer add constraint ck_customer_email check (email like '%@%')"] };
    const stoppedAtTheCopy = async () => {
        await finishedBefore();
        await exec("update shop_customer set mail = 'no address' where id = 7");
        return runFailing(await upgrade(CHECKED), phase('start'));
    };

    test('leaves nothing of the rename behind: the trigger, its function and the new column go, and the older version writes as before', async () => {
        const { error, notices } = await stoppedAtTheCopy();

        expect(error).toContain('ck_customer_email');
        expect(await ownObjects()).toEqual([]);
        expect(await columns()).toEqual(['id not null', "mail not null default 'none'::character varying", 'note', 'r']);
        expect(notices).toContain('20260302-0900-a, part rename: what its steps before had made is taken away again. The part starts at its first step when it runs again.');
        await exec("insert into shop_customer (id, mail) values (1001, 'old@example.org')");
        await exec("update shop_customer set mail = 'old-changed@example.org' where id = 1");
        expect(await rows('select mail from shop_customer where id in (1, 1001) order by id')).toEqual([{ mail: 'old-changed@example.org' }, { mail: 'old@example.org' }]);
    });

    test('says in the log what it took away, and the ledger keeps every try', async () => {
        await stoppedAtTheCopy();

        expect(await rows("select event, part, message ~ '^\\S+ \\d+$' as names_the_try from mig_log where event = 'undone'")).toEqual([{ event: 'undone', part: 'rename', names_the_try: true }]);
        expect((await rows("select state, count(*)::integer as tries from mig_part_run where part = 'rename' group by state order by state"))).toEqual([{ state: 'done', tries: 6 }, { state: 'failed', tries: 1 }]);
    });

    test('starts again at its first step when the row is repaired, and ends as a rename that never stopped', async () => {
        await stoppedAtTheCopy();
        await exec("update shop_customer set mail = 'customer7@example.org' where id = 7");

        const notices = await run(await upgrade(CHECKED), phase('start'));

        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(await ownObjects()).toEqual(['function mig_sync_shop_customer_mail', 'trigger ~mig_sync_shop_customer_mail']);
        expect(await differing()).toBe(0);
        expect((await run(await upgrade(CHECKED), phase('finish'))).filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(await columns()).toEqual(['id not null', 'note', 'r', "email not null default 'none'::character varying"]);
    });

    test('keeps what it made where the database refuses to take it away, says why, and goes on at the step that stopped when it runs again', async () => {
        // The table has the new column already, empty, and a view of somebody reads it: the rename takes the column, and cannot drop it.
        await finishedBefore(TABLES[0].replace('note text,', 'note text, email varchar(100),'), ...TABLES.slice(1), 'create view v_mails as select email from shop_customer');
        await exec("update shop_customer set mail = 'no address' where id = 7");

        const { notices } = await runFailing(await upgrade(CHECKED), phase('start'));

        expect(notices.filter(notice => /taken away/.test(notice))).toEqual([expect.stringMatching(
            /^20260302-0900-a, part rename: what its steps before had made could not be taken away \(cannot drop column email of table shop_customer because other objects depend on it\)\. It stays, and the part goes on at this step when it runs again\.$/)]);
        expect(await ownObjects()).toEqual(['function mig_sync_shop_customer_mail', 'trigger ~mig_sync_shop_customer_mail']);
        expect(await rows("select event from mig_log where event in ('undone', 'not undone')")).toEqual([{ event: 'not undone' }]);

        await exec("update shop_customer set mail = 'customer7@example.org' where id = 7");
        expect((await run(await upgrade(CHECKED), phase('start'))).filter(notice => /FAILED|starts again/.test(notice))).toEqual([]);
        expect(await differing()).toBe(0);
        // Every step once, and the copy a second time.
        expect(await rows("select count(*) filter (where tries = 2)::integer as twice, max(tries)::integer as most from "
            + "(select step, count(*) as tries from mig_part_run where part = 'rename' group by step) as each")).toEqual([{ twice: 1, most: 2 }]);
    });

    test('keeps everything where the step of the phase finish stops: the new version writes the new column already', async () => {
        await finishedBefore();
        await run(await upgrade(), phase('start'));
        // A trigger of somebody else that names the old column stops the step that drops it.
        await exec('create function note_it() returns trigger language plpgsql as $$ begin return new; end $$');
        await exec('create trigger watches_mail before update of mail on shop_customer for each row execute function note_it()');
        await exec("insert into shop_customer (id, email) values (1002, 'new@example.org')");

        const { notices } = await runFailing(await upgrade(), phase('finish'));

        expect(notices.filter(notice => /taken away again/.test(notice))).toEqual([]);
        expect(await ownObjects()).toEqual(['function mig_sync_shop_customer_mail', 'function note_it', 'trigger watches_mail', 'trigger ~mig_sync_shop_customer_mail']);
        expect(await rows('select mail, email from shop_customer where id = 1002')).toEqual([{ mail: 'new@example.org', email: 'new@example.org' }]);
        expect(await rows("select count(*)::integer as n from mig_log where event = 'undone'")).toEqual([{ n: 0 }]);
    });
});

describe('The rename of a column in the phase finish', () => {
    test('removes the trigger, its function and the old column, sets the default, and gives what start built the names that the part says', async () => {
        await finishedBefore();
        await run(await upgrade(), phase('start'));

        const notices = await run(await upgrade(), phase('finish'));

        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(await ownObjects()).toEqual([]);
        expect(await columns()).toEqual(['id not null', 'note', 'r', "email not null default 'none'::character varying"]);
        expect(await constraints()).toEqual([
            'shop_customer_pkey: PRIMARY KEY (id)',
            'uq_note_mail: UNIQUE (note, email)',
            'uq_shop_customer_mail: UNIQUE (email)',
        ]);
        expect((await indexes()).filter(each => !/pkey|uq_/.test(each))).toEqual([
            'ix_shop_customer_mail: btree (email DESC, note)',
            'ix_shop_customer_note: btree (note) INCLUDE (email) WHERE (id > 0)',
        ]);
        expect(await rows('select count(*)::integer as rows from shop_customer where email is null')).toEqual([{ rows: 0 }]);
    });

    // Found by the tester on 2 January 2027: a table that is replicated by an index of the renamed column took no update and no
    // delete after finish. The index that is the identity of a row for a replica went with the old column, and the new one had no mark.
    test('gives the new index the mark of the old one: the index by which a replica finds a row, and the index by which the table is clustered', async () => {
        const marks = async () => (await rows(`select c.relname::text as index, i.indisreplident as identity, i.indisclustered as clustered, t.relreplident::text as table_says
            from pg_index i join pg_class c on c.oid = i.indexrelid join pg_class t on t.oid = i.indrelid
            where i.indrelid = 'shop_customer'::regclass and (i.indisreplident or i.indisclustered) order by 1`));
        await finishedBefore();
        await exec('alter table shop_customer replica identity using index uq_shop_customer_mail');
        await exec('alter table shop_customer cluster on ix_shop_customer_mail');
        const before = await marks();
        await run(await upgrade(), phase('start'));

        await run(await upgrade(), phase('finish'));

        expect(before).toEqual([{ index: 'ix_shop_customer_mail', identity: false, clustered: true, table_says: 'i' }, { index: 'uq_shop_customer_mail', identity: true, clustered: false, table_says: 'i' }]);
        expect(await marks()).toEqual(before);
        expect(await rows("select pg_get_indexdef('uq_shop_customer_mail'::regclass) ~ 'email' as of_the_new_column")).toEqual([{ of_the_new_column: true }]);
    });

    test('says so where the index of the identity went and the new column has none of that name: a rename without a description', async () => {
        await finishedBefore();
        await exec('alter table shop_customer replica identity using index uq_shop_customer_mail');
        await run(await upgrade(RENAME), phase('start'));

        const notices = await run(await upgrade(RENAME), phase('finish'));

        expect(notices.filter(notice => /replica/.test(notice))).toEqual(['column-rename shop_customer.mail to email: the index uq_shop_customer_mail, by which a replica found a row of the table, '
            + 'went with the old column, and the table has no index of that name now. Until it has a replica identity again, a table that publishes its changes takes no update and no delete.']);
    });

    // Found by the tester on 2 January 2027, "loses or damages data": rows that arrive by replication between the phases, or by a
    // load with the triggers off, do not run the trigger that keeps the two columns the same. The phase finish dropped the old
    // column, and the values that only it had were gone for good.
    test('stops before it drops anything where the two columns differ in a row, says in how many, and goes on when they are the same again', async () => {
        await finishedBefore();
        await run(await upgrade(), phase('start'));
        await exec("set session_replication_role = replica; update shop_customer set mail = 'late' || id || '@example.org' where id <= 3; set session_replication_role = origin");

        const { error } = await runFailing(await upgrade(), phase('finish'));

        expect(error.replace(/^.*?: column-rename/, 'column-rename')).toBe('column-rename shop_customer.mail to email: in 3 rows of the table the columns mail and email differ. '
            + 'Something wrote between the phases without the trigger that keeps them the same, as replication does and a load with the triggers off. '
            + 'The old column stays, and this step changed nothing: which of the two values is the right one, only you know. '
            + 'Make them the same in those rows, with the triggers of the table off where one of them writes such a column again, and run the phase finish again.');
        expect(await columns()).toContain("mail not null default 'none'::character varying");
        expect(await ownObjects()).not.toEqual([]);

        await exec('update shop_customer set email = mail where email is distinct from mail');
        await run(await upgrade(), phase('finish'));

        expect(await columns()).not.toContain("mail not null default 'none'::character varying");
        expect(await rows("select email from shop_customer where id = 1")).toEqual([{ email: 'late1@example.org' }]);
    });

    test('leaves the schema that a plain rename leaves: the same tables, constraints and indexes, by the comparison of the proof', async () => {
        await finishedBefore();
        await run(await upgrade(), phase('start'));
        await run(await upgrade(), phase('finish'));
        const inPhases = await model();
        // The same in a project without rolling upgrades: one statement for a rename that says nothing of its column.
        await empty(...TABLES);
        await run(await scriptWith(RENAME));
        const plain = await model();
        // And with the description, there too: the part means the same in every form.
        await empty(...TABLES);
        await run(await scriptWith(DESCRIBED));
        const plainDescribed = await model();

        expect(differencesText(compare(plain, inPhases))).toBe('');
        expect(differencesText(compare(plainDescribed, inPhases))).toBe('');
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

    // A part that was edited may have other steps than when it ran: a released rename that got its description later.
    test('is done for good: a later script, in which the part has its description and other steps, finds nothing to do', async () => {
        await finishedBefore();
        await run(await upgrade(RENAME), phase('start'));
        await run(await upgrade(RENAME), phase('finish'));
        const finished = [await columns(), await indexes()];

        const later = await run(await upgrade(DESCRIBED));

        expect(later).toEqual(['20260301-0900-r, part p: already done', expect.stringMatching(/^20260302-0900-a, part rename: already done, in another version than this script has/), 'Nothing to do.']);
        expect([await columns(), await indexes()]).toEqual(finished);
        // And the other way round: fewer steps than the part had when it ran.
        await finishedBefore();
        await run(await upgrade(DESCRIBED));
        expect(await run(await upgrade(RENAME))).toEqual(['20260301-0900-r, part p: already done', expect.stringMatching(/^20260302-0900-a, part rename: already done, in another version/), 'Nothing to do.']);
    });

    // The same without rolling upgrades: the second statement of a described rename drops what the description does not name, and must not meet a later index.
    test('is done for good as a plain rename too: with its description later, its second statement does not run', async () => {
        await empty(...TABLES);
        await run(await scriptWith(RENAME));
        await exec('create index ix_of_a_later_part on shop_customer (email, id)');

        const later = await run(await scriptWith(DESCRIBED));

        expect(later).toEqual(['20260301-0900-r, part p: already done', expect.stringMatching(/^20260302-0900-a, part rename: already done, in another version than this script has/), 'Nothing to do.']);
        expect(await indexes()).toContain('ix_of_a_later_part: btree (email, id)');
    });

    // A database that jumps over releases runs the rename and the snippets behind it in one go.
    test('gives way to an index or a unique constraint that a later part made under the name that the description has: its own one goes', async () => {
        const rename = [...RENAME['20260302-0900-a'], '      new-column:', '        - alter table shop_customer add column email varchar(100) not null',
            '        - create index ix_email_note on shop_customer (email, note)', '        - alter table shop_customer add constraint uq_email unique (email)'];
        const snippets = { ...BEFORE, '20260302-0900-a': rename, '20260303-0900-b': ['parts:',
            '  - index:', '      do: create index ix_email_note on shop_customer (email, note)',
            '  - unique:', '      do: alter table shop_customer add constraint uq_email unique (email)'] };
        await finishedBefore('create table shop_customer (id bigint primary key, mail varchar(100) not null, note text)', "insert into shop_customer (id, mail) values (1, 'a'), (2, 'b')");
        await run(await upgrade(snippets), phase('start'));

        const notices = await run(await upgrade(snippets), phase('finish'));

        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(await constraints()).toEqual(['shop_customer_pkey: PRIMARY KEY (id)', 'uq_email: UNIQUE (email)']);
        expect(await indexes()).toEqual(['ix_email_note: btree (email, note)', 'shop_customer_pkey: UNIQUE btree (id)', 'uq_email: UNIQUE btree (email)']);
    });

    // M7.21-AC-15, question 151 (e): a release renames a column with an index, a later release drops the index, and a database jumps over both.
    describe('and a later release that drops what the column had', () => {
        const LATER = { ...DESCRIBED, '20260303-0900-b': ['parts:',
            '  - index:', '      do: drop index ix_shop_customer_mail',
            '  - unique:', '      native:', '        postgresql: alter table shop_customer drop constraint uq_note_mail'] };
        const inFinish = { ...LATER, '20260303-0900-b': LATER['20260303-0900-b'].flatMap(line => (/do:|postgresql:/.test(line) ? [line, '      phase: finish'] : [line])) };
        const AFTER = {
            constraints: ['shop_customer_pkey: PRIMARY KEY (id)', 'uq_shop_customer_mail: UNIQUE (email)'],
            indexes: ['ix_shop_customer_note: btree (note) INCLUDE (email) WHERE (id > 0)'],
        };
        const now = async () => ({ constraints: await constraints(), indexes: (await indexes()).filter(each => !/pkey|uq_/.test(each)) });

        test('in one go: the rename gives the new column the index and the constraint, and the later parts drop them', async () => {
            await finishedBefore();

            const notices = await run(await upgrade(LATER));

            expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
            expect(await now()).toEqual(AFTER);
        });

        test('in two phases: the later parts drop those of the old column at start, and the phase finish does not give the new column what was dropped', async () => {
            await finishedBefore();
            await run(await upgrade(LATER), phase('start'));
            // Between the phases the new column has its own under names of MIG-Ace, and the old column has lost the two.
            expect((await constraints()).filter(each => !/^mig_n_/.test(each))).toEqual(['shop_customer_pkey: PRIMARY KEY (id)', 'uq_shop_customer_mail: UNIQUE (mail)']);

            const notices = await run(await upgrade(LATER), phase('finish'));

            expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
            expect(await now()).toEqual(AFTER);
            expect(await rows("select count(*)::integer as left_behind from pg_class where relnamespace = current_schema()::regnamespace and relname like 'mig\\_n\\_%'")).toEqual([{ left_behind: 0 }]);
        });

        test('in two phases, with the later parts in the phase finish: they drop what the rename has just given its names', async () => {
            await finishedBefore();
            await run(await upgrade(inFinish), phase('start'));

            const notices = await run(await upgrade(inFinish), phase('finish'));

            expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
            expect(await now()).toEqual(AFTER);
        });

        test('an index that the description adds and the old column never had is kept: nobody dropped it', async () => {
            const more = { ...BEFORE, '20260302-0900-a': [...DESCRIBED['20260302-0900-a'], '        - create index ix_new_for_email on shop_customer (email, id)'] };
            await finishedBefore();
            await run(await upgrade(more), phase('start'));

            await run(await upgrade(more), phase('finish'));

            expect(await indexes()).toContain('ix_new_for_email: btree (email, id)');
        });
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

        await run(await upgrade(RENAME), phase('start'));

        expect(await rows("select a.attname, c.collname from pg_attribute a join pg_collation c on c.oid = a.attcollation where a.attrelid = 'shop_customer'::regclass and a.attname in ('mail', 'email') order by a.attname"))
            .toEqual([{ attname: 'email', collname: 'C' }, { attname: 'mail', collname: 'C' }]);
    });

    // M7.39-AC-03: the equality of a type calls 1.0 and 1.00 equal, and json has none. A rename carries what was written.
    test.each([
        ['numeric', "'1.0'", "'1.00'", '1.00'],
        ['json', `'{"a": 1}'`, `'{"a":1}'`, '{"a":1}'],
    ])('carries a value of the type %s that is written again in another form, by either version, and copies the rows of before', async (type, first, again, expected) => {
        await finishedBefore(`create table shop_customer (id bigint primary key, mail ${type}, note text)`, `insert into shop_customer (id, mail) select n, ${first} from generate_series(1, 3) as n`);
        await run(await upgrade(RENAME), phase('start'));

        await exec(`update shop_customer set mail = ${again} where id = 1`);
        await exec(`update shop_customer set email = ${again} where id = 2`);

        expect(await rows('select id, mail::text as mail, email::text as email from shop_customer order by id')).toEqual([
            { id: 1, mail: expected, email: expected }, { id: 2, mail: expected, email: expected }, { id: 3, mail: first.slice(1, -1), email: first.slice(1, -1) },
        ]);
    });

    test('makes a foreign key of the old column again on the new one, and it has the name of the original after finish', async () => {
        await finishedBefore('create table shop_group (code text primary key)', "insert into shop_group values ('a')",
            'create table shop_customer (id bigint primary key, group_code text constraint fk_customer_group references shop_group (code) on delete cascade)', "insert into shop_customer values (1, 'a')");
        const snippets = { ...BEFORE, '20260302-0900-a': ['parts:', '  - rename:', '      column-rename: { table: shop_customer, from: group_code, to: customer_group }'] };
        const keys = async () => (await rows("select conname, pg_get_constraintdef(oid) as definition from pg_constraint where conrelid = 'shop_customer'::regclass and contype = 'f' order by 2"))
            .map(row => `${String(row.conname).replace(/^mig_n_[0-9a-f]{8}_\w+$/, 'mig_n_…')}: ${row.definition}`);

        await run(await upgrade(snippets), phase('start'));
        expect(await keys()).toEqual([
            'mig_n_…: FOREIGN KEY (customer_group) REFERENCES shop_group(code) ON DELETE CASCADE',
            'fk_customer_group: FOREIGN KEY (group_code) REFERENCES shop_group(code) ON DELETE CASCADE',
        ]);
        await run(await upgrade(snippets), phase('finish'));

        expect(await keys()).toEqual(['fk_customer_group: FOREIGN KEY (customer_group) REFERENCES shop_group(code) ON DELETE CASCADE']);
    });

    // Found by the tester on 2 January 2027: one release adds a foreign key in its phase finish, the next one renames the column.
    // Who skips the first release gets the key between the two phases of the rename, when the copies are made already, and the
    // phase finish looked for a copy that nobody had made.
    test('makes a foreign key again in the phase finish that the old column got after the phase start', async () => {
        const tables = ['create table shop_group (code text primary key)', "insert into shop_group values ('a')",
            'create table shop_customer (id bigint primary key, group_code text)', "insert into shop_customer values (1, 'a')"];
        const snippets = { ...BEFORE, '20260302-0900-a': ['parts:', '  - rename:', '      column-rename: { table: shop_customer, from: group_code, to: customer_group }'] };
        const keys = async () => (await rows("select conname, pg_get_constraintdef(oid) as definition from pg_constraint where conrelid = 'shop_customer'::regclass and contype = 'f' order by 2"))
            .map(row => `${row.conname}: ${row.definition}`);
        const LATE = 'alter table shop_customer add constraint fk_customer_group foreign key (group_code) references shop_group (code) on delete cascade';

        await finishedBefore(...tables);
        await run(await upgrade(snippets), phase('start'));
        await exec(LATE);
        await run(await upgrade(snippets), phase('finish'));

        expect(await keys()).toEqual(['fk_customer_group: FOREIGN KEY (customer_group) REFERENCES shop_group(code) ON DELETE CASCADE']);
        expect(await rows('select customer_group from shop_customer')).toEqual([{ customer_group: 'a' }]);
    });

    test('copies the values in portions, each committed on its own: the rows of a table of many blocks are written by more than one transaction', async () => {
        await finishedBefore('create table shop_customer (id bigint primary key, mail text not null, note text)',
            "insert into shop_customer (id, mail, note) select n, 'customer ' || n, repeat('x', 100) from generate_series(1, 20000) as n");
        expect((await rows("select pg_relation_size('shop_customer') / current_setting('block_size')::bigint as blocks"))[0].blocks).toBeGreaterThan(128);

        await run(await upgrade(RENAME), phase('start'));

        expect(await differing()).toBe(0);
        expect(Number((await rows('select count(distinct xmin::text)::integer as transactions from shop_customer'))[0].transactions)).toBeGreaterThan(2);
    });

    // M7.39-AC-05: a partitioned table has no blocks itself. The portions ended after the first, and one statement copied nearly every row.
    test('copies the values of a table in partitions partition by partition, down the tree, each in portions by its own blocks: no transaction holds more rows than a portion', async () => {
        await finishedBefore('create table shop_customer (id bigint, mail text not null, note text) partition by range (id)',
            'create table shop_customer_low partition of shop_customer for values from (0) to (100000)',
            'create table shop_customer_high partition of shop_customer for values from (100000) to (200000) partition by range (id)',
            'create table shop_customer_high_a partition of shop_customer_high for values from (100000) to (150000)',
            'create table shop_customer_high_b partition of shop_customer_high for values from (150000) to (200000)',
            "insert into shop_customer (id, mail, note) select n, 'c' || n, repeat('x', 100) from generate_series(1, 20000) as n",
            "insert into shop_customer (id, mail, note) select 100000 + n, 'a' || n, repeat('x', 100) from generate_series(1, 12000) as n",
            "insert into shop_customer (id, mail) values (150000, 'high')");
        const [{ blocks, in_a_block: inABlock }] = await rows(`select pg_relation_size('shop_customer_low') / current_setting('block_size')::bigint as blocks,
            (select max(n)::integer from (select count(*) as n from shop_customer group by tableoid, (ctid::text::point)[0]) as per_block) as in_a_block`);
        expect(Number(blocks)).toBeGreaterThan(128);

        await run(await upgrade(RENAME), phase('start'));

        expect(await differing()).toBe(0);
        expect(await rows('select count(*)::integer as rows from shop_customer where email is not null')).toEqual([{ rows: 32001 }]);
        const copied = await rows('select tableoid::regclass::text as leaf, count(distinct xmin::text)::integer as transactions, max(n)::integer as most from '
            + '(select tableoid, xmin, count(*) over (partition by tableoid, xmin::text) as n from shop_customer) as each group by tableoid order by 1');
        // A portion is 64 blocks of one partition.
        expect(copied.map(each => each.leaf)).toEqual(['shop_customer_high_a', 'shop_customer_high_b', 'shop_customer_low']);
        expect(copied.filter(each => Number(each.most) > 64 * Number(inABlock))).toEqual([]);
        expect(copied.map(each => Number(each.transactions) > 2)).toEqual([true, false, true]);
    });
});

describe('The rename of a column that may be empty', () => {
    const NULLABLE = ['create table shop_customer (id bigint primary key, mail varchar(100), note text)', "insert into shop_customer (id, mail) values (1, 'a@example.org'), (2, null)"];

    test('leaves the new column one that may be empty, and takes an empty value from either version', async () => {
        await finishedBefore(...NULLABLE);
        await run(await upgrade(RENAME), phase('start'));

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

    // Found by the tester on 2 January 2027, "loses or damages data": the rule that no room is booked twice went with the old column,
    // the description of the new column has no words for it, and the proof does not compare exclusion constraints. It was proven.
    test('stops at a column of an exclusion constraint, which would go with the old column, names the constraint, and changes nothing', async () => {
        const tables = ['create table shop_customer (id bigint primary key, days int4range not null, constraint no_room_twice exclude using gist (days with &&))'];

        expect(await refusal(tables, 'days', 'nights')).toBe('column-rename shop_customer.days to nights: the column is in the exclusion constraint no_room_twice. '
            + `A rename by way of a second column cannot build that constraint for the new column, and it would go with the old one. ${WAY_OUT}`);
        expect(await columns()).toEqual(['id not null', 'days not null', 'r']);
        expect((await constraints()).map(each => each.split(':')[0])).toContain('no_room_twice');
    });

    test('an exclusion constraint of other columns of the table stops nothing', async () => {
        await finishedBefore('create table shop_customer (id bigint primary key, days int4range not null, note text, constraint no_room_twice exclude using gist (days with &&))');

        await run(await upgrade({ ...BEFORE, '20260302-0900-a': ['parts:', '  - rename:', '      column-rename: { table: shop_customer, from: note, to: remark }'] }), phase('start'));

        expect(await columns()).toContain('remark');
    });

    test('stops when the column is not there, and changes nothing', async () => {
        expect(await refusal(['create table shop_customer (id bigint primary key, mail text, note text)'], 'post')).toBe('column-rename shop_customer.post to renamed: the table has no column post.');
        expect(await ownObjects()).toEqual([]);
    });

    test('stops when the new name is taken by a column of another type, or by one that holds values: nothing of it may be lost', async () => {
        const tables = ['create table shop_customer (id bigint primary key, mail varchar(100), note text, short varchar(100))', "insert into shop_customer (id, mail, short) values (1, 'a', null), (2, 'b', 'kept')"];

        expect(await refusal(tables, 'mail', 'note')).toBe('column-rename shop_customer.mail to note: the table has the column note already, as text. '
            + 'The rename takes a column that is there only when it has the type of mail, character varying(100).');
        expect(await refusal(tables, 'mail', 'short')).toBe('column-rename shop_customer.mail to short: the table has the column short already, and it holds values. '
            + 'The rename takes a column that is there only while it is empty.');
        expect(await rows('select id, short from shop_customer order by id')).toEqual([{ id: 1, short: null }, { id: 2, short: 'kept' }]);
        expect(await ownObjects()).toEqual([]);
    });

    // M7.21-AC-14
    test('stops when the description gives the new column another type than the old one has: that waits for a conversion of the values', async () => {
        await finishedBefore('create table shop_customer (id bigint primary key, mail varchar(100), note text)', "insert into shop_customer (id, mail) values (1, 'a')");
        const snippets = { ...BEFORE, '20260302-0900-a': [...RENAME['20260302-0900-a'], '      new-column:', '        - alter table shop_customer add column email varchar(200)'] };

        const { error } = await runFailing(await upgrade(snippets), phase('start'));

        expect(error.replace(/^.*?: column-rename/, 'column-rename')).toBe('column-rename shop_customer.mail to email: "new-column" gives the column the type character varying(200), and mail has the type character varying(100). '
            + 'A rename copies the values as they are. Give the new column the type of the old one, and change the type in a part of its own.');
        expect(await columns()).toEqual(['id not null', 'mail', 'note', 'r']);
        expect(await rows("select count(*)::integer as left_behind from pg_type where typname = 'migace_described'")).toEqual([{ left_behind: 0 }]);
        // The same where no older version runs: the plain rename is taken back with the statement that stops.
        await empty('create table shop_customer (id bigint primary key, mail varchar(100), note text)');
        expect((await runFailing(await scriptWith(snippets))).error).toContain('"new-column" gives the column the type character varying(200), and mail has the type character varying(100).');
    });
});

// M7.21-AC-13
describe('The rename of a column with a check constraint and an index that computes something', () => {
    const TABLES_WITH_MORE = [
        "create table shop_customer (id bigint primary key, mail varchar(100) not null, note text, constraint ck_mail check (mail <> ''), constraint ck_both check (mail <> note))",
        'create index ix_lower on shop_customer (lower(mail))',
        "create index ix_some on shop_customer (note) where mail <> 'x'",
        "insert into shop_customer (id, mail) values (1, 'A@example.org'), (2, 'b@example.org')",
    ];
    const WITH_MORE = { ...BEFORE, '20260302-0900-a': [...RENAME['20260302-0900-a'],
        '      new-column:',
        "        - alter table shop_customer add column email varchar(100) not null check (email <> '-')",
        "        - alter table shop_customer add constraint ck_mail check (email <> '')",
        '        - alter table shop_customer add constraint ck_both check (email <> note)',
        '        - postgresql: create index ix_lower on shop_customer (lower(email))',
        "        - postgresql: create index ix_some on shop_customer (note) where email <> 'x'",
    ] };
    const AFTER = {
        columns: ['id not null', 'note', 'r', 'email not null'],
        constraints: ["ck_both: CHECK (((email)::text <> note))", "ck_mail: CHECK (((email)::text <> ''::text))", "shop_customer_email_check: CHECK (((email)::text <> '-'::text))", 'shop_customer_pkey: PRIMARY KEY (id)'],
        indexes: ['ix_lower: btree (lower((email)::text))', "ix_some: btree (note) WHERE ((email)::text <> 'x'::text)"],
    };
    const now = async () => ({ columns: await columns(), constraints: await constraints(), indexes: (await indexes()).filter(each => !/pkey/.test(each)) });

    test('builds them as the part says: at start under names of MIG-Ace with the rows checked behind the copy, at finish under their names', async () => {
        await finishedBefore(...TABLES_WITH_MORE);

        const started = await run(await upgrade(WITH_MORE), phase('start'));

        expect(started.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect((await constraints()).filter(each => /^mig_n_/.test(each)).map(each => each.replace(/^mig_n_[0-9a-f]{8}_\w+: /, '')).sort())
            .toEqual(["CHECK (((email)::text <> ''::text))", "CHECK (((email)::text <> '-'::text))", 'CHECK (((email)::text <> note))']);
        expect(await rows("select count(*)::integer as unchecked from pg_constraint where conrelid = 'shop_customer'::regclass and not convalidated")).toEqual([{ unchecked: 0 }]);
        // A row of the older version is held to the check constraints of the new column too.
        await expect(exec("insert into shop_customer (id, mail) values (3, '-')")).rejects.toThrow(/violates check constraint "mig_n_/);

        await run(await upgrade(WITH_MORE), phase('finish'));

        expect(await now()).toEqual(AFTER);
    });

    test('leaves the same where no older version runs: the plain rename, and what the description names beside it', async () => {
        await empty(...TABLES_WITH_MORE);

        await run(await scriptWith(WITH_MORE));

        expect(await now()).toEqual({ ...AFTER, columns: ['id not null', 'email not null', 'note', 'r'] });
    });

    // M7.21-AC-14, M7.21-AC-15
    test('a description that says less than the old column has leaves less: the part decides, in both forms', async () => {
        const less = { ...BEFORE, '20260302-0900-a': [...RENAME['20260302-0900-a'], '      new-column:', "        - alter table shop_customer add column email varchar(100) default 'new'",
            '        - postgresql: create index ix_lower on shop_customer (lower(email))'] };
        const after = { constraints: ['shop_customer_pkey: PRIMARY KEY (id)'], indexes: ['ix_lower: btree (lower((email)::text))'] };
        await finishedBefore(...TABLES_WITH_MORE);

        await run(await upgrade(less));

        expect(await now()).toEqual({ ...after, columns: ['id not null', 'note', 'r', "email default 'new'::character varying"] });
        await empty(...TABLES_WITH_MORE);
        await run(await scriptWith(less));
        expect(await now()).toEqual({ ...after, columns: ['id not null', "email default 'new'::character varying", 'note', 'r'] });
    });

    test('without a description the column is built alone, and what the old one had is gone after finish', async () => {
        await finishedBefore(...TABLES_WITH_MORE);

        const notices = await run(await upgrade(RENAME));

        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(await now()).toEqual({ columns: ['id not null', 'note', 'r', 'email not null'], constraints: ['shop_customer_pkey: PRIMARY KEY (id)'], indexes: [] });
    });
});

// M7.17-AC-11
describe('The rename of a column whose new column the author added before, with its check constraint and its computed index', () => {
    const TABLES_WITH_MORE = [
        "create table shop_customer (id bigint primary key, mail varchar(100) not null, note text, constraint ck_mail check (mail <> ''))",
        'create index ix_lower on shop_customer (lower(mail))',
        "insert into shop_customer (id, mail) values (1, 'A@example.org'), (2, 'b@example.org')",
    ];
    const BY_HAND = {
        ...BEFORE,
        '20260302-0900-a': [
            'parts:',
            '  - column:', '      do: alter table shop_customer add column email varchar(100)',
            '  - check:', "      do: alter table shop_customer add constraint ck_email check (email <> '')",
            '  - index:', '      native:', '        postgresql: create index ix_email_lower on shop_customer (lower(email))',
            '  - rename:', '      column-rename: { table: shop_customer, from: mail, to: email }',
        ],
    };

    test('takes the column that is there: it gets the trigger, the values and the mandatory rule, and the phase finish leaves what the author made', async () => {
        await finishedBefore(...TABLES_WITH_MORE);

        const started = await run(await upgrade(BY_HAND), phase('start'));

        expect(started.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(await columns()).toEqual(['id not null', 'mail not null', 'note', 'r', 'email not null']);
        expect(await rows('select id, email from shop_customer order by id')).toEqual([{ id: 1, email: 'A@example.org' }, { id: 2, email: 'b@example.org' }]);
        await exec("insert into shop_customer (id, mail) values (3, 'c@example.org')");

        await run(await upgrade(BY_HAND), phase('finish'));

        expect(await columns()).toEqual(['id not null', 'note', 'r', 'email not null']);
        expect(await constraints()).toEqual(["ck_email: CHECK (((email)::text <> ''::text))", 'shop_customer_pkey: PRIMARY KEY (id)']);
        expect((await indexes()).filter(each => !/pkey/.test(each))).toEqual(['ix_email_lower: btree (lower((email)::text))']);
        expect(await rows('select email from shop_customer where id = 3')).toEqual([{ email: 'c@example.org' }]);
    });
});

// M7.24-AC-02
describe('The name between the two phases', () => {
    test('is the same when the database puts it together, for the copy of a foreign key, as when the build does: also for a long name and for letters of several bytes', async () => {
        const names = ['fk_customer_group', `fk_${'order_item_'.repeat(5)}title`, `fk_${'ü'.repeat(40)}`, 'Fk Group "A"', `${'€'.repeat(16)}x`];

        for (const wanted of names) {
            const [{ said }] = await rows(`select ${nameBetweenThePhasesSql('mig_', `'${wanted.replace(/'/g, "''")}'::text`)} as said`);
            expect(said, wanted).toBe(nameBetweenThePhases('mig_', wanted));
        }
    });

    test('a phase finish of this build finishes a rename that an older build started, under the form that the name had then', async () => {
        await finishedBefore('create table shop_group (code text primary key)', "insert into shop_group values ('a')",
            "create table shop_customer (id bigint primary key, mail varchar(100) not null default 'none', note text, group_code text constraint fk_customer_group references shop_group (code), "
            + "constraint uq_shop_customer_mail unique (mail), constraint ck_shop_customer_mail check (mail <> ''))",
            'create index ix_shop_customer_mail on shop_customer (mail desc, note)', "insert into shop_customer values (1, 'one@example.org', 'n', 'a')");
        const snippets = { ...BEFORE, '20260302-0900-a': ['parts:', '  - rename:', '      column-rename: { table: shop_customer, from: mail, to: email }',
            '      new-column:', "        - alter table shop_customer add column email varchar(100) not null default 'none'",
            '        - postgresql: create index ix_shop_customer_mail on shop_customer (email desc, note)',
            '        - alter table shop_customer add constraint uq_shop_customer_mail unique (email)',
            "        - alter table shop_customer add constraint ck_shop_customer_mail check (email <> '')",
            '  - group:', '      column-rename: { table: shop_customer, from: group_code, to: customer_group }'] };
        await run(await upgrade(snippets), phase('start'));
        // What the older build would have left: the same objects, under the names of its form.
        await exec(`alter index ${nameBetweenThePhases('mig_', 'ix_shop_customer_mail')} rename to ${nameBetweenThePhasesBefore('mig_', 'ix_shop_customer_mail')}`);
        for (const constraint of ['uq_shop_customer_mail', 'ck_shop_customer_mail', 'fk_customer_group']) {
            await exec(`alter table shop_customer rename constraint ${nameBetweenThePhases('mig_', constraint)} to ${nameBetweenThePhasesBefore('mig_', constraint)}`);
        }

        const notices = await run(await upgrade(snippets), phase('finish'));

        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(await constraints()).toEqual([
            "ck_shop_customer_mail: CHECK (((email)::text <> ''::text))",
            'fk_customer_group: FOREIGN KEY (customer_group) REFERENCES shop_group(code)',
            'shop_customer_pkey: PRIMARY KEY (id)',
            'uq_shop_customer_mail: UNIQUE (email)',
        ]);
        expect(await indexes()).toEqual(['ix_shop_customer_mail: btree (email DESC, note)', 'shop_customer_pkey: UNIQUE btree (id)', 'uq_shop_customer_mail: UNIQUE btree (email)']);
        expect(await ownObjects()).toEqual([]);
    });
});

// M7.24-AC-04
describe('The plain rename of a column, where no older version runs, with a description that wants other names', () => {
    const TABLE = [
        "create table shop_customer (id bigint primary key, mail varchar(100) not null, note text, constraint uq_old unique (mail), constraint ck_old check (mail <> ''))",
        'create index ix_old on shop_customer (mail desc, note)',
        'create index ix_lower_old on shop_customer (lower(mail)) where id > 0',
        "insert into shop_customer values (1, 'one@example.org', 'n')",
    ];
    const renamed = (...items: string[]) => ({ ...BEFORE, '20260302-0900-a': ['parts:', '  - rename:', '      column-rename: { table: shop_customer, from: mail, to: email }',
        '      new-column:', '        - alter table shop_customer add column email varchar(100) not null', ...items.map(item => `        - ${item}`)] });
    /** The objects of the table by their identity in the catalog: one that is renamed keeps it, one that is built again gets a new one. */
    const identities = async () => Object.fromEntries((await rows(`select c.relname as name, c.oid::integer as oid from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = 'shop_customer'::regclass
        union all select conname, oid::integer from pg_constraint where conrelid = 'shop_customer'::regclass and contype = 'c'`)).map(row => [row.name, row.oid]));

    test('renames the index and the constraint whose definition is the same, and builds none again for a name', async () => {
        await empty(...TABLE);
        const before = await identities();

        await run(await scriptWith(renamed(
            'postgresql: create index ix_new on shop_customer (email desc, note)',
            'postgresql: create index ix_lower_new on shop_customer (lower(email)) where id > 0',
            'alter table shop_customer add constraint uq_new unique (email)',
            "alter table shop_customer add constraint ck_new check (email <> '')")));

        const after = await identities();
        expect(Object.keys(after).sort()).toEqual(['ck_new', 'ix_lower_new', 'ix_new', 'shop_customer_pkey', 'uq_new']);
        expect([after.ix_new, after.ix_lower_new, after.uq_new, after.ck_new]).toEqual([before.ix_old, before.ix_lower_old, before.uq_old, before.ck_old]);
        expect(await ownObjects()).toEqual([]);
        expect(await rows("select count(*)::integer as left_over from pg_class where relname like 'migace%' or (relname = 'shop_customer' and relpersistence = 't')")).toEqual([{ left_over: 0 }]);
    });

    test('builds an index whose definition is another one under the wanted name, and the one that the description does not name goes', async () => {
        await empty(...TABLE);
        const before = await identities();

        await run(await scriptWith(renamed('postgresql: create index ix_new on shop_customer (email, note)', 'alter table shop_customer add constraint uq_old unique (email)')));

        const after = await identities();
        expect(Object.keys(after).sort()).toEqual(['ix_new', 'shop_customer_pkey', 'uq_old']);
        expect(after.ix_new).not.toBe(before.ix_old);
        expect(after.uq_old).toBe(before.uq_old);
        expect(await indexes()).toContain('ix_new: btree (email, note)');
    });

    test('a unique index is not taken for one that is not unique, though the columns are the same', async () => {
        await empty(...TABLE);
        const before = await identities();

        await run(await scriptWith(renamed('postgresql: create unique index ix_new on shop_customer (email desc, note)')));

        const after = await identities();
        expect(after.ix_new).not.toBe(before.ix_old);
        expect(await indexes()).toContain('ix_new: UNIQUE btree (email DESC, note)');
    });
});

// M7.28-AC-01
describe('A rename that was repaired after it stopped half-way', () => {
    /** The rename with a check of the new column that the description names. */
    const withCheck = (condition: string) => ({ ...BEFORE, '20260302-0900-a': [...RENAME['20260302-0900-a'], '      new-column:',
        "        - alter table shop_customer add column email varchar(100) not null default 'none'",
        '        - alter table shop_customer add constraint uq_shop_customer_mail unique (email)',
        `        - alter table shop_customer add constraint ck_mail check (${condition})`] });

    test('in two phases: the column, the trigger and what the text of before built on the new column go, and the text of the script builds its own', async () => {
        await finishedBefore();
        // The check of the description does not hold for the rows: the rename stops at its copy, with the new column, the trigger and the check in place.
        const { error } = await runFailing(leavingWhatItMade(await upgrade(withCheck("email like '%@example.com'"))), phase('start'));
        expect(error).toContain('check constraint');
        expect(await ownObjects()).toEqual(['function mig_sync_shop_customer_mail', 'trigger ~mig_sync_shop_customer_mail']);

        // The upgrade failed, so its repair runs with the application stopped: all of it in one run.
        const notices = await run(await upgrade(withCheck("email like '%@example.org'")), { schema: schema() });

        expect(notices.filter(notice => /starts again/.test(notice))).toEqual([expect.stringMatching(
            /^20260302-0900-a, part rename: starts again at its first step: it stopped before its end in another version than this script has/)]);
        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(await rows('select count(*)::integer as customers, count(email)::integer as with_mail from shop_customer')).toEqual([{ customers: 300, with_mail: 300 }]);
        expect(await columns()).toEqual(['id not null', 'note', 'r', "email not null default 'none'::character varying"]);
        expect(await constraints()).toEqual(["ck_mail: CHECK (((email)::text ~~ '%@example.org'::text))", 'shop_customer_pkey: PRIMARY KEY (id)', 'uq_shop_customer_mail: UNIQUE (email)']);
        expect(await ownObjects()).toEqual([]);
    });

    test('as the one statement of PostgreSQL: the column has its old name again before the text of the script renames it', async () => {
        await empty(...TABLES);
        await run(await scriptWith(BEFORE));
        const { error } = await runFailing(leavingWhatItMade(await scriptWith(withCheck("email like '%@example.com'"))));
        expect(error).toContain('check constraint');
        expect((await columns()).map(each => each.split(' ')[0])).toEqual(['id', 'email', 'note', 'r']);

        const notices = await run(await scriptWith(withCheck("email like '%@example.org'")));

        expect(notices.filter(notice => /starts again/.test(notice))).toEqual([expect.stringMatching(/^20260302-0900-a, part rename: starts again at its first step/)]);
        expect((await columns()).map(each => each.split(' ')[0])).toEqual(['id', 'email', 'note', 'r']);
        expect((await constraints()).filter(each => each.startsWith('ck_mail'))).toEqual(["ck_mail: CHECK (((email)::text ~~ '%@example.org'::text))"]);
    });
});
