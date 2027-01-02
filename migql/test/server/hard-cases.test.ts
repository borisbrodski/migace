import type pg from 'pg';
import { describe, expect, test } from 'vitest';
import { compare, differencesText } from '@openbrod/migace-core';
import { fingerprintOf, runScript } from '@openbrod/migace-postgresql';
import { BOOKSHOP_MIGRATIONS, BOOKSHOP_SCHEMA, emptyLedgerScript, scriptOf, scriptWith } from '../script/support.js';
import { EVERY_STATEMENT, executeOn, RUN_PARAMETERS, useServer } from './support.js';
import { happensWithin } from '../../../tools/testing/time.js';

const { bookshop, connect, run, rows, model, server } = useServer();

const sleep = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

/** M7.19-AC-06: what a run says first when the run before it left its row as running: the lock is free, so that run is over. */
const DIED = 'The run before this one ended without a word: its session was lost, its process was stopped, or it failed where it could record nothing. This run goes on where it stopped.';

/** Every step of every part that the ledger knows, with the number of its successful rows. */
const doneRows = (database: string) => rows(database,
    "select snippet_name, part, step, count(*) filter (where state = 'done')::integer as done from mig_part_run group by 1, 2, 3 order by 1, 2, 3");

async function failure(run: Promise<unknown>): Promise<string> {
    try {
        await run;
    } catch (error) {
        return (error as Error).message;
    }
    throw new Error('The run did not fail.');
}

/**
 * What a run said, without the line about the transactions that are open when a statement outside a transaction
 * starts: a process of the server itself, such as one that collects statistics, can have one open at that moment.
 * Seen on Windows.
 */
const said = (notices: string[]) => notices.filter(notice => !notice.includes('this statement runs outside a transaction and waits for every transaction'));

// M4.2-AC-10
describe('Two runs at the same time', () => {
    test('do not disturb each other: the second waits for the lock and finds nothing to do', async () => {
        const database = await bookshop();
        const script = await scriptWith({
            '20260302-0900-a': ['parts:', '  - slow:', '      native:', '        postgresql: select pg_sleep(0.5)', '  - column:', '      do: alter table customer add column a integer'],
            '20260303-0900-b': ['parts:', '  - index:', '      do: create index concurrently ix_customer_a on customer (a)'],
        });

        const [first, second] = await Promise.all([run(database, script), run(database, script)]);

        expect([first, second].filter(notices => notices.includes('Nothing to do.'))).toHaveLength(1);
        expect([first, second].filter(notices => notices.includes('Done: 3 steps ran.'))).toHaveLength(1);
        expect((await doneRows(database)).map(row => row.done)).toEqual([1, 1, 1]);
        expect((await rows(database, 'select outcome from mig_run order by id')).map(row => row.outcome)).toEqual(['done', 'nothing to do']);
    });

    // M4.4-AC-05
    test('on two schemas they do not wait for each other; on the same schema they do', async () => {
        // Two names with the same hashtext('migace ' || name): a lock made from a hash of the name would be shared.
        const [first, second] = ['tenant_28465', 'tenant_132194'];
        const database = await bookshop();
        const admin = await connect(database);
        await admin.query(`create schema ${first}; create schema ${second}`);
        for (const schema of [first, second]) {
            await runScript(emptyLedgerScript(), executeOn(admin), { parameters: { schema, install: 'yes' } });
            await admin.query(`create table ${schema}.customer (id bigint primary key)`);
        }
        // The part is slow in the first schema only. The second script has it too: a script that does not know a snippet
        // which the schema has run is refused there, and no run would wait for another.
        const sleeping = { '20260302-0900-a': ['uid: SLOW', 'parts:', '  - slow:', '      native:', `        postgresql: select pg_sleep(case when current_schema() = '${first}' then 2 else 0 end)`] };
        const slow = await scriptWith(sleeping);
        const quick = await scriptWith({ ...sleeping, '20260302-0900-b': ['uid: QUICK', 'parts:', '  - quick:', '      do: alter table customer add column a integer'] });
        const timed = async (running: Promise<unknown>) => {
            await running;
            return performance.now();
        };

        const started = performance.now();
        const slowEnd = timed(run(database, slow, { schema: first }));
        await sleep(300);
        const [onOtherSchema, onSameSchema] = await Promise.all([
            timed(run(database, quick, { schema: second })),
            timed(run(database, quick, { schema: first })),
        ]);

        happensWithin('a run on another schema does not wait for the run of this one', onOtherSchema - started, 1500);
        expect(onSameSchema).toBeGreaterThanOrEqual(await slowEnd);
    });
});

