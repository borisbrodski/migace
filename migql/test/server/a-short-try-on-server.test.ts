import { describe, expect, test } from 'vitest';
import { LIMITS } from '@openbrod/migace-postgresql';
import { emptyLedgerScript, scriptWith } from '../script/support.js';
import { useServer } from './support.js';
import { happensWithin } from '../../../tools/testing/time.js';

const { connect, run, server } = useServer();

const sleep = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));
/** How long the first session keeps the table. */
const HELD = 20_000;

// M7.32-AC-25, the answer to question 175: what the choice of half a second for one try is for.
describe('A step that waits for a table, with the limits that a run has when nobody sets one', () => {
    test('the limits are a try of half a second, a pause of five seconds, and no limit of tries', () => {
        expect([LIMITS.lock_timeout, LIMITS.lock_pause, LIMITS.lock_attempts]).toEqual(['500ms', '5s', '0']);
    });

    test('behind a session that keeps the table for twenty seconds, a session that reads the table five times a second never waits a second, the step says that it waits and who holds the table, and it gets the table within six seconds after the first session ends', async () => {
        const database = 'a_short_try';
        await server().createDatabase(database);
        await run(database, emptyLedgerScript());
        const holder = await connect(database);
        await holder.query("set application_name = 'the report'");
        await holder.query('create table shop_book (id bigint primary key, title text not null); insert into shop_book select n, \'title \' || n from generate_series(1, 1000) as n');
        const upgrade = await scriptWith({ '20260302-0900-a': ['parts:', '  - note:', '      do: alter table shop_book add column note text'] });
        // A report: it has read the table and keeps its transaction open.
        await holder.query('begin');
        await holder.query('select count(*) from shop_book');

        const reader = await connect(database);
        let [longest, reads, go] = [0, 0, true];
        const reading = (async () => {
            while (go) {
                const at = performance.now();
                await reader.query('select title from shop_book where id = 7');
                longest = Math.max(longest, performance.now() - at);
                reads += 1;
                await sleep(200);
            }
        })();
        const notices: string[] = [];
        let got = 0;
        const began = performance.now();
        const running = run(database, upgrade, {}, notices).then(() => {
            got = performance.now();
        });
        // The step says that it waits with its first try, not after its first pause of five seconds.
        while (!notices.some(notice => notice.includes('waiting for a lock'))) {
            happensWithin('the step says that it waits', performance.now() - began, 4000);
            await sleep(100);
        }

        await sleep(HELD - (performance.now() - began));
        expect(got).toBe(0);
        const freed = performance.now();
        await holder.query('commit');
        await running;
        go = false;
        await reading;

        happensWithin('the step gets its table after the session that kept it has ended', got - freed, 6000);
        happensWithin('the longest read of the table while a step waited for it', longest, 1000);
        // Five reads a second, less the time that some of them waited behind a try.
        expect(reads).toBeGreaterThan(HELD / 1000 * 2);
        expect(notices.filter(notice => notice.includes('waiting for a lock'))).toEqual([
            expect.stringMatching(/^20260302-0900-a, part note: waiting for a lock\. Held by another session: .*the report.*\. Each try takes at most 500ms; tries: without a limit\.$/),
        ]);
        expect(notices.at(-1)).toBe('Done: 1 step ran.');
    }, 60_000);
});
