import { describe, expect, test } from 'vitest';
import { fingerprintOf } from '@openbrod/migace-postgresql';
import { emptyLedgerScript, scriptWith } from '../script/support.js';
import { useServer } from './support.js';
import { happensWithin } from '../../../tools/testing/time.js';

const { connect, run, rows, server } = useServer();
let databases = 0;

const ROWS = 1_000_000;

/** The books of a shop: the column `title` is mandatory and has an index and a unique constraint. */
const tableWith = (rows: number) => [
    'create table shop_book (id bigint primary key, title text not null, note text)',
    `insert into shop_book (id, title, note) select n, 'title ' || n, 'n' || n from generate_series(1, ${rows}) as n`,
    'create index ix_shop_book_title_note on shop_book (title, note)',
    'alter table shop_book add constraint uq_shop_book_title unique (title)',
];
const BEFORE = { '20260301-0900-r': ['parts:', '  - p:', '      do: alter table shop_book add column r integer'] };
/** The rename says what the new column has: the same index and constraint, with the new name in them. */
const RENAME = { ...BEFORE, '20260302-0900-a': ['parts:', '  - rename:', '      column-rename: { table: shop_book, from: title, to: name }',
    '      new-column:',
    '        - alter table shop_book add column name text not null',
    '        - create index ix_shop_book_title_note on shop_book (name, note)',
    '        - alter table shop_book add constraint uq_shop_book_title unique (name)'] };
/** An index of the author, in a part of the phase start. */
const INDEX = { ...BEFORE, '20260302-0900-a': ['parts:', '  - index:', '      do: create index ix_shop_book_note on shop_book (note, title)'] };

/** M7.21-AC-17: a new column with the word unique, in a part of the phase start. */
const UNIQUE_COLUMN = { ...BEFORE, '20260302-0900-a': ['parts:', '  - code:', '      do: alter table shop_book add column code text unique'] };
/** M7.21-AC-18: a primary key on a column that is not mandatory yet. The table has lost its key before, and kept a unique index for the writes of the application. */
const PRIMARY_KEY = { ...BEFORE, '20260302-0900-a': ['parts:', '  - key:', '      do: alter table shop_book add constraint pk_shop_book primary key (id)'] };
const WITHOUT_A_KEY = ['create unique index ux_shop_book_id on shop_book (id)', 'alter table shop_book drop constraint shop_book_pkey', 'alter table shop_book alter column id drop not null'];
/** M7.21-AC-19: an index in the SQL of the database, written without "concurrently": it is sent as written. */
const NATIVE_INDEX = { ...BEFORE, '20260302-0900-a': ['parts:', '  - index:', '      native:', '        postgresql: create index ix_shop_book_native on shop_book (lower(note))'] };

/**
 * What a write of the application may wait for a lock while these steps work, in milliseconds. It was the limit of one
 * try of a run until question 175 made a try half a second. A write waits here behind the work of a step, a catalog
 * change or a portion of a copy, and not behind a try that waits: the bound of these tests stays what it was.
 */
const LOCK_LIMIT = 5000;

/** A database with the table, finished at the release before the upgrade, and the script of the upgrade. */
async function shopWith(rows: number, snippets: Record<string, string[]> = RENAME, more: string[] = []): Promise<{ database: string, upgrade: string }> {
    const database = `large_${++databases}`;
    await server().createDatabase(database);
    await run(database, emptyLedgerScript());
    const client = await connect(database);
    for (const sql of [...tableWith(rows), ...more]) {
        await client.query(sql);
    }
    await client.end();
    const before = await scriptWith(BEFORE, { ha: true });
    await run(database, before);
    return { database, upgrade: await scriptWith(snippets, { ha: true, compatible: [fingerprintOf(before)!] }) };
}

/**
 * The older version of the application while something else runs: it writes one row after the other, each with the
 * old name of the column, and notes how long the longest write took. A third session looks every few milliseconds
 * whether the writer waits for a lock, and for whom: `locked` is the longest such wait, with the statement that held the lock.
 *
 * A fourth session writes one row of a table that the upgrade never touches, again and again: `disk` is its longest
 * write. No lock of the upgrade can hold it up, so what it waits for is the computer: a commit waits for the disk, and
 * every session that commits at that moment waits with it, also the one that holds the rows of a portion of the copy.
 */