// M4.2-AC-11
describe('A run whose connection is closed', () => {
    test('after any statement of the bookshop script: the next run ends with the same model, and every part is done once', async () => {
        const script = await scriptOf(BOOKSHOP_MIGRATIONS, { schemaFolder: BOOKSHOP_SCHEMA });
        const reference = await bookshop();
        let statements = 0;
        const counting = await connect(reference);
        await runScript(script, async (sql, onNotice) => { statements++; return executeOn(counting)(sql, onNotice); }, { parameters: RUN_PARAMETERS });
        const expectedModel = await model(reference);
        const expectedDone = await doneRows(reference);
        expect(statements).toBeGreaterThan(50);

        for (let last = 1; last < statements; last += EVERY_STATEMENT) {
            const database = await bookshop();
            const client = await connect(database);
            let sent = 0;
            await runScript(script, async (sql, onNotice) => {
                if (sent === last) {
                    await client.end();
                    throw new Error('connection closed by the test');
                }
                sent++;
                return executeOn(client)(sql, onNotice);
            }, { parameters: RUN_PARAMETERS }).catch(() => undefined);

            await run(database, script);

            expect(differencesText(compare(expectedModel, await model(database))), `closed after statement ${last}`).toBe('');
            expect(await doneRows(database), `closed after statement ${last}`).toEqual(expectedDone);
        }
    }, 600_000);

    // M4.2-AC-12
    test('by the server in the middle of a long statement: the next run does the statement again', async () => {
        const database = await bookshop();
        const script = await scriptWith({ '20260302-0900-a': [
            'parts:', '  - before:', '      do: alter table customer add column a integer',
            '  - long:', '      native:', '        postgresql: update book set stock = stock + 1 + coalesce((select 0 from pg_sleep((select case when count(*) = 0 then 30 else 0 end from orders where total_cents = 1))), 0)',
            '  - after:', '      do: alter table customer add column b integer',
        ] });
        const running = connect(database).then(async client => {
            const result = failure(runScript(script, executeOn(client), { parameters: RUN_PARAMETERS }));
            return result;
        });
        const killer = await connect(database);
        let ended = 0;
        while (ended === 0) {
            await sleep(100);
            ended = (await killer.query("select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and query like '%migace_step%pg_sleep%' and pid <> pg_backend_pid() and state = 'active'")).rowCount ?? 0;
        }

        expect(await running).toMatch(/terminat|Connection terminated/i);
        expect(await rows(database, 'select stock from book order by id')).toEqual([{ stock: 3 }, { stock: 0 }, { stock: 7 }]);
        // M4.4-AC-11: the try was committed before its statement ran.
        expect((await rows(database, 'select part, state from mig_part_run order by id')).map(row => `${row.part} ${row.state}`)).toEqual(['before done', 'long started']);

        await killer.query('update orders set total_cents = 1 where id = 3');
        expect(await run(database, script)).toEqual([
            DIED, '20260302-0900-a, part before: already done', '20260302-0900-a, part long: done', '20260302-0900-a, part after: done', 'Done: 2 steps ran.',
        ]);
        expect(await rows(database, 'select stock from book order by id')).toEqual([{ stock: 4 }, { stock: 1 }, { stock: 8 }]);
        expect((await rows(database, 'select outcome from mig_run order by id')).map(row => row.outcome)).toEqual(['interrupted', 'done']);
        // M4.4-AC-12: the try that did not end stays apart from the one that did.
        expect((await rows(database, 'select part, state from mig_part_run order by id')).map(row => `${row.part} ${row.state}`))
            .toEqual(['before done', 'long abandoned', 'long done', 'after done']);
    });
});

