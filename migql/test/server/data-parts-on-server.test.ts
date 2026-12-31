import type pg from 'pg';
import { describe, expect, test } from 'vitest';
import { runScript } from '@openbrod/migace-postgresql';
import { emptyLedgerScript, scriptWith } from '../script/support.js';
import { executeOn, RUN_PARAMETERS, useServer } from './support.js';

const { connect, rows, run, server } = useServer();

const sleep = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

let count = 0;

/** A database with a ledger and a table of orders: touched counts how often the script changed a row. */
async function ordersDatabase(orders: number): Promise<string> {
    const name = `data_${++count}`;
    await server().createDatabase(name);
    const admin = await connect(name);
    await runScript(emptyLedgerScript(), executeOn(admin), { parameters: RUN_PARAMETERS });
    await admin.query(`delete from mig_run; delete from mig_log;
        create table orders (id bigint primary key, touched integer not null default 0, note text);
        insert into orders (id) select generate_series(1, ${orders})`);
    await admin.end();
    return name;
}

/** Ends when a session of the database has waited for a lock and has stopped waiting again: its lock timeout has passed. */
async function waitedForALockAndGaveUp(database: string): Promise<void> {
    const watcher: pg.Client = await connect(database);
    const waits = async () => (await watcher.query(`select count(*)::integer as sessions from pg_locks l join pg_stat_activity a on a.pid = l.pid
        where not l.granted and a.datname = current_database()`)).rows[0].sessions > 0;
    for (const expected of [true, false]) {
        while (await waits() !== expected) {
            await sleep(10);
        }
    }
    await watcher.end();
}

const touch = (batch?: string) => scriptWith({
    '20260302-0900-a': ['parts:', '  - touch:', '      do: update orders set touched = touched + 1', ...(batch ? [`      ${batch}`] : [])],
});

// M4.7-AC-21, M4.7-AC-13
describe('A batch on a real server', () => {
    test('that loses its connection after any portion ends, after a second run, with every row changed once', async () => {
        const script = await touch('batch: 10000 by id');
        let stoppedInTheMiddle = 0;

        for (let portion = 1; portion < 10; portion++) {
            const database = await ordersDatabase(100_000);
            const runner: pg.Client = await connect(database);
            const watcher: pg.Client = await connect(database);
            const pid = (await runner.query('select pg_backend_pid() as pid')).rows[0].pid as number;
            const running = runScript(script, executeOn(runner), { parameters: RUN_PARAMETERS }).catch(() => undefined);
            runner.on('error', () => undefined);
            let done = 0;
            while (done < portion) {
                done = Number((await watcher.query('select coalesce(max(portions), 0) as done from mig_batch')).rows[0].done);
                await sleep(2);
            }
            await watcher.query('select pg_terminate_backend($1)', [pid]);
            await running;
            const left = await watcher.query('select portions, ended_at from mig_batch');
            stoppedInTheMiddle += left.rows[0].ended_at === null ? 1 : 0;
            await watcher.end();

            await run(database, script);

            expect(await rows(database, 'select touched, count(*)::integer as orders from orders group by touched'), `stopped after portion ${portion}`)
                .toEqual([{ touched: 1, orders: 100_000 }]);
            expect(await rows(database, 'select portions, rows_changed::integer as rows, ended_at is not null as ended from mig_batch'))
                .toEqual([{ portions: 10, rows: 100_000, ended: true }]);
        }
        expect(stoppedInTheMiddle).toBeGreaterThan(5);
    }, 600_000);

    // M4.7-AC-14
    test('waits for the lock of every portion within the limits of the run, and continues when the lock is free', async () => {
        const database = await ordersDatabase(30);
        const holder: pg.Client = await connect(database);
        await holder.query("set application_name = 'bookshop-report'");
        await holder.query('begin; select * from orders where id = 25 for update');
        const said: string[] = [];
        const running = run(database, await touch('batch: 10 by id'), { lock_timeout: '200ms', lock_pause: '100ms', lock_attempts: '200' }, said);

        // The lock is given up when the run has waited for it and has given up once, however long a slow computer takes to get there.
        await waitedForALockAndGaveUp(database);
        // M7.32-AC-08: who holds the lock is said after the first second of waiting, not with the first try of a portion,
        // which gives way after half of the time in which PostgreSQL looks for a deadlock (M7.32-AC-06). The lock is held
        // until the run has said so.
        while (!said.some(notice => notice.includes('waiting for a lock'))) {
            await sleep(20);
        }
        await holder.query('commit');
        const notices = await running;

        // The portion with the row that is held gives way and comes back smaller (M7.32-AC-06): the rows before that row go
        // through in small portions while the lock is held, so the rest takes more than one.
        const portions = notices.filter(notice => notice.includes('portion'));
        expect(portions.slice(0, 2)).toEqual(['20260302-0900-a, part touch: portion 1, 10 rows so far', '20260302-0900-a, part touch: portion 2, 20 rows so far']);
        expect(portions.length).toBeGreaterThan(3);
        expect(portions.at(-1)).toMatch(/^20260302-0900-a, part touch: portion \d+, 30 rows so far$/);
        // M7.19-AC-09: the step says that it waits when the waiting starts. Who holds the lock is asked after the try gave up: in
        // this test the lock is held for a moment only, so it can be gone by then, and the line says "unknown". Seen on Windows.
        expect(notices.filter(notice => notice.includes('waiting for a lock'))).toEqual([
            expect.stringMatching(/^20260302-0900-a, part touch: waiting for a lock\. Held by another session: .*\. Each try takes at most 500ms; tries: 200\.$/),
        ]);
        // The tries of the portion that gave way are in the ledger, each shorter than the lock limit of the run would be, with a pause that grows.
        const tries = await rows(database, "select error_message from mig_part_run where state = 'no lock' order by id");
        expect(tries.length).toBeGreaterThanOrEqual(2);
        expect(tries[0].error_message).toMatch(/^no lock within 500ms, attempt 1 of 200\. Locked by another session: /);
        expect(await rows(database, 'select touched, count(*)::integer as orders from orders group by touched')).toEqual([{ touched: 1, orders: 30 }]);
        expect((await rows(database, "select state from mig_part_run order by id")).map(row => row.state).at(-1)).toBe('done');
    });

    // M4.7-AC-16
    test('sent inside a transaction by a runner gets the error of PostgreSQL, and nothing changes', async () => {
        const database = await ordersDatabase(30);
        const client: pg.Client = await connect(database);
        const insideTransaction = async (sql: string) => {
            if (sql.startsWith('call ')) {
                await client.query('begin');
                try {
                    return (await client.query(sql)).rows;
                } finally {
                    await client.query('rollback');
                }
            }
            return (await client.query(sql)).rows;
        };

        await expect(runScript(await touch('batch: 10 by id'), insideTransaction, { parameters: RUN_PARAMETERS })).rejects.toThrow(/invalid transaction termination/);
        await client.end();

        expect(await rows(database, 'select count(*)::integer as touched from orders where touched > 0')).toEqual([{ touched: 0 }]);
    });
});