async function whileOlderWrites(database: string, running: () => Promise<unknown>): Promise<{ longest: number, writes: number, locked: number, by: string, disk: number }> {
    const writer = await connect(database);
    const watcher = await connect(database);
    const control = await connect(database);
    await control.query('create table if not exists a_table_of_its_own (id integer primary key, written integer not null)');
    await control.query('insert into a_table_of_its_own values (1, 0) on conflict do nothing');
    let disk = 0;
    const [{ pid }] = (await writer.query('select pg_backend_pid() as pid')).rows;
    let [longest, writes, go] = [0, 0, true];
    const writing = (async () => {
        for (let count = 0; go; count++) {
            const at = performance.now();
            await writer.query('update shop_book set title = $1 where id = $2', [`changed ${count}`, 1 + (count * 7919) % ROWS]);
            longest = Math.max(longest, performance.now() - at);
            writes++;
        }
    })();
    let [locked, by, since] = [0, '', undefined as number | undefined];
    const watching = (async () => {
        while (go) {
            const [waits] = (await watcher.query(`select (select left(b.query, 80) from pg_stat_activity b where b.pid = any(pg_blocking_pids(a.pid)) limit 1) as blocker
                from pg_stat_activity a where a.pid = $1 and a.wait_event_type = 'Lock'`, [pid])).rows;
            since = waits ? since ?? performance.now() : undefined;
            if (since !== undefined && performance.now() - since > locked) {
                [locked, by] = [performance.now() - since, String(waits.blocker).replace(/\s+/g, ' ')];
            }
            await new Promise(resolve => setTimeout(resolve, 5));
        }
    })();
    const controlling = (async () => {
        while (go) {
            const at = performance.now();
            await control.query('update a_table_of_its_own set written = written + 1 where id = 1');
            disk = Math.max(disk, performance.now() - at);
        }
    })();
    try {
        await running();
    } finally {
        go = false;
        await Promise.all([writing, watching, controlling]);
        await control.query('drop table a_table_of_its_own');
        await writer.end();
        await watcher.end();
        await control.end();
    }
    return { longest, writes, locked, by, disk };
}

/**
 * The longest wait for a lock that the upgrade is answerable for: what goes beyond the longest wait of a write that
 * no lock held up. On the computers of the workflow a commit waited for the disk for up to eight seconds on Windows.
 */
const beyondTheDisk = (locked: number, disk: number) => Math.max(0, locked - disk);

// M7.17-AC-14, M7.17-AC-15
describe('The rename of a column on a table of a million rows, in the phase start', () => {
    test('a write of the older version never waits as long as the lock limit of a part, and the new column has its values, its index and its unique constraint', async () => {
        const { database, upgrade } = await shopWith(ROWS);

        const started = performance.now();
        const { longest, writes, locked, by, disk } = await whileOlderWrites(database, () => run(database, upgrade, { phase: 'start' }));

        console.log(`MEASURED rename of a column, phase start, ${ROWS} rows: ${Math.round(performance.now() - started)} ms; `
            + `${writes} writes of the older version, the longest took ${Math.round(longest)} ms, the longest wait for a lock ${Math.round(locked)} ms${by ? ` (behind: ${by})` : ''}; `
            + `the longest write to a table of its own ${Math.round(disk)} ms`);
        const steps = await rows(database, `select step, round(extract(epoch from ended_at - started_at) * 1000) as ms, left(regexp_replace(sql, '\\s+', ' ', 'g'), 60) as sql
            from mig_part_run where part = 'rename' and state = 'done' order by step`);
        console.log(steps.map(step => `MEASURED step ${step.step}: ${step.ms} ms, ${step.sql}`).join('\n'));
        expect(writes).toBeGreaterThan(100);
        // The wait for a lock is what must stay under the limit, as far as the upgrade is answerable for it. On Windows in the workflow
        // a write took up to 6.3 s with a wait for a lock of 1.3 s, and once it waited 7.9 s behind a portion of the copy whose commit
        // waited for the disk: the write to a table of its own measures that wait of the disk.
        happensWithin('a write of the older version gets its lock, the wait of the disk apart', beyondTheDisk(locked, disk), LOCK_LIMIT);
        happensWithin('a write of the older version ends', longest, 6 * LOCK_LIMIT);
        expect(await rows(database, 'select count(*)::integer as differing from shop_book where name is distinct from title')).toEqual([{ differing: 0 }]);
        expect((await rows(database, "select indexdef from pg_indexes where tablename = 'shop_book' and indexdef like '%name%' order by 1"))
            .map(row => String(row.indexdef).replace(/INDEX \S+ ON/, 'INDEX … ON'))).toEqual([
            'CREATE INDEX … ON public.shop_book USING btree (name, note)',
            'CREATE UNIQUE INDEX … ON public.shop_book USING btree (name)',
        ]);
        expect(await rows(database, 'select count(*)::integer as invalid from pg_index where not indisvalid')).toEqual([{ invalid: 0 }]);
    }, 600_000);

    // M7.17-AC-15
    test('an index of the author in a part of the phase start is built the same way: no write waits as long as the lock limit', async () => {
        const { database, upgrade } = await shopWith(ROWS, INDEX);

        const started = performance.now();
        const { longest, writes, locked, disk } = await whileOlderWrites(database, () => run(database, upgrade, { phase: 'start' }));

        console.log(`MEASURED index of the author, phase start, ${ROWS} rows: ${Math.round(performance.now() - started)} ms; `
            + `${writes} writes of the older version, the longest took ${Math.round(longest)} ms, the longest wait for a lock ${Math.round(locked)} ms; `
            + `the longest write to a table of its own ${Math.round(disk)} ms`);
        expect(writes).toBeGreaterThan(100);
        // As above: the wait for a lock beyond the wait of the disk is the measure, and the whole time of a write only has a wide bound.
        happensWithin('a write of the older version gets its lock, the wait of the disk apart', beyondTheDisk(locked, disk), LOCK_LIMIT);
        happensWithin('a write of the older version ends', longest, 6 * LOCK_LIMIT);
        expect(await rows(database, "select indisvalid from pg_index where indexrelid = 'ix_shop_book_note'::regclass")).toEqual([{ indisvalid: true }]);
    }, 600_000);
});

