import { describe, expect, test } from 'vitest';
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

        expect(await run(await scriptWith(removeEmptyItems('0..50')))).toContain('20260302-0900-a, part remove-empty-items: done');

        expect(await tries()).toEqual([{ state: 'done', rows: 3, error_message: null }]);
        expect(await rows('select count(*)::integer as items from order_item')).toEqual([{ items: 7 }]);
    });

    // M4.7-AC-07
    test('a part that changes more rows fails and its change is undone; the next run tries again', async () => {
        await empty(ITEMS);

        const { error } = await runFailing(await scriptWith(removeEmptyItems('0..2')));

        expect(error).toBe('20260302-0900-a, part remove-empty-items: changed 3 rows; expect-rows allows 0..2');
        expect(await rows('select count(*)::integer as items from order_item')).toEqual([{ items: 10 }]);
        expect(await tries()).toEqual([{ state: 'failed', rows: null, error_message: 'changed 3 rows; expect-rows allows 0..2' }]);

        await exec('update order_item set quantity = 1 where id = 3');
        await run(await scriptWith(removeEmptyItems('0..2')));
        expect((await tries()).map(each => `${each.state} ${each.rows}`)).toEqual(['failed null', 'done 2']);
    });

    // M4.7-AC-07
    test.each([
        ['5', 'changed 3 rows; expect-rows allows 5'],
        ['4..9', 'changed 3 rows; expect-rows allows 4..9'],
    ])('fewer rows than %s fail as well', async (range, message) => {
        await empty(ITEMS);

        expect((await runFailing(await scriptWith(removeEmptyItems(range)))).error).toBe(`20260302-0900-a, part remove-empty-items: ${message}`);
    });

    test('one row is one row in the message', async () => {
        await empty(ITEMS, 'update order_item set quantity = 1 where id in (2, 3)');

        expect((await runFailing(await scriptWith(removeEmptyItems('0')))).error).toBe('20260302-0900-a, part remove-empty-items: changed 1 row; expect-rows allows 0');
    });

    // M4.7-AC-08
    test('on a native part the number is the one that PostgreSQL reports', async () => {
        await empty(ITEMS);

        await run(await scriptWith({ '20260302-0900-a': ['parts:', '  - p:', '      native:', '        postgresql: delete from order_item where quantity = 0', '      expect-rows: 3'] }));

        expect(await tries()).toEqual([{ state: 'done', rows: 3, error_message: null }]);
    });
});

// M4.7-AC-09
describe('A ledger of format 2', () => {
    test('gets the number of changed rows in the table of the tries at the start of the next run', async () => {
        await empty(ITEMS, 'alter table mig_part_run drop column rows_changed', "update mig_meta set value = '2' where key = 'format'");

        await run(await scriptWith(removeEmptyItems('0..50')));

        expect(await rows("select value from mig_meta where key = 'format'")).toEqual([{ value: '3' }]);
        expect(await tries()).toEqual([{ state: 'done', rows: 3, error_message: null }]);
    });
});