// M4.7-AC-22
describe('Another session during a data part', () => {
    /**
     * Runs the script while a second session updates a random row again and again. Returns the longest wait of that session and the time of the run.
     * A random row: one row updated again and again moves to the end of the table, where an update without batch reaches it last.
     */
    async function longestWait(database: string, script: string): Promise<{ wait: number, run: number }> {
        const writer: pg.Client = await connect(database);
        let longest = 0;
        let running = true;
        const writing = (async () => {
            while (running) {
                const started = performance.now();
                await writer.query("update orders set note = 'seen' where id = $1", [1 + Math.floor(Math.random() * 200_000)]);
                longest = Math.max(longest, performance.now() - started);
            }
        })();
        const started = performance.now();
        await run(database, script);
        const time = performance.now() - started;
        running = false;
        await writing;
        await writer.end();
        return { wait: longest, run: time };
    }

    test('can change a row of a portion that is committed while a later portion waits; without batch it cannot', async () => {
        const outcomes: string[] = [];
        for (const batch of ['batch: 10000 by id', undefined]) {
            const database = await ordersDatabase(30_000);
            const holder: pg.Client = await connect(database);
            await holder.query('begin; select * from orders where id = 25000 for update');
            const running = run(database, await touch(batch), { lock_timeout: '20s', lock_attempts: '1' });
            const watcher: pg.Client = await connect(database);
            while (Number((await watcher.query("select count(*) as waiting from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'")).rows[0].waiting) === 0) {
                await sleep(20);
            }
            await watcher.query("set lock_timeout = '1s'");
            outcomes.push(await watcher.query("update orders set note = 'seen' where id = 5").then(() => 'changed', (error: Error) => error.message));
            await holder.query('commit');
            await running;
            await Promise.all([holder.end(), watcher.end()]);
        }

        expect(outcomes).toEqual(['changed', 'canceling statement due to lock timeout']);
    }, 120_000);

    // The numbers are for the journal. A comparison of the longest waits would fail on a computer that stalls for a moment.
    test('the longest wait of another session is measured, with and without batch', async () => {
        const whole = await longestWait(await ordersDatabase(200_000), await touch());
        const portions = await longestWait(await ordersDatabase(200_000), await touch('batch: 10000 by id'));

        console.log(`Longest wait of another session: without batch ${whole.wait.toFixed(0)} ms of a run of ${whole.run.toFixed(0)} ms; ` +
            `with batch 10000 ${portions.wait.toFixed(0)} ms of a run of ${portions.run.toFixed(0)} ms`);
        expect(whole.run).toBeGreaterThan(0);
    }, 120_000);
});
