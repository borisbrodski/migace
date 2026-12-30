import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { fingerprintOf, runScript } from '@openbrod/migace-postgresql';
import { scriptWith } from '../script/support.js';
import { hasJdk, programArguments } from './java-program.js';
import { useServer } from './support.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';
import { happensWithin, holdsTheLimit } from '../../../tools/testing/time.js';

const { bookshop, connect, run, rows, server } = useServer();

const folders: string[] = [];
afterAll(() => folders.forEach(folder => fs.rmSync(folder, { recursive: true, force: true })));

const sleep = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

/** A script in a folder of its own, with its fingerprint file next to it, as a build writes them. */
function written(script: string): string {
    const folder = temporaryFolder('migace-waiting-');
    folders.push(folder);
    fs.writeFileSync(path.join(folder, 'migration-script-pg.sql'), script);
    fs.writeFileSync(path.join(folder, 'migration-script-pg.json'),
        `${JSON.stringify({ fingerprint: fingerprintOf(script), script: 'migration-script-pg.sql', 'ledger-prefix': 'mig_', format: 3 }, undefined, 2)}\n`);
    return path.join(folder, 'migration-script-pg.sql');
}

interface Instance {
    /** Ends with the exit code of the program. */
    ended: Promise<number>;
    /** What the program printed, each line with the time at which it arrived. */
    lines: Array<{ at: number, text: string }>;
    errors: () => string;
}

/** The runner as a program, as an instance of an application that migrates at its start: it reports each line when it comes. */
function instance(database: string, ...options: string[]): Instance {
    const child = spawn('java', programArguments(server().connection(database), database, options));
    const lines: Instance['lines'] = [];
    let errors = '';
    let rest = '';
    child.stdout.on('data', (data: Buffer) => {
        const parts = (rest + data.toString('utf8')).split(/\r?\n/);
        rest = parts.pop() ?? '';
        parts.forEach(text => lines.push({ at: performance.now(), text }));
    });
    child.stderr.on('data', (data: Buffer) => { errors += data.toString('utf8'); });
    return { ended: new Promise(resolve => child.on('close', code => resolve(code ?? 1))), lines, errors: () => errors.trim() };
}

/** A script whose one part takes the given seconds, after a part that creates a table. */
const slow = (seconds: number, more: string[] = []) => scriptWith({
    '20260302-0900-a': ['parts:', '  - long:', '      native:', `        postgresql: select pg_sleep(${seconds})`, ...more],
});

/** Waits until a session of the database runs the long part. */
async function untilThePartRuns(database: string): Promise<number> {
    const watcher = await connect(database);
    try {
        for (let tries = 0; tries < 600; tries++) {
            // The statement of a step begins with this call; a question that only names it does not.
            const found = (await watcher.query("select pid from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and query like 'select pg\\_temp.migace\\_step(%' and state = 'active'")).rows;
            if (found.length > 0) {
                return found[0].pid as number;
            }
            await sleep(50);
        }
        throw new Error('The run did not reach its long part within thirty seconds.');
    } finally {
        await watcher.end();
    }
}

// M7.19-AC-01. On 24 December two applications that migrated at their start at the same time failed now and then: the
// run of the second, which had nothing to do, marked the database as running for a moment, and the check of the first
// met that mark. A run with nothing to do marks nothing now, so no waiting has to cover it.
describe('Two runs at the same time on a database that is up to date', () => {
    // A round takes a quarter of a second, because the second run asks for the lock again after a pause. A thousand rounds
    // passed on 27 December 2026, with MIGACE_ROUNDS=1000; every run of the server stage plays a hundred.
    const ROUNDS = Number(process.env.MIGACE_ROUNDS ?? 100);

    test(`never mark it as running: ${ROUNDS} times in a row, a reader of the meta table sees done at every moment`, async () => {
        const database = await bookshop();
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - column:', '      do: alter table customer add column seen_once integer'] });
        await run(database, script);
        const reader = await connect(database);
        const seen = new Set<string>();
        let reading = true;
        const read = (async () => {
            while (reading) {
                seen.add((await reader.query("select value from mig_meta where key = 'run'")).rows[0].value as string);
            }
        })();

        for (let round = 0; round < ROUNDS; round++) {
            const [first, second] = await Promise.all([run(database, script), run(database, script)]);
            expect(first.at(-1), `round ${round}`).toBe('Nothing to do.');
            expect(second.at(-1), `round ${round}`).toBe('Nothing to do.');
        }
        reading = false;
        await read;
        await reader.end();

        expect([...seen]).toEqual(['done']);
        expect(await rows(database, "select outcome, count(*)::integer as runs from mig_run group by outcome order by outcome")).toEqual([{ outcome: 'done', runs: 1 }, { outcome: 'nothing to do', runs: 2 * ROUNDS }]);
    }, 900_000);
});

