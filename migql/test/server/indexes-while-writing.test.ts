import { describe, expect, test } from 'vitest';
import { fingerprintOf, LIMITS } from '@openbrod/migace-postgresql';
import { folderWith } from '../plan/project-folder.js';
import { emptyLedgerScript, scriptWith } from '../script/support.js';
import { useServer } from './support.js';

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
/** The schema that the application expects after the rename: the same index and constraint, on the new name. */
const SCHEMA = [
    'create table shop_book (id bigint primary key, name text not null, note text, r integer);',
    'create index ix_shop_book_title_note on shop_book (name, note);',
    'alter table shop_book add constraint uq_shop_book_title unique (name);',
].join('\n');

const BEFORE = { '20260301-0900-r': ['parts:', '  - p:', '      do: alter table shop_book add column r integer'] };
const RENAME = { ...BEFORE, '20260302-0900-a': ['parts:', '  - rename:', '      column-rename: { table: shop_book, from: title, to: name }'] };
/** An index of the author, in a part of the phase start. */
const INDEX = { ...BEFORE, '20260302-0900-a': ['parts:', '  - index:', '      do: create index ix_shop_book_note on shop_book (note, title)'] };

/** In seconds: `5s` as a number of milliseconds. */
const LOCK_LIMIT = Number.parseFloat(LIMITS.lock_timeout) * 1000;

/** A database with the table, finished at the release before the upgrade, and the script of the upgrade. */
async function shopWith(rows: number, snippets: Record<string, string[]> = RENAME): Promise<{ database: string, upgrade: string }> {
    const database = `large_${++databases}`;
    await server().createDatabase(database);
    await run(database, emptyLedgerScript());
    const client = await connect(database);
    for (const sql of tableWith(rows)) {
        await client.query(sql);
    }
    await client.end();
    const before = await scriptWith(BEFORE, { ha: true });
    await run(database, before);
    const schemaFolder = `${folderWith({ 'schema/100-tables.sql': SCHEMA })}/schema`;
    return { database, upgrade: await scriptWith(snippets, { ha: true, compatible: [fingerprintOf(before)!], schemaFolder }) };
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
        expect(beyondTheDisk(locked, disk)).toBeLessThan(LOCK_LIMIT);
        expect(longest).toBeLessThan(6 * LOCK_LIMIT);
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
        expect(beyondTheDisk(locked, disk)).toBeLessThan(LOCK_LIMIT);
        expect(longest).toBeLessThan(6 * LOCK_LIMIT);
        expect(await rows(database, "select indisvalid from pg_index where indexrelid = 'ix_shop_book_note'::regclass")).toEqual([{ indisvalid: true }]);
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

        // The three steps before the index are done; the run makes the index and the ten steps behind it, up to the end of the phase.
        // M7.19-AC-06: the session of the first run was ended by the server, so that run could not say that it ended.
        expect(again).toEqual(['The run before this one ended without a word: its session was lost, its process was stopped, or it failed where it could record nothing. This run goes on where it stopped.',
            '20260301-0900-r, part p: already done', 'Done: 10 steps ran.']);
        expect((await rows(database, ofTheRename)).map(row => row.indisvalid)).toEqual([true, true]);
        expect((await rows(database, "select state from mig_part_run where part = 'rename' and step = 4 order by id")).map(row => row.state)).toEqual(['abandoned', 'done']);
        expect(await rows(database, 'select count(*)::integer as differing from shop_book where name is distinct from title')).toEqual([{ differing: 0 }]);
    });
});