/** A session that holds a lock on a table that blocks every change of the table, until `release` is called. */
async function lockedBy(database: string, table: string): Promise<{ release: () => Promise<void> }> {
    const holder: pg.Client = await connect(database);
    await holder.query("set application_name = 'bookshop-report'");
    await holder.query(`begin; lock table ${table} in access exclusive mode`);
    return { release: async () => { await holder.query('commit'); } };
}

/** Ends when a session of the database waits for a lock, as the server says; a run that tries again and again is met at one of its tries. */
async function aSessionWaitsForALock(database: string): Promise<void> {
    const watcher: pg.Client = await connect(database);
    try {
        for (let asked = 0; asked < 1200; asked++) {
            if ((await watcher.query("select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'")).rows.length > 0) {
                return;
            }
            await sleep(25);
        }
        throw new Error('No session of the database waited for a lock.');
    } finally {
        await watcher.end();
    }
}

// M4.2-AC-13, M4.2-AC-14, M4.2-AC-15
describe('A lock that another session holds', () => {
    const COLUMN = { '20260302-0900-a': ['parts:', '  - column:', '      do: alter table customer add column a integer', '  - after:', '      do: alter table book add column b integer'] };
    const QUICK = { lock_timeout: '300ms', lock_pause: '200ms' };

    test('a step gives up after the time limit, waits and tries again; when the lock is released it succeeds', async () => {
        const database = await bookshop();
        const lock = await lockedBy(database, 'customer');
        const script = await scriptWith(COLUMN);

        const said: string[] = [];
        const running = run(database, script, { ...QUICK, lock_attempts: '20' }, said);
        // M7.32-AC-08: the step says that it waits when it has waited for a second, whatever the limit of one try is.
        // The lock is held until it has said so, however long a slow computer takes to get there.
        while (!said.some(notice => notice.includes('waiting for a lock'))) {
            await sleep(20);
        }
        await lock.release();
        const notices = await running;

        // M7.19-AC-09: one line, with the table, the session that holds the lock and since when.
        expect(notices[0]).toMatch(/^20260302-0900-a, part column: waiting for a lock\. Held by another session: customer: process \d+, user \w+, application bookshop-report, AccessExclusiveLock since \d{4}-\d\d-\d\d [^.]*\.\d+[+-]\d\d\. Each try takes at most 300ms; tries: 20\.$/);
        // The next line comes after a minute, not with every try.
        expect(notices.filter(notice => notice.includes('waiting for a lock'))).toHaveLength(1);
        expect(notices.slice(-3)).toEqual(['20260302-0900-a, part column: done', '20260302-0900-a, part after: done', 'Done: 2 steps ran.']);
        const attempts = (await rows(database, "select state from mig_part_run where part = 'column' order by id")).map(row => row.state);
        expect(attempts.length).toBeGreaterThanOrEqual(2);
        expect(attempts.slice(0, -1).every(state => state === 'no lock')).toBe(true);
        expect(attempts[attempts.length - 1]).toBe('done');
    });

    test('when every attempt fails, the run ends with a failure that names the snippet, the part and the table; the next run repeats the step', async () => {
        const database = await bookshop();
        const lock = await lockedBy(database, 'customer');
        const script = await scriptWith(COLUMN);

        const notices: string[] = [];
        const message = await failure(run(database, script, { ...QUICK, lock_attempts: '2' }, notices));

        // M7.19-AC-09: with a limit of tries the run ends, and says that nothing is wrong and what to do.
        expect(message).toBe('20260302-0900-a, part column: no lock within 300ms in 2 tries. Locked by another session: customer. '
            + 'Nothing is wrong with the database: start the same run again when the table is free.');
        expect(notices.at(-1)).toBe('Stopped at a lock. Nothing is wrong with the database: start the same run again when the table is free.');
        // M7.19-AC-10: the ledger has the kind of the end of the run, and the state for a reader of the meta table.
        expect(await rows(database, 'select outcome from mig_run order by id')).toEqual([{ outcome: 'gave up at a lock' }]);
        expect(await rows(database, "select value from mig_meta where key = 'run'")).toEqual([{ value: 'no lock: 20260302-0900-a, part column' }]);
        expect((await rows(database, 'select part, state, error_code from mig_part_run order by id')).map(row => `${row.part} ${row.state} ${row.error_code}`))
            .toEqual(['column no lock 55P03', 'column failed 55P03']);
        expect((await model(database)).tables.find(table => table.name === 'book')!.columns.map(column => column.name)).not.toContain('b');
        // M4.4-AC-14: who holds the lock, but not the text of its statement.
        const blocker = /^customer: process \d+, user \w+, application bookshop-report, AccessExclusiveLock since \d{4}-\d\d-\d\d /;
        const tries = await rows(database, "select error_detail from mig_part_run where part = 'column' order by id");
        expect(tries.map(row => row.error_detail)).toEqual([expect.stringMatching(blocker), expect.stringMatching(blocker)]);
        const log = await rows(database, "select event, message from mig_log where part = 'column' order by id");
        expect(log.map(row => row.event)).toEqual(['started', 'no lock', 'attempt', 'started', 'gave up at a lock']);
        expect(log[1].message).toMatch(/Locked by another session: customer\. customer: process \d+, user \w+, application bookshop-report, AccessExclusiveLock since /);
        expect(JSON.stringify(await rows(database, 'select * from mig_part_run')) + JSON.stringify(await rows(database, 'select * from mig_log'))).not.toContain('lock table');

        await lock.release();
        expect(await run(database, script, QUICK)).toEqual(['20260302-0900-a, part column: done', '20260302-0900-a, part after: done', 'Done: 2 steps ran.']);
    });

    test('a session in another database of the server is not named, even where its table has the same number', async () => {
        const database = await bookshop();
        const other = await bookshop();
        const lock = await lockedBy(database, 'customer');
        const elsewhere = await lockedBy(other, 'book');
        const script = await scriptWith(COLUMN);

        const message = await failure(run(database, script, { ...QUICK, lock_attempts: '1' }));

        expect(message).toBe('20260302-0900-a, part column: no lock within 300ms in 1 try. Locked by another session: customer. '
            + 'Nothing is wrong with the database: start the same run again when the table is free.');
        await lock.release();
        await elsewhere.release();
    });

    // M4.4-AC-16: PGlite has no timers, so these limits are shown here.
    test('statement_timeout is the time a statement may take', async () => {
        const database = await bookshop();
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - slow:', '      native:', '        postgresql: select pg_sleep(5)'] });

        // Long enough for the statements of the script itself on a slow computer: on Windows in the workflow one of them once took more than 200 ms and was ended in place of the part.
        const message = await failure(run(database, script, { statement_timeout: '1500ms' }));

        expect(message).toBe('20260302-0900-a, part slow: canceling statement due to statement timeout');
    });

    // M7.19-AC-09
    test('without a parameter a step waits for the lock without an end, and says so once a minute, or as often as lock_report says', async () => {
        const database = await bookshop();
        const lock = await lockedBy(database, 'customer');
        const script = await scriptWith(COLUMN);

        const running = run(database, script, { lock_timeout: '100ms', lock_pause: '0', lock_report: '600ms' });
        // A fixed time was too short twice on a slow computer of the workflow, where the run had not reached its first try when
        // the lock was given back: the test waits until a session of the database waits for a lock, and then for four reports.
        await aSessionWaitsForALock(database);
        await sleep(2500);
        await lock.release();
        const notices = await running;

        expect(notices[0]).toMatch(/^20260302-0900-a, part column: waiting for a lock\. Held by another session: customer: .* Each try takes at most 100ms; tries: without a limit\.$/);
        const still = notices.filter(notice => notice.startsWith('20260302-0900-a, part column: still waiting for a lock, for '));
        expect(still.length).toBeGreaterThanOrEqual(2);
        expect(still.length).toBeLessThanOrEqual(7);
        expect(still[0]).toMatch(/^20260302-0900-a, part column: still waiting for a lock, for \d+ seconds?\. Held by another session: customer: process \d+, /);
        expect(notices.slice(-3)).toEqual(['20260302-0900-a, part column: done', '20260302-0900-a, part after: done', 'Done: 2 steps ran.']);
        expect(await rows(database, 'select outcome from mig_run')).toEqual([{ outcome: 'done' }]);
    });
});