// M7.22-AC-05, M7.22-AC-02
describe('A run that waits for the lock of a run which a session holds and does nothing with', () => {
    const LOCK = "(1296648001::bigint << 32) | 'public'::regnamespace::oid::bigint";

    test('says in every time of lock_report how long it has waited and how long that session has been idle, and goes on when the lock is free', async () => {
        const database = await bookshop();
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - column:', '      do: alter table customer add column seen_once integer'] });
        const holder = await connect(database);
        await holder.query(`select pg_advisory_lock(${LOCK})`);
        const [{ pid }] = (await holder.query('select pg_backend_pid() as pid')).rows;
        const notices: string[] = [];

        const waiting = run(database, script, { lock_report: '1s' }, notices);
        while (notices.filter(notice => notice.startsWith('Still waiting')).length < 2) {
            await sleep(100);
        }
        await holder.query(`select pg_advisory_unlock(${LOCK})`);
        await waiting;

        const said = notices.filter(notice => notice.startsWith('Still waiting'));
        expect(said[0]).toMatch(new RegExp(`^Still waiting for the end of another run of the migration script in the schema public, for [12] seconds?\\. `
            + `The session that holds the lock \\(process ${pid}\\) has been idle for [12] seconds?\\.$`));
        expect(notices.at(-1)).toBe('Done: 1 step ran.');
        await holder.end();
    }, 60_000);

    test('in that very session, a run does not take the lock a second time: it ends and says that the session is shared', async () => {
        const database = await bookshop();
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - column:', '      do: alter table customer add column seen_once integer'] });
        const shared = await connect(database);
        await shared.query(`select pg_advisory_lock(${LOCK})`);

        await expect(runScript(script, async (sql, onNotice) => {
            shared.removeAllListeners('notice');
            shared.on('notice', notice => onNotice(notice.message ?? ''));
            return (await shared.query(sql)).rows as Array<Record<string, unknown>>;
        }, { parameters: { schema: 'public' } })).rejects.toThrow('Another run of a migration script works in this same session of the database');

        // The lock is still with the one that took it, and nothing was changed.
        expect((await shared.query(`select count(*)::integer as locks from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()`)).rows).toEqual([{ locks: 1 }]);
        expect(await rows(database, "select count(*)::integer as columns from information_schema.columns where table_name = 'customer' and column_name = 'seen_once'")).toEqual([{ columns: 0 }]);
        await shared.end();
    }, 60_000);
});

describe.skipIf(!hasJdk)('An instance that meets a run of another instance', () => {
    // M7.19-AC-04
    test('waits by the lock of the run and goes on within a quarter of a second after the run has ended; with a limit it fails at the limit and says what to do', async () => {
        const database = await bookshop();
        const script = await slow(10);
        const file = written(script);

        const running = run(database, script);
        await untilThePartRuns(database);
        const patient = instance(database, file);
        const hasty = instance(database, '--wait-for-run', '2', file);
        const began = performance.now();

        // The instance with a limit gives up after its two seconds, while the run still goes on.
        expect(await hasty.ended).toBe(1);
        const gaveUpAfter = performance.now() - began;
        expect(hasty.errors()).toBe('A run of the migration script on the schema "public" has not ended after 2 seconds of waiting: 20260302-0900-a, part long. '
            + 'Start the application again when the migration has finished.');
        expect(hasty.lines.map(line => line.text)).toEqual(['Waiting for the end of a run of the migration script on the schema "public": 20260302-0900-a, part long.']);
        expect(gaveUpAfter).toBeGreaterThan(1900);
        // The start of the Java program is in this time too.
        happensWithin('the instance gives up after its limit of two seconds', gaveUpAfter, 6000);

        await running;
        const ended = performance.now();
        expect(await patient.ended, patient.errors()).toBe(0);

        expect(patient.lines[0].text).toBe('Waiting for the end of a run of the migration script on the schema "public": 20260302-0900-a, part long.');
        // What the instance prints next, it prints when the lock is free and it has asked the database: the run has brought it up to date.
        const next = patient.lines[1];
        expect(next.text).toMatch(/^The database is up to date: s1:[0-9a-f]{64}\.$/);
        // M7.24-AC-18: "by the lock, and not by the next look at the clock a minute later". The quarter of a second is the
        // limit for a computer of a developer; on a computer of the workflow the ceiling is two seconds.
        holdsTheLimit('the instance goes on after the run has ended', next.at - ended, 250, { factor: 8 });
        expect(await rows(database, 'select outcome from mig_run order by id')).toEqual([{ outcome: 'done' }]);
    });

    // M7.19-AC-02: a waiting instance holds no transaction open, so it does not hold up an index that is built without blocking writes.
    test('three instances that wait do not hold up a run that builds an index concurrently', async () => {
        const database = await bookshop();
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - long:', '      native:', '        postgresql: select pg_sleep(3)',
            '  - index:', '      do: create index concurrently ix_customer_waiting on customer (name)'] });
        const file = written(script);

        const began = performance.now();
        const running = run(database, script);
        await untilThePartRuns(database);
        const waiting = [instance(database, file), instance(database, file), instance(database, file)];

        const notices = await running;
        const took = performance.now() - began;

        expect(notices.slice(-2)).toEqual(['20260302-0900-a, part index: done', 'Done: 2 steps ran.']);
        // Three seconds of the long part, and the index of a small table: a run that waited for the waiting instances would not end.
        happensWithin('the run ends though instances wait for it', took, 15_000);
        for (const each of waiting) {
            expect(await each.ended, each.errors()).toBe(0);
            expect(each.lines[0].text).toMatch(/^Waiting for the end of a run of the migration script on the schema "public"/);
        }
        expect(await rows(database, "select indisvalid from pg_index where indexrelid = 'ix_customer_waiting'::regclass")).toEqual([{ indisvalid: true }]);
    });
});