// M7.21-AC-20
describe('The last indexes of MigQL that blocked writes, on a table of a million rows, in the phase start', () => {
    const stepsOf = async (database: string, part: string) => (await rows(database, `select step, round(extract(epoch from ended_at - started_at) * 1000) as ms, left(regexp_replace(sql, '\\s+', ' ', 'g'), 90) as sql
        from mig_part_run where part = '${part}' and state = 'done' order by step`)).map(step => `MEASURED step ${step.step}: ${step.ms} ms, ${step.sql}`).join('\n');

    // M7.21-AC-17
    test('"unique" in add column: the column, its index while the table is written, and the constraint that takes it; no write waits as long as the lock limit', async () => {
        const { database, upgrade } = await shopWith(ROWS, UNIQUE_COLUMN);

        const { longest, writes, locked, disk } = await whileOlderWrites(database, () => run(database, upgrade, { phase: 'start' }));

        console.log(`MEASURED unique in add column, phase start, ${ROWS} rows: ${writes} writes of the older version, the longest took ${Math.round(longest)} ms, `
            + `the longest wait for a lock ${Math.round(locked)} ms; the longest write to a table of its own ${Math.round(disk)} ms\n${await stepsOf(database, 'code')}`);
        expect(writes).toBeGreaterThan(100);
        happensWithin('a write of the older version gets its lock, the wait of the disk apart', beyondTheDisk(locked, disk), LOCK_LIMIT);
        expect(await rows(database, "select c.contype, i.indisvalid, i.indisunique from pg_constraint c join pg_index i on i.indexrelid = c.conindid where c.conname = 'shop_book_code_key'"))
            .toEqual([{ contype: 'u', indisvalid: true, indisunique: true }]);
        expect(await rows(database, "select sql from mig_part_run where part = 'code' and state = 'done' order by step")).toEqual([
            { sql: 'alter table shop_book add column code text' },
            { sql: 'create unique index concurrently shop_book_code_key on shop_book (code)' },
            { sql: 'alter table shop_book add constraint shop_book_code_key unique using index shop_book_code_key' },
        ]);
    }, 600_000);

    // M7.21-AC-18
    test('a primary key on a column that is not mandatory yet: its rule is proven apart, its index is built while the table is written, and the key takes both in a moment', async () => {
        const { database, upgrade } = await shopWith(ROWS, PRIMARY_KEY, WITHOUT_A_KEY);

        const { longest, writes, locked, disk } = await whileOlderWrites(database, () => run(database, upgrade, { phase: 'start' }));

        console.log(`MEASURED primary key, phase start, ${ROWS} rows: ${writes} writes of the older version, the longest took ${Math.round(longest)} ms, `
            + `the longest wait for a lock ${Math.round(locked)} ms; the longest write to a table of its own ${Math.round(disk)} ms\n${await stepsOf(database, 'key')}`);
        expect(writes).toBeGreaterThan(100);
        happensWithin('a write of the older version gets its lock, the wait of the disk apart', beyondTheDisk(locked, disk), LOCK_LIMIT);
        expect(await rows(database, "select c.conname, i.indisvalid from pg_constraint c join pg_index i on i.indexrelid = c.conindid where c.conrelid = 'shop_book'::regclass and c.contype = 'p'"))
            .toEqual([{ conname: 'pk_shop_book', indisvalid: true }]);
        expect(await rows(database, "select attnotnull from pg_attribute where attrelid = 'shop_book'::regclass and attname = 'id'")).toEqual([{ attnotnull: true }]);
        // What MIG-Ace made for the way is gone again.
        expect(await rows(database, "select conname from pg_constraint where conrelid = 'shop_book'::regclass and conname like 'mig\\_%'")).toEqual([]);
        expect((await rows(database, "select step from mig_part_run where part = 'key' and state = 'done' order by step")).map(row => row.step)).toEqual([1, 2, 3, 4, 5]);
    }, 600_000);

    // M7.21-AC-19: the other side. What the author wrote in the SQL of the database is sent as written, and a write waits behind it.
    test('an index in native SQL without "concurrently" is built as written, and the application waits for it: the editor has said so', async () => {
        const { database, upgrade } = await shopWith(ROWS, NATIVE_INDEX);

        const { writes, locked, by } = await whileOlderWrites(database, () => run(database, upgrade, { phase: 'start' }));

        console.log(`MEASURED index in native SQL without concurrently, phase start, ${ROWS} rows: ${writes} writes of the older version, the longest wait for a lock ${Math.round(locked)} ms${by ? ` (behind: ${by})` : ''}`);
        expect(await rows(database, "select sql from mig_part_run where part = 'index' and state = 'done'")).toEqual([{ sql: 'create index ix_shop_book_native on shop_book (lower(note))' }]);
        expect(await rows(database, "select indisvalid from pg_index where indexrelid = 'ix_shop_book_native'::regclass")).toEqual([{ indisvalid: true }]);
        expect(locked).toBeGreaterThan(0);
    }, 600_000);
});