// M4.4-AC-09
describe('A session that is used again', () => {
    test('fails outside a transaction and stays open; a second session runs the corrected script without waiting; then the first finds nothing to do', async () => {
        const database = await bookshop();
        const broken = await scriptWith({ '20260302-0900-a': ['parts:', '  - index:', '      do: create index concurrently ix_customer_x on customer (no_such_column)'] });
        const corrected = await scriptWith({ '20260302-0900-a': ['parts:', '  - index:', '      do: create index concurrently ix_customer_x on customer (name)'] });
        const first = await connect(database);
        const second = await connect(database);
        const notices = (client: pg.Client, script: string) => {
            const received: string[] = [];
            return runScript(script, executeOn(client), { parameters: RUN_PARAMETERS, onNotice: notice => received.push(notice) }).then(() => received);
        };

        expect(await failure(runScript(broken, executeOn(first), { parameters: RUN_PARAMETERS })))
            .toBe('20260302-0900-a, part index: column "no_such_column" does not exist');
        const started = performance.now();
        // The first session lives and sent the last statements of the script: its run is recorded as failed, not as one that ended without a word.
        // M7.28-AC-02: the runner told the script what failed, so the try is failed. What it may have left is removed before the next try.
        expect(await rows(database, 'select state, error_code from mig_part_run')).toEqual([{ state: 'failed', error_code: '42703' }]);
        expect(await notices(second, corrected)).toEqual(['index "ix_customer_x" does not exist, skipping', '20260302-0900-a, part index: done', 'Done: 1 step ran.']);
        happensWithin('the second session goes on without waiting for the first', performance.now() - started, 3000);
        expect(await notices(first, corrected)).toEqual(['20260302-0900-a, part index: already done', 'Nothing to do.']);
        expect((await first.query("select current_setting('search_path') as path")).rows).toEqual([{ path: '"$user", public' }]);
    });
});

