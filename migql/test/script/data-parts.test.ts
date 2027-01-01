import { describe, expect, test } from 'vitest';
import { LEDGER_FORMAT } from '@openbrod/migace-postgresql';
import { createScriptDatabase, scriptWith } from './support.js';

const { empty, exec, rows, run, runFailing } = createScriptDatabase();

/** Ten items, three of them with the quantity zero: leftovers of an old bug. */
const ITEMS = 'create table order_item (id bigint primary key, quantity integer not null); ' +
    'insert into order_item select id, case when id <= 3 then 0 else 1 end from generate_series(1, 10) as id';

const removeEmptyItems = (range: string) => ({
    '20260302-0900-a': ['parts:', '  - remove-empty-items:', '      do: delete from order_item where quantity = 0', `      expect-rows: ${range}`],
});

const tries = () => rows('select state, rows_changed::integer as rows, error_message from mig_part_run order by id');

describe('expect-rows', () => {
    // M4.7-AC-06
    test('a part that changes a number of rows inside the range is done, and its try records the number', async () => {
        await empty(ITEMS);

        expect(await run(await scriptWith(removeEmptyItems('{ at-least: 0, at-most: 50 }')))).toContain('20260302-0900-a, part remove-empty-items: done');

        expect(await tries()).toEqual([{ state: 'done', rows: 3, error_message: null }]);
        expect(await rows('select count(*)::integer as items from order_item')).toEqual([{ items: 7 }]);
    });

    // M4.7-AC-07
    test('a part that changes more rows fails and its change is undone; the next run tries again', async () => {
        await empty(ITEMS);

        const { error } = await runFailing(await scriptWith(removeEmptyItems('{ at-most: 2 }')));

        // M4.8-AC-26
        expect(error).toBe('20260302-0900-a, part remove-empty-items: changed 3 rows; expect-rows allows at-most 2');
        expect(await rows('select count(*)::integer as items from order_item')).toEqual([{ items: 10 }]);
        expect(await tries()).toEqual([{ state: 'failed', rows: null, error_message: 'changed 3 rows; expect-rows allows at-most 2' }]);

        await exec('update order_item set quantity = 1 where id = 3');
        await run(await scriptWith(removeEmptyItems('{ at-most: 2 }')));
        expect((await tries()).map(each => `${each.state} ${each.rows}`)).toEqual(['failed null', 'done 2']);
    });

    // M4.7-AC-07, M4.8-AC-26
    test.each([
        ['{ exactly: 5 }', 'changed 3 rows; expect-rows allows exactly 5'],
        ['{ at-least: 4, at-most: 9 }', 'changed 3 rows; expect-rows allows at-least 4, at-most 9'],
        ['{ more-than: 3 }', 'changed 3 rows; expect-rows allows more-than 3'],
    ])('fewer rows than %s fail as well', async (range, message) => {
        await empty(ITEMS);

        expect((await runFailing(await scriptWith(removeEmptyItems(range)))).error).toBe(`20260302-0900-a, part remove-empty-items: ${message}`);
    });

    test('one row is one row in the message', async () => {
        await empty(ITEMS, 'update order_item set quantity = 1 where id in (2, 3)');

        expect((await runFailing(await scriptWith(removeEmptyItems('{ exactly: 0 }')))).error).toBe('20260302-0900-a, part remove-empty-items: changed 1 row; expect-rows allows exactly 0');
    });

    // M4.7-AC-08
    test('on a native part the number is the one that PostgreSQL reports', async () => {
        await empty(ITEMS);

        await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      native:', '        postgresql: delete from order_item where quantity = 0', '      expect-rows: { exactly: 3 }'] }));

        expect(await tries()).toEqual([{ state: 'done', rows: 3, error_message: null }]);
    });
});

// M4.7-AC-09
describe('A ledger of format 2', () => {
    test('gets the number of changed rows in the table of the tries and the table of batches at the start of the next run', async () => {
        await empty(ITEMS, 'alter table mig_part_run drop column rows_changed', 'drop table mig_batch', 'alter table mig_run drop column fingerprint', "update mig_meta set value = '2' where key = 'format'");

        await run(await scriptWith(removeEmptyItems('{ at-least: 0, at-most: 50 }')));

        expect(await rows("select value from mig_meta where key = 'format'")).toEqual([{ value: String(LEDGER_FORMAT) }]);
        expect(await tries()).toEqual([{ state: 'done', rows: 3, error_message: null }]);
        expect(await rows('select count(*)::integer as batches from mig_batch')).toEqual([{ batches: 0 }]);
    });
});