// M7.19-AC-06, M7.19-AC-07
describe.skipIf(!hasJdk)('A run that dies', () => {
    const DIED = 'The run before this one ended without a word: its session was lost, its process was stopped, or it failed where it could record nothing. This run goes on where it stopped.';

    type How = 'the process is killed' | 'the server ends the session';

    /** A run of the script as a program of its own. `reached` ends when its long part runs; `die` ends the run there, in the given way. */
    function runThatDies(database: string, file: string): { reached: Promise<number>, die: (how: How) => Promise<void> } {
        const child = spawn('java', programArguments(server().connection(database), database, [file]));
        const gone = new Promise<void>(resolve => child.on('close', () => resolve()));
        const reached = untilThePartRuns(database);
        return {
            reached,
            die: async how => {
                const backend = await reached;
                if (how === 'the process is killed') {
                    // The signal that cannot be caught: the program says nothing and cleans nothing up.
                    child.kill('SIGKILL');
                } else {
                    const killer = await connect(database);
                    await killer.query('select pg_terminate_backend($1)', [backend]);
                    await killer.end();
                }
                await gone;
            },
        };
    }

    test.each(['the process is killed', 'the server ends the session'] as const)(
        'when %s in the middle of a part, an instance that waited goes on within a second and reports the run that died', async how => {
            const database = await bookshop();
            const file = written(await slow(20, ['  - after:', '      do: alter table customer add column seen_after integer']));
            // The script of the instances has a short part where the first one has its long one: the name of the part is the same, so it goes on there.
            const quick = written(await slow(0, ['  - after:', '      do: alter table customer add column seen_after integer']));

            const first = runThatDies(database, file);
            await first.reached;
            const waiting = instance(database, quick);
            // Long enough for the instance to connect and to find the lock held.
            await sleep(2500);
            await first.die(how);
            const died = performance.now();

            expect(await waiting.ended, waiting.errors()).toBe(0);
            const texts = waiting.lines.map(line => line.text);
            expect(texts[0]).toMatch(/^Waiting for the end of a run of the migration script on the schema "public"/);
            const went = waiting.lines.find(line => line.text === DIED);
            expect(went, texts.join('\n')).toBeDefined();
            // PostgreSQL takes the lock away when the session of the run ends, however it ends. A process that is killed says
            // nothing: the server looks at its client once a second, because the script asked it to, and ends the session then.
            // A server on Windows cannot look, and ends the session when the statement of the part has ended.
            happensWithin('the instance goes on after the session of the run is gone', went!.at - died, how === 'the server ends the session' ? 1000 : process.platform === 'win32' ? 25_000 : 2500);
            expect(texts.slice(-2)).toEqual(['20260302-0900-a, part after: done', expect.stringMatching(/^Done: \d steps? ran\.$/)]);

            expect((await rows(database, 'select outcome from mig_run order by id')).map(row => row.outcome)).toEqual(['interrupted', 'done']);
        });

    test('a check on a database whose run died, with nobody else there, reports that run and does not wait for it', async () => {
        const database = await bookshop();
        const file = written(await slow(20));
        await runThatDies(database, file).die('the server ends the session');

        const began = performance.now();
        const check = instance(database, '--check', '--wait-for-run', '60', file);

        expect(await check.ended).toBe(1);
        expect(check.errors()).toBe('The last run of the migration script on the schema "public" ended without a word: 20260302-0900-a, part long. '
            + 'Its session was lost, or its process was stopped. Nothing is wrong with what it left: run the migration script of this build, and it goes on there.');
        happensWithin('the check sees that the run has ended, long before its limit of a minute', performance.now() - began, 10_000);
        expect(await rows(database, "select value from mig_meta where key = 'run'")).toEqual([{ value: 'running: 20260302-0900-a, part long' }]);
    });
});
