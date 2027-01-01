import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { describe, expect, test } from 'vitest';
import { runScript } from '@openbrod/migace-postgresql';
import { compileProject } from '../../generators/postgresql/plan.js';
import { loadProject } from '../../src/project.js';
import { projectWith } from '../plan/project-folder.js';
import { emptyLedgerScript, scriptWith } from '../script/support.js';
import { writeReport } from './report-file.js';
import { executeOn, RUN_PARAMETERS, useServer } from './support.js';

const { connect, rows, run, server } = useServer();

const sleep = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

let count = 0;

/** A database with a ledger and a table of orders: touched counts how often the script changed a row. */
async function ordersDatabase(orders: number): Promise<string> {
    const name = `way_${++count}`;
    await server().createDatabase(name);
    const admin = await connect(name);
    await runScript(emptyLedgerScript(), executeOn(admin), { parameters: RUN_PARAMETERS });
    await admin.query(`delete from mig_run; delete from mig_log;
        create table orders (id bigint primary key, touched integer not null default 0, note text);
        insert into orders (id) select generate_series(1, ${orders})`);
    await admin.end();
    return name;
}

/** Ends when a session of the database waits for a lock. */
async function somebodyWaits(database: string): Promise<void> {
    const watcher: pg.Client = await connect(database);
    const waits = async () => (await watcher.query(`select count(*)::integer as sessions from pg_locks l join pg_stat_activity a on a.pid = l.pid
        where not l.granted and a.datname = current_database()`)).rows[0].sessions > 0;
    while (!await waits()) {
        await sleep(5);
    }
    await watcher.end();
}

const touch = () => scriptWith({
    '20260302-0900-a': ['parts:', '  - touch:', '      do: update orders set touched = touched + 1', '      batch: 10 by id'],
});

// M7.32-AC-06, M7.32-AC-07, M7.32-AC-09: the small scenario. The application changes row A and, some time later, row B
// in one transaction, while a portion has locked B and asks for A.
describe('A portion that is in the way of the application gives way', () => {
    test.each([300, 1500])('the application comes back after %i ms: it commits, and the run comes to its end', async later => {
        const database = await ordersDatabase(30);
        const application: pg.Client = await connect(database);
        await application.query("set application_name = 'bookshop'");
        // Row A is the last row of the first portion, row B its first: the portion locks B and then asks for A.
        await application.query("begin; update orders set note = 'A' where id = 10");
        const running = run(database, await touch()).then(notices => ({ notices, failure: undefined as unknown }), failure => ({ notices: [] as string[], failure }));
        await somebodyWaits(database);

        await sleep(later);
        const changed = await application.query("update orders set note = 'B' where id = 1").then(() => 'changed', (error: Error & { code?: string }) => `${error.code}: ${error.message}`);
        const committed = changed === 'changed' ? await application.query('commit').then(() => 'committed', (error: Error) => error.message) : 'not tried';
        const ended = await running;
        await application.end();

        expect({ changed, committed }).toEqual({ changed: 'changed', committed: 'committed' });
        expect(ended.failure).toBeUndefined();
        expect(ended.notices.at(-1)).toBe('Done: 1 step ran.');
        // A portion that gave way comes back smaller, half as large with each try down to one row, so that it meets the
        // application less; a portion that got through is followed by one twice as large, up to the size of the part.
        const sizes = ended.notices.filter(notice => notice.includes('portion')).map(notice => Number(/, (\d+) rows? so far$/.exec(notice)![1]));
        // The first portion that gets through is half as large or less: five rows, or fewer after more tries.
        expect([1, 2, 5]).toContain(sizes[0]);
        expect(sizes.at(-1)).toBe(30);
        expect(Math.max(...sizes.map((size, at) => size - (sizes[at - 1] ?? 0)))).toBe(10);
        expect(await rows(database, 'select touched, count(*)::integer as orders from orders group by touched')).toEqual([{ touched: 1, orders: 30 }]);
        expect(await rows(database, "select note from orders where id in (1, 10) order by id")).toEqual([{ note: 'B' }, { note: 'A' }]);
        // No try of the part is a failure, and the run is none.
        expect(await rows(database, "select count(*)::integer as failed from mig_part_run where state = 'failed'")).toEqual([{ failed: 0 }]);
        expect(await rows(database, 'select outcome from mig_run order by id desc limit 1')).toEqual([{ outcome: 'done' }]);
        // The pause after a portion that gave way is short: in a second and a half the smaller portion has usually got
        // through and the next one has met row A again. On Windows in the workflow that second try once came too late, so
        // one try is what is held; a longer wait makes the portions too small to grow back to the size of the part.
        const [{ tries }] = await rows(database, "select count(*)::integer as tries from mig_part_run where state = 'no lock'");
        expect(tries).toBeGreaterThanOrEqual(1);
    });
});