/** 25 orders without a date to ship by; touched counts how often the script changed a row. */
const ORDERS = 'create table orders (id bigint primary key, created date not null, ship_by date, touched integer not null default 0); ' +
    "insert into orders (id, created) select id, date '2026-01-01' + id from generate_series(1, 25) as id";

const FILL = 'update orders set ship_by = created + 3, touched = touched + 1 where ship_by is null';
const fill = (...keys: string[]) => ({ '20260302-0900-a': ['parts:', '  - fill:', `      do: ${FILL}`, ...keys.map(key => `      ${key}`)] });
const portions = (notices: string[]) => notices.filter(notice => /: portion \d/.test(notice));
const batches = () => rows('select last_key, portions, rows_changed::integer as rows, ended_at is not null as ended from mig_batch');

describe('batch', () => {
    // M7.39-AC-09: the end of a portion was found with max, which PostgreSQL does not have for a uuid.
    test.each([
        ['bigint', 'n'],
        ['numeric', 'n + 0.5'],
        ['varchar(20)', "'k' || lpad(n::text, 3, '0')"],
        ['date', "date '2026-01-01' + n"],
        ['timestamp', "timestamp '2026-01-01 00:00:00' + n * interval '1 minute'"],
        ['timestamptz', "timestamptz '2026-01-01 00:00:00+00' + n * interval '1 minute'"],
        ['uuid', "('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid"],
    ])('goes by a key of the type %s: every row once, in portions of the size that the part says', async (type, key) => {
        await empty(`create table orders (id ${type} primary key, touched integer not null default 0)`, `insert into orders (id) select ${key} from generate_series(1, 25) as n`);

        const notices = await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - touch:', '      do: update orders set touched = touched + 1', '      batch: 10 by id'] }));

        expect(notices.filter(notice => /FAILED/.test(notice))).toEqual([]);
        expect(await rows('select touched, count(*)::integer as orders from orders group by touched')).toEqual([{ touched: 1, orders: 25 }]);
        expect(await batches()).toEqual([{ last_key: expect.any(String), portions: 3, rows: 25, ended: true }]);
    });

    // M4.7-AC-10, M4.7-AC-17
    test('changes the rows in portions of the table in the order of the key, commits each with its progress, and says so', async () => {
        await empty(ORDERS);

        const notices = await run(await scriptWith(fill('batch: 10 by id')));

        expect(portions(notices)).toEqual([
            '20260302-0900-a, part fill: portion 1, 10 rows so far', '20260302-0900-a, part fill: portion 2, 20 rows so far',
            '20260302-0900-a, part fill: portion 3, 25 rows so far',
        ]);
        expect(notices).toContain('20260302-0900-a, part fill: done');
        expect(await batches()).toEqual([{ last_key: '25', portions: 3, rows: 25, ended: true }]);
        expect(await tries()).toEqual([{ state: 'done', rows: 25, error_message: null }]);
        expect(await rows("select message from mig_log where event = 'done'")).toEqual([{ message: 'in 3 portions, 25 rows' }]);
        expect(await rows("select count(*)::integer as routines from pg_proc where pronamespace = pg_my_temp_schema() and proname like 'migace%'"))
            .toEqual([{ routines: 0 }]);
    });

    // M4.7-AC-11
    test('ends with the same rows as the statement without batch', async () => {
        await empty(ORDERS, 'delete from orders where id in (4, 17)', "update orders set ship_by = date '2026-12-24' where id = 9");
        await run(await scriptWith(fill()));
        const whole = await rows('select id, ship_by, touched from orders order by id');
        await empty(ORDERS, 'delete from orders where id in (4, 17)', "update orders set ship_by = date '2026-12-24' where id = 9");

        await run(await scriptWith(fill('batch: 4 by id')));

        expect(await rows('select id, ship_by, touched from orders order by id')).toEqual(whole);
    });

    // M4.7-AC-11
    test('changes every row once, also with a statement whose condition does not leave out the rows of earlier portions', async () => {
        await empty(ORDERS);

        await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - touch:', '      do: update orders set touched = touched + 1', '      batch: 10 by id'] }));

        expect(await rows('select touched, count(*)::integer as orders from orders group by touched')).toEqual([{ touched: 1, orders: 25 }]);
    });

    // M4.8-AC-01
    test('runs a statement that contains the text of the range marker, and the text arrives in the rows as written', async () => {
        await empty(ORDERS, 'alter table orders add column note text');

        await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - note:', "      do: update orders set note = 'see @migace_range@' where id > 20", '      batch: 2 by id'] }));

        expect(await rows('select note, count(*)::integer as orders from orders where note is not null group by note'))
            .toEqual([{ note: 'see @migace_range@', orders: 5 }]);
    });

    // M4.7-AC-12
    test('checks verify-before before the first portion: when it is false, nothing changes', async () => {
        await empty(ORDERS);

        const { error } = await runFailing(await scriptWith(fill('batch: 10 by id', 'verify-before: not exists (select 1 from orders where id > 20)')));

        expect(error).toBe('20260302-0900-a, part fill: verify-before is not true: not exists (select 1 from orders where id > 20)');
        expect(await rows('select count(*)::integer as touched from orders where touched > 0')).toEqual([{ touched: 0 }]);
    });

    // M4.7-AC-12
    test('checks verify-after after the last portion: when it is false, the portions stay, and the next run checks again', async () => {
        await empty(ORDERS);
        const script = await scriptWith(fill('batch: 10 by id', 'verify-after:', '  - none: orders.id > 20'));

        const { error } = await runFailing(script);

        expect(error).toBe('20260302-0900-a, part fill: verify-after is not true: none: orders.id > 20');
        expect(await rows('select count(*)::integer as touched from orders where touched = 1')).toEqual([{ touched: 25 }]);
        await exec('delete from orders where id > 20');
        expect(portions(await run(script))).toEqual([]);
        expect(await batches()).toEqual([{ last_key: '25', portions: 3, rows: 25, ended: true }]);
    });

    // M7.28-AC-01
    test('whose text was changed after it stopped in a portion starts again at the first row, with the text of the script, and says so', async () => {
        await empty(ORDERS, 'alter table orders add constraint ck_orders_not_13 check (id <> 13 or ship_by is null)');
        await runFailing(await scriptWith(fill('batch: 5 by id')));
        expect(await batches()).toEqual([{ last_key: '10', portions: 2, rows: 10, ended: false }]);
        await exec('alter table orders drop constraint ck_orders_not_13');
        const repaired = { '20260302-0900-a': ['parts:', '  - fill:', '      do: update orders set ship_by = created + 5, touched = touched + 1', '      batch: 5 by id'] };

        const notices = await run(await scriptWith(repaired));

        expect(notices[0]).toMatch(/^20260302-0900-a, part fill: starts again at its first step: it stopped before its end in another version than this script has \(ran v1:[0-9a-f]+, now v1:[0-9a-f]+\)$/);
        expect(portions(notices).map(notice => notice.split(': ')[1])).toEqual(['portion 1, 5 rows so far', 'portion 2, 10 rows so far', 'portion 3, 15 rows so far', 'portion 4, 20 rows so far', 'portion 5, 25 rows so far']);
        // Every row has the date of the text of the script; the rows of the two portions of before were changed a second time.
        expect(await rows('select ship_by - created as days, count(*)::integer as orders from orders group by 1')).toEqual([{ days: 5, orders: 25 }]);
        expect(await batches()).toEqual([{ last_key: '25', portions: 5, rows: 25, ended: true }]);
    });

    // M7.28-AC-01
    test('whose new text stops in a portion too goes on there at the next run: the portions of the text of the script are its own', async () => {
        await empty(ORDERS, 'alter table orders add constraint ck_orders_not_13 check (id <> 13 or ship_by is null)');
        await runFailing(await scriptWith(fill('batch: 5 by id')));
        const repaired = await scriptWith({ '20260302-0900-a': ['parts:', '  - fill:', '      do: update orders set ship_by = created + 5, touched = touched + 1', '      batch: 5 by id'] });
        await runFailing(repaired);
        expect(await batches()).toEqual([{ last_key: '10', portions: 2, rows: 10, ended: false }]);
        await exec('alter table orders drop constraint ck_orders_not_13');

        const notices = await run(repaired);

        expect(notices.filter(notice => /starts again/.test(notice))).toEqual([]);
        expect(portions(notices).map(notice => notice.split(': ')[1])).toEqual(['portion 3, 15 rows so far', 'portion 4, 20 rows so far', 'portion 5, 25 rows so far']);
        // The first ten rows: once by the text of before, twice by the repair that started again; the others once.
        expect(await rows('select touched, count(*)::integer as orders from orders group by touched order by touched')).toEqual([{ touched: 1, orders: 15 }, { touched: 2, orders: 10 }]);
    });

    // M4.7-AC-13
    test('that fails in a portion keeps the portions before it; the next run continues there and changes no row twice', async () => {
        await empty(ORDERS, 'alter table orders add constraint ck_orders_not_13 check (id <> 13 or ship_by is null)');
        const script = await scriptWith(fill('batch: 5 by id'));

        const { error, notices } = await runFailing(script);

        expect(error).toMatch(/^20260302-0900-a, part fill: new row for relation "orders" violates check constraint "ck_orders_not_13"/);
        expect(portions(notices)).toEqual(['20260302-0900-a, part fill: portion 1, 5 rows so far', '20260302-0900-a, part fill: portion 2, 10 rows so far']);
        expect(await batches()).toEqual([{ last_key: '10', portions: 2, rows: 10, ended: false }]);
        await exec('alter table orders drop constraint ck_orders_not_13');

        expect(portions(await run(script))).toEqual([
            '20260302-0900-a, part fill: portion 3, 15 rows so far', '20260302-0900-a, part fill: portion 4, 20 rows so far',
            '20260302-0900-a, part fill: portion 5, 25 rows so far',
        ]);
        expect(await rows('select touched, count(*)::integer as orders from orders group by touched')).toEqual([{ touched: 1, orders: 25 }]);
        expect((await tries()).map(each => each.state)).toEqual(['failed', 'done']);
    });

    // M4.7-AC-13
    test('that continues does not check its conditions again: the portions before changed what they look at', async () => {
        await empty(ORDERS, 'alter table orders add constraint ck_orders_not_13 check (id <> 13 or ship_by is null)');
        const script = await scriptWith(fill('batch: 5 by id', 'when: exists (select 1 from orders where id = 1 and ship_by is null)',
            'verify-before: not exists (select 1 from orders where ship_by is not null)'));
        await runFailing(script);
        await exec('alter table orders drop constraint ck_orders_not_13');

        await run(script);

        expect(await rows('select count(*)::integer as touched from orders where touched = 1')).toEqual([{ touched: 25 }]);
    });

    // M4.7-AC-15
    test.each([
        ['a column that may be null', 'alter table orders add column code integer unique', 'code'],
        ['a column that is not unique', 'alter table orders add column code integer not null default 1', 'code'],
    ])('stops before the first portion on %s, and names the table and the column', async (_what, column, key) => {
        await empty(ORDERS, column);

        const { error } = await runFailing(await scriptWith(fill(`batch: 10 by ${key}`)));

        expect(error).toBe(`20260302-0900-a, part fill: batch: the column ${key} of the table orders must be unique and not null, so that every row is in exactly one portion`);
        expect(await rows('select count(*)::integer as touched from orders where touched > 0')).toEqual([{ touched: 0 }]);
    });

    // M4.7-AC-16
    test('is a statement of its own outside a transaction', async () => {
        const script = await scriptWith(fill('batch: 10 by id'));

        expect(script).toMatch(/^;\n-- @migace label="20260302-0900-a, part fill"\ncall pg_temp\.migace_batch\(/m);
    });

    // M4.8-AC-02
    test('gives the script the statement in two pieces, and the script searches it for no marker', async () => {
        const script = await scriptWith(fill('batch: 10 by id'));

        expect(script).toContain(`'update orders set ship_by = created + 3, touched = touched + 1 where ', ' and (ship_by is null)',`);
        expect(script).not.toMatch(/replace\(p_/);
        expect(script).not.toContain('@migace_range@');
    });

    // M4.8-AC-03
    test('records the statement in the ledger and the log as it runs without batch', async () => {
        await empty(ORDERS);

        await run(await scriptWith(fill('batch: 10 by id')));

        expect(await rows('select distinct sql from mig_part_run')).toEqual([{ sql: FILL }]);
    });

    test('takes a key whose name needs quotes, and a key of another type than a number', async () => {
        await empty('create table "Order Item" ("Item Code" text primary key, quantity integer not null)',
            `insert into "Order Item" select 'item-' || lpad(id::text, 2, '0'), case when id % 2 = 0 then 0 else 1 end from generate_series(1, 12) as id`);

        const notices = await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from "Order Item" i where i.quantity = 0', '      batch: 5 by "Item Code"'] }));

        expect(portions(notices)).toEqual(['20260302-0900-a, part p: portion 1, 2 rows so far', '20260302-0900-a, part p: portion 2, 5 rows so far', '20260302-0900-a, part p: portion 3, 6 rows so far']);
        expect(await rows('select count(*)::integer as items from "Order Item"')).toEqual([{ items: 6 }]);
    });

    test('says one portion and one row', async () => {
        await empty(ORDERS, 'update orders set ship_by = created where id > 1');

        const notices = await run(await scriptWith(fill('batch: 100 by id')));

        expect(portions(notices)).toEqual(['20260302-0900-a, part fill: portion 1, 1 row so far']);
        expect(await rows("select message from mig_log where event = 'done'")).toEqual([{ message: 'in 1 portion, 1 row' }]);
    });
});