// M7.17-AC-15
describe('An index of a rename whose build is broken in the middle', () => {
    const sleep = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));
    const ofTheRename = "select c.relname, i.indisvalid from pg_index i join pg_class c on c.oid = i.indexrelid where c.relname like 'mig\\_n\\_%' order by i.indisvalid, c.relname";

    test('is left as an index that is not valid; the next run drops it, builds it again, and goes on to the end of the phase', async () => {
        const { database, upgrade } = await shopWith(1000);
        // An open transaction that looks at the database as it was makes the build wait before its last step, when the index
        // is in the catalog and not valid yet. It holds no lock on the table, so the steps before the index pass.
        const writer = await connect(database);
        await writer.query('begin transaction isolation level repeatable read; select count(*) from mig_meta');
        const running = run(database, upgrade, { phase: 'start' }).then(() => 'no failure', error => (error as Error).message);
        const killer = await connect(database);
        for (let invalid = 0; invalid === 0;) {
            await sleep(100);
            invalid = (await killer.query("select 1 from pg_index i join pg_class c on c.oid = i.indexrelid where c.relname like 'mig\\_n\\_%' and not i.indisvalid")).rowCount ?? 0;
        }
        await killer.query("select pg_terminate_backend(pid) from pg_stat_activity where query like 'create index concurrently%' and pid <> pg_backend_pid()");

        expect(await running).toMatch(/^20260302-0900-a, part rename: .*terminat/i);
        await writer.query('commit');
        expect((await rows(database, ofTheRename)).map(row => row.indisvalid)).toEqual([false]);

        const again = await run(database, upgrade, { phase: 'start' });

        // The four steps before the index are done: the column, the function, the trigger, and the note of the names. The run makes the index and the steps behind it, up to the end of the phase.
        // M7.19-AC-06: the session of the first run was ended by the server, so that run could not say that it ended.
        expect(again).toEqual(['The run before this one ended without a word: its session was lost, its process was stopped, or it failed where it could record nothing. This run goes on where it stopped.',
            '20260301-0900-r, part p: already done', 'Done: 10 steps ran.']);
        expect((await rows(database, ofTheRename)).map(row => row.indisvalid)).toEqual([true, true]);
        expect((await rows(database, "select state from mig_part_run where part = 'rename' and step = 5 order by id")).map(row => row.state)).toEqual(['abandoned', 'done']);
        expect(await rows(database, 'select count(*)::integer as differing from shop_book where name is distinct from title')).toEqual([{ differing: 0 }]);
    });
});