// M7.32-AC-07: a statement that is no portion holds its rows to its end. PostgreSQL can end it in a deadlock, and that is
// no failure of the part.
describe('A step that PostgreSQL ends in a deadlock', () => {
    test('is tried again like one that got no lock, and the part is never failed by it', async () => {
        const database = await ordersDatabase(30);
        const whole = await scriptWith({ '20260302-0900-a': ['parts:', '  - touch:', '      do: update orders set touched = touched + 1'] });
        const application: pg.Client = await connect(database);
        await application.query("begin; update orders set note = 'A' where id = 10");
        // A try that lasts longer than the second after which PostgreSQL looks for a deadlock: with the half second of a run that nobody sets, the try ends first, as one that got no lock.
        const running = run(database, whole, { lock_timeout: '5s', lock_pause: '100ms' }).then(notices => ({ notices, failure: undefined as unknown }), failure => ({ notices: [] as string[], failure }));
        await somebodyWaits(database);

        // The step waits for row A since a moment, so it is the one that looks for the deadlock first, and is ended.
        await sleep(300);
        await application.query("update orders set note = 'B' where id = 1");
        await application.query('commit');
        const ended = await running;
        await application.end();

        expect(ended.failure).toBeUndefined();
        expect(await rows(database, 'select touched, count(*)::integer as orders from orders group by touched')).toEqual([{ touched: 1, orders: 30 }]);
        expect(await rows(database, 'select state, error_code, error_message from mig_part_run order by id')).toEqual([
            { state: 'no lock', error_code: '40P01', error_message: expect.stringMatching(/^ended by PostgreSQL in a deadlock with another session, attempt 1 without a limit\. Locked by another session: /) },
            { state: 'done', error_code: null, error_message: null },
        ]);
        expect(await rows(database, 'select outcome from mig_run order by id desc limit 1')).toEqual([{ outcome: 'done' }]);
    });

    test('with a limit of tries the run ends as one that gave up at a lock', async () => {
        const database = await ordersDatabase(30);
        const whole = await scriptWith({ '20260302-0900-a': ['parts:', '  - touch:', '      do: update orders set touched = touched + 1'] });
        const application: pg.Client = await connect(database);
        await application.query("begin; update orders set note = 'A' where id = 10");
        const running = run(database, whole, { lock_timeout: '5s', lock_attempts: '1' }).then(() => undefined, (failure: Error) => failure);
        await somebodyWaits(database);

        await sleep(300);
        await application.query("update orders set note = 'B' where id = 1");
        await application.query('commit');
        const failure = await running;
        await application.end();

        expect(failure?.message).toContain('ended by PostgreSQL in a deadlock with another session in 1 try.');
        expect(await rows(database, 'select touched, count(*)::integer as orders from orders group by touched')).toEqual([{ touched: 0, orders: 30 }]);
        expect(await rows(database, 'select outcome from mig_run order by id desc limit 1')).toEqual([{ outcome: 'gave up at a lock' }]);
        expect(await rows(database, "select value from mig_meta where key = 'run'")).toEqual([{ value: expect.stringMatching(/^no lock: /) }]);
    });
});

/** The statements of the phase start of a rename in a rolling upgrade, as MIG-Ace generates them. */
async function renameAtStart(): Promise<string[]> {
    const project = await loadProject(projectWith({ '20260302-0900-rename': ['parts:', '  - rename:', '      column-rename: { table: orders, from: note, to: remark }',
        '      new-column:', '        - alter table orders add column remark text'] }));
    return (await compileProject(project, { ha: true })).plan.snippets[0].parts[0].steps.filter(step => step.phase !== 'finish').map(step => step.sql);
}