// M4.2-AC-16, M4.2-AC-17
describe('A statement outside a transaction on a real server', () => {
    const INDEX = { '20260302-0900-a': ['parts:', '  - index:', '      do: create index concurrently ix_customer_name on customer (name)'] };

    // M4.4-AC-18, M7.28-AC-02: the statement waits once, with the patience of all the tries. Without a limit of tries it would wait for the writer without an end.
    test('with one try it obeys lock_timeout while it waits for an older transaction; the run gives up there and is not failed, and the session gets its limit back', async () => {
        const database = await bookshop();
        const writer = await connect(database);
        await writer.query('begin; update customer set name = name where id = 1');
        const runner = await connect(database);
        await runner.query("set lock_timeout = '1min'");
        const script = await scriptWith(INDEX);

        const started = performance.now();
        const message = await failure(runScript(script, executeOn(runner), { parameters: { ...RUN_PARAMETERS, lock_timeout: '500ms', lock_attempts: '1' } }));

        expect(message).toBe('20260302-0900-a, part index: canceling statement due to lock timeout');
        happensWithin('a statement gives up at its lock timeout of half a second', performance.now() - started, 3000);
        expect(await rows(database, 'select state, error_code from mig_part_run')).toEqual([{ state: 'failed', error_code: '55P03' }]);
        expect(await rows(database, 'select outcome from mig_run')).toEqual([{ outcome: 'gave up at a lock' }]);
        expect((await runner.query("select current_setting('lock_timeout') as limit")).rows).toEqual([{ limit: '1min' }]);
        await writer.query('commit');
        expect(said(await run(database, script))).toEqual(['20260302-0900-a, part index: done', 'Done: 1 step ran.']);
        expect(await rows(database, "select indisvalid from pg_index where indexrelid = 'ix_customer_name'::regclass")).toEqual([{ indisvalid: true }]);
    });

    test('PostgreSQL refuses it inside a transaction, and the script sends it on its own', async () => {
        const database = await bookshop();
        const client = await connect(database);
        await client.query('begin');
        await expect(client.query('create index concurrently ix_inside on customer (name)')).rejects.toThrow('CREATE INDEX CONCURRENTLY cannot run inside a transaction block');
        await client.query('rollback');

        expect(said(await run(database, await scriptWith(INDEX)))).toEqual(['20260302-0900-a, part index: done', 'Done: 1 step ran.']);
        expect(await rows(database, "select indisvalid from pg_index where indexrelid = 'ix_customer_name'::regclass")).toEqual([{ indisvalid: true }]);
    });

    test('one whose session is ended in the middle leaves an invalid index; the next run removes it and builds the index', async () => {
        const database = await bookshop();
        const script = await scriptWith(INDEX);
        // An open transaction that wrote to the table makes the index build wait after it has created the index entry.
        const writer = await connect(database);
        await writer.query("begin; update customer set name = name || '!' where id = 1");
        const runner = await connect(database);
        const running = failure(runScript(script, executeOn(runner), { parameters: RUN_PARAMETERS }));
        const killer = await connect(database);
        let invalid = 0;
        while (invalid === 0) {
            await sleep(100);
            invalid = (await killer.query("select 1 from pg_index where indexrelid = to_regclass('ix_customer_name') and not indisvalid")).rowCount ?? 0;
        }
        await killer.query("select pg_terminate_backend(pid) from pg_stat_activity where query like 'create index concurrently%' and pid <> pg_backend_pid()");

        expect(await running).toMatch(/^20260302-0900-a, part index: .*terminat/i);
        await writer.query('commit');
        expect(await rows(database, "select indisvalid from pg_index where indexrelid = 'ix_customer_name'::regclass")).toEqual([{ indisvalid: false }]);
        expect((await rows(database, 'select state from mig_part_run')).map(row => row.state)).toEqual(['started']);

        expect(await run(database, script)).toEqual([DIED, '20260302-0900-a, part index: done', 'Done: 1 step ran.']);
        expect(await rows(database, "select indisvalid from pg_index where indexrelid = 'ix_customer_name'::regclass")).toEqual([{ indisvalid: true }]);
        expect((await rows(database, 'select state from mig_part_run order by id')).map(row => row.state)).toEqual(['abandoned', 'done']);
    });
});