// M7.28-AC-02: the play of the tester. A report of twenty seconds on another table was enough to end the build at the limit of one wait.
describe('An index that is built while a report reads another table', () => {
    const sleep = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

    /** A report: a transaction that looks at the database as it was when it began, has read a table of its own, and stays open. */
    async function report(database: string): Promise<{ pid: number, end: () => Promise<void> }> {
        const client = await connect(database);
        await client.query("set application_name = 'the report'");
        await client.query('create table if not exists a_table_of_the_report (id integer)');
        await client.query('begin transaction isolation level repeatable read');
        await client.query('select count(*) from a_table_of_the_report');
        const [{ pid }] = (await client.query('select pg_backend_pid() as pid')).rows;
        return {
            pid,
            end: async () => {
                await client.query('commit');
                await client.end();
            },
        };
    }
    const tries = (database: string) => rows(database, "select state, error_code, error_message from mig_part_run where part = 'index' order by id");
    const validIndexes = async (database: string) => (await rows(database, "select i.indisvalid from pg_index i join pg_class c on c.oid = i.indexrelid where c.relname = 'ix_shop_book_note'")).map(row => row.indisvalid);

    test('waits for the report for as long as it takes, says before the wait whom it waits for, and is built when the report has ended', async () => {
        const { database, upgrade } = await shopWith(1000, INDEX);
        const reader = await report(database);
        // A session of the application that has no transaction open holds nothing up, and is not named.
        const idle = await connect(database);
        const [{ pid: idlePid }] = (await idle.query('select pg_backend_pid() as pid')).rows;
        const notices: string[] = [];

        // The limit of one wait is a second, and the report stays open for three: before, the build ended at that limit.
        const running = run(database, upgrade, { phase: 'start', lock_timeout: '1s' }, notices);
        while ((await tries(database)).length === 0) {
            await sleep(100);
        }
        await sleep(3000);
        expect((await tries(database)).map(row => row.state)).toEqual(['started']);
        await reader.end();
        await running;

        expect(notices.filter(notice => notice.includes('waits for every transaction'))).toEqual([expect.stringMatching(new RegExp(
            '^20260302-0900-a, part index: this statement runs outside a transaction and waits for every transaction of this database that began before it, also for one that never touches the table\\. '
            // A question of this test about the tries can be open in the moment the statement looks: it is named too, and truly so.
            + `Open now: process ${reader.pid}, user \\S+, application the report, since \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d UTC(; process \\d+, user \\S+, application unknown, since [^;]* UTC)*\\. It waits without a limit\\.$`))]);
        expect(notices.join('\n')).not.toContain(`process ${idlePid},`);
        expect((await tries(database)).map(row => row.state)).toEqual(['done']);
        expect(await validIndexes(database)).toEqual([true]);
        expect(await rows(database, "select message from mig_log where event = 'waits for'")).toEqual([{ message: expect.stringContaining(`process ${reader.pid}, `) }]);
    });

    test('with a limit of tries it gives up after the time of all of them: the run is not failed, the try names the report, no index is left behind, and the next run builds it', async () => {
        const { database, upgrade } = await shopWith(1000, INDEX);
        const reader = await report(database);

        const refused = await run(database, upgrade, { phase: 'start', lock_attempts: '2', lock_timeout: '1s', lock_pause: '0s' }).then(() => 'no failure', error => (error as Error).message);

        expect(refused).toMatch(/^20260302-0900-a, part index: canceling statement due to lock timeout/);
        expect(await tries(database)).toEqual([{ state: 'failed', error_code: '55P03', error_message: expect.stringMatching(new RegExp(
            '^no lock within 2s\\. The statement waited for a lock, or for a transaction of this database that began before it\\. '
            + `Open now: process ${reader.pid}, user \\S+, application the report, since .* UTC\\. Nothing is wrong with the database: start the same run again\\.$`)) }]);
        expect(await rows(database, 'select outcome from mig_run order by id desc limit 1')).toEqual([{ outcome: 'gave up at a lock' }]);
        expect(await rows(database, "select value from mig_meta where key = 'phase-run'")).toEqual([{ value: 'no lock: 20260302-0900-a, part index' }]);
        expect(await validIndexes(database)).toEqual([]);

        await reader.end();
        await run(database, upgrade, { phase: 'start' });
        expect(await validIndexes(database)).toEqual([true]);
        expect((await tries(database)).map(row => row.state)).toEqual(['failed', 'done']);
    });
});