// M7.32-AC-06, M7.32-AC-09: the copy of a rename holds the rows of a portion as a portion of batch does.
describe('The copy of a rename that is in the way of the application gives way', () => {
    test.each([300, 1500])('the application comes back after %i ms: it commits, and the copy comes to its end', async later => {
        const database = await ordersDatabase(30);
        const steps = await renameAtStart();
        const copy = steps.findIndex(sql => sql.includes('commit;'));
        expect(copy).toBeGreaterThan(0);
        const migration: pg.Client = await connect(database);
        const notices: string[] = [];
        migration.on('notice', notice => notices.push(notice.message ?? ''));
        await migration.query("update orders set note = 'note ' || id");
        for (const sql of steps.slice(0, copy)) {
            await migration.query(sql);
        }
        const application: pg.Client = await connect(database);
        // Row A is the last row that the copy reaches, row B its first.
        await application.query('begin; update orders set touched = 1 where id = 30');
        const copying = migration.query(steps[copy]).then(() => 'copied', (error: Error & { code?: string }) => `${error.code}: ${error.message}`);
        await somebodyWaits(database);

        await sleep(later);
        const changed = await application.query('update orders set touched = 1 where id = 1').then(() => 'changed', (error: Error & { code?: string }) => `${error.code}: ${error.message}`);
        const committed = changed === 'changed' ? await application.query('commit').then(() => 'committed', (error: Error) => error.message) : 'not tried';
        const copied = await copying;
        await application.end();
        await migration.end();

        expect({ changed, committed, copied }).toEqual({ changed: 'changed', committed: 'committed', copied: 'copied' });
        expect(await rows(database, 'select count(*)::integer as copied from orders where remark = note')).toEqual([{ copied: 30 }]);
        // The copy says that it waits only when it has waited for a second.
        expect(notices.filter(notice => notice.includes('gives way'))).toHaveLength(later > 1000 ? 1 : 0);
    });

    test('with a limit of tries the copy ends as a statement that got no lock, which is no failure of a part', async () => {
        const database = await ordersDatabase(30);
        const steps = await renameAtStart();
        const copy = steps.findIndex(sql => sql.includes('commit;'));
        const migration: pg.Client = await connect(database);
        await migration.query("update orders set note = 'note ' || id");
        for (const sql of steps.slice(0, copy)) {
            await migration.query(sql);
        }
        await migration.query("set migace.lock_attempts = '3'; set migace.lock_pause = '100ms'");
        const application: pg.Client = await connect(database);
        await application.query("begin; update orders set note = 'held' where id = 30");

        const copied = await migration.query(steps[copy]).then(() => 'copied', (error: Error & { code?: string }) => `${error.code}: ${error.message}`);
        await application.query('rollback');
        await application.end();
        await migration.end();

        expect(copied).toBe('55P03: the copy of orders.note to remark got no lock of a row in 3 tries. Nothing is wrong with the database: start the same run again when the table is free.');
    });
});

interface Load {
    transactions: number;
    deadlocks: number;
    lockLimits: number;
    others: string[];
    /** How long the migration took, in seconds. */
    seconds: number;
    /** The longest transaction of the application, in milliseconds. */
    longest: number;
    /** Whether the migration came to its end while the application was still at work. */
    underLoad: boolean;
    failure?: string;
}

const REPORT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../build/under-load');
const SESSIONS = 8;
const LOAD_SECONDS = 30;

/**
 * The application under load: eight sessions that each change three rows in one transaction, in an order that is not
 * the order of the keys, with a millisecond between two statements, for thirty seconds. A session has rows of its own, so two sessions of the application never
 * wait for each other: whatever ends a transaction here is the migration, which starts after a third of the time.
 */