// M4.2-AC-18, M4.2-AC-19
describe('Roles', () => {
    test('the script runs as the owner of the schema, who is no superuser; an application needs read access to the meta table only', async () => {
        const database = await bookshop();
        const admin = await connect(database);
        const suffix = database;
        await admin.query(`
            create role owner_${suffix} login nosuperuser;
            create role app_${suffix} login nosuperuser;
            create schema shop authorization owner_${suffix};`);
        const owner = await connect(database, `owner_${suffix}`);
        await runScript(emptyLedgerScript(), executeOn(owner), { parameters: { schema: 'shop', install: 'yes' } });
        await owner.query('create table shop.customer (id bigint primary key, name varchar(100), mail varchar(255))');
        const script = await scriptWith({ '20260302-0900-a': [
            'parts:', '  - mandatory:', '      column-set-not-null: { table: customer, column: name }',
            '  - index:', '      do: create index concurrently ix_customer_name on customer (name)',
        ] });

        const notices: string[] = [];
        await runScript(script, executeOn(owner), { parameters: { schema: 'shop', install: 'yes' }, onNotice: notice => notices.push(notice) });

        expect(said(notices)).toEqual(['20260302-0900-a, part mandatory: done', '20260302-0900-a, part index: done', 'Done: 5 steps ran.']);
        expect(await rows(database, `select rolsuper from pg_roles where rolname = 'owner_${suffix}'`)).toEqual([{ rolsuper: false }]);
        expect(await rows(database, "select tableowner from pg_tables where schemaname = 'shop' and tablename = 'mig_meta'")).toEqual([{ tableowner: `owner_${suffix}` }]);

        const application = await connect(database, `app_${suffix}`);
        await expect(application.query("select value from shop.mig_meta where key = 'fingerprint'")).rejects.toThrow('permission denied for schema shop');
        await owner.query(`grant usage on schema shop to app_${suffix}; grant select on shop.mig_meta to app_${suffix}`);
        expect((await application.query("select value from shop.mig_meta where key = 'fingerprint'")).rows).toEqual([{ value: fingerprintOf(script) }]);
        await expect(application.query('select * from shop.mig_part_run')).rejects.toThrow('permission denied for table mig_part_run');
        await expect(application.query('select * from shop.customer')).rejects.toThrow('permission denied for table customer');
        expect(server().host).toBe('127.0.0.1');
    });
});