async function underLoad(database: string, rowsOfTable: number, migrate: () => Promise<unknown>): Promise<Load> {
    const load: Load = { transactions: 0, deadlocks: 0, lockLimits: 0, others: [], seconds: 0, longest: 0, underLoad: false };
    const end = Date.now() + LOAD_SECONDS * 1000;
    const session = async (number: number) => {
        const client: pg.Client = await connect(database);
        await client.query("set application_name = 'bookshop'");
        const own = Math.floor(rowsOfTable / SESSIONS);
        while (Date.now() < end) {
            const ids = new Set<number>();
            while (ids.size < 3) {
                ids.add(1 + number + SESSIONS * Math.floor(Math.random() * own));
            }
            const began = Date.now();
            try {
                await client.query('begin');
                for (const id of ids) {
                    await client.query('update orders set amount = amount + 1 where id = $1', [id]);
                    // An application does something between two statements, and holds its rows meanwhile.
                    await sleep(1);
                }
                await client.query('commit');
                load.transactions++;
                load.longest = Math.max(load.longest, Date.now() - began);
            } catch (error) {
                const { code, message } = error as Error & { code?: string };
                await client.query('rollback');
                if (code === '40P01') {
                    load.deadlocks++;
                } else if (code === '55P03') {
                    load.lockLimits++;
                } else {
                    load.others.push(`${code}: ${message}`);
                }
            }
        }
        await client.end();
    };
    const sessions = Array.from({ length: SESSIONS }, (_, number) => session(number));
    await sleep(LOAD_SECONDS * 1000 / 3);
    const started = Date.now();
    await migrate().catch((error: Error) => {
        load.failure = error.message;
    });
    load.seconds = Math.round((Date.now() - started) / 100) / 10;
    load.underLoad = Date.now() < end;
    await Promise.all(sessions);
    return load;
}

/** The numbers of a run under load go into the build folder, with the version of the server: the journal has a table of them. */
async function report(database: string, what: string, load: Load, more: Record<string, unknown>): Promise<void> {
    const [{ version }] = await rows(database, "select current_setting('server_version') as version");
    writeReport(REPORT, `${what}.json`, `${JSON.stringify({ server: version, ...load, ...more }, undefined, 4)}\n`);
}

// M7.32-AC-09: under load.
describe('Under the load of an application that changes several rows in one transaction', () => {
    const ROWS = 20_000;
    const table = async () => {
        const database = await ordersDatabase(ROWS);
        const admin = await connect(database);
        await admin.query("alter table orders add column amount integer not null default 0; update orders set note = 'note ' || id");
        await admin.query('vacuum analyze orders');
        await admin.end();
        return database;
    };

    test('a data part with batch comes to its end, and no transaction of the application ends with a deadlock or a lock limit', async () => {
        const database = await table();
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - touch:', '      do: update orders set touched = touched + 1', '      batch: 5000 by id'] });

        const load = await underLoad(database, ROWS, () => run(database, script));

        const [{ tries }] = await rows(database, "select count(*)::integer as tries from mig_part_run where state = 'no lock'");
        await report(database, 'batch', load, { gaveWay: tries });
        // A migration that ends only when the application rests has not come to its end under load.
        expect(load).toMatchObject({ deadlocks: 0, lockLimits: 0, others: [], underLoad: true });
        expect(load.failure).toBeUndefined();
        expect(load.transactions).toBeGreaterThan(SESSIONS * 10);
        expect(await rows(database, 'select touched, count(*)::integer as orders from orders group by touched')).toEqual([{ touched: 1, orders: ROWS }]);
        expect(await rows(database, "select count(*)::integer as failed from mig_part_run where state = 'failed'")).toEqual([{ failed: 0 }]);
    }, 120_000);

    test('the phase start of a rename comes to its end, and no transaction of the application ends with a deadlock or a lock limit', async () => {
        const database = await table();
        const steps = await renameAtStart();
        const migration: pg.Client = await connect(database);
        const notices: string[] = [];
        migration.on('notice', notice => notices.push(notice.message ?? ''));

        const load = await underLoad(database, ROWS, async () => {
            for (const sql of steps) {
                await migration.query(sql);
            }
        });
        await migration.end();

        await report(database, 'rename', load, { said: notices.filter(notice => notice.includes('gives way')).length });
        // A migration that ends only when the application rests has not come to its end under load.
        expect(load).toMatchObject({ deadlocks: 0, lockLimits: 0, others: [], underLoad: true });
        expect(load.failure).toBeUndefined();
        expect(load.transactions).toBeGreaterThan(SESSIONS * 10);
        expect(await rows(database, 'select count(*)::integer as copied from orders where remark is not distinct from note')).toEqual([{ copied: ROWS }]);
    }, 120_000);
});

