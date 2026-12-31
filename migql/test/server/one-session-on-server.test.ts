import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { runScript } from '@openbrod/migace-postgresql';
import type pg from 'pg';
import { scriptWith } from '../script/support.js';
import { useServer } from './support.js';

const { bookshop, connect, run, rows } = useServer();

const SNIPPET = { '20260302-0900-a': ['parts:', '  - first:', '      do: alter table customer add column seen_once integer', '  - second:', '      do: alter table customer add column seen_twice integer'] };
const columns = async (database: string) => (await rows(database, "select column_name from information_schema.columns where table_name = 'customer' and column_name like 'seen%' order by 1")).map(row => row.column_name);

// M7.22-AC-03, with two real sessions: what a pooler in transaction mode does to a run, done by the test.
// M7.30-AC-01: such a run stays `running` in the ledger until its session ends, and the next run records it as `interrupted`.
describe('A run whose statements go to another session of the server from one part on', () => {
    test('ends before that part with a message in words; the session of the run keeps its lock until it ends, and the next run says that the run before ended without a word and goes on', async () => {
        const database = await bookshop();
        const script = await scriptWith(SNIPPET);
        const [own, other] = [await connect(database), await connect(database)];
        let session: pg.Client = own;

        const failure = await runScript(script, async (sql, onNotice) => {
            session.removeAllListeners('notice');
            session.on('notice', notice => onNotice(notice.message ?? ''));
            return (await session.query(sql)).rows as Array<Record<string, unknown>>;
        }, {
            parameters: { schema: 'public' },
            beforeStatement: async label => {
                if (label === '20260302-0900-a, part second') {
                    session = other;
                }
            },
        }).then(() => undefined, (error: Error) => error.message);

        // M7.32-AC-14: the statement says in which session the settings of the run are: the one that holds its lock.
        const [{ pid }] = (await own.query('select pg_backend_pid() as pid')).rows;
        expect(failure).toBe('20260302-0900-a, part second: This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. '
            + 'What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again. '
            + `The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number ${pid}, which holds the lock of the run. `
            + 'End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.');
        expect(await columns(database)).toEqual(['seen_once']);
        // The other session got the last statements of the script and has nothing of the run: no setting, no lock.
        expect((await other.query("select count(*)::integer as locks from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()")).rows).toEqual([{ locks: 0 }]);
        expect(await rows(database, 'select outcome from mig_run order by id')).toEqual([{ outcome: 'running' }]);

        // A pooler would keep the session of the run open. Here it ends, and the database takes its lock away.
        await own.end();
        const notices = await run(database, script);

        expect(notices.at(-1)).toBe('Done: 1 step ran.');
        expect(await columns(database)).toEqual(['seen_once', 'seen_twice']);
        expect(await rows(database, 'select outcome from mig_run order by id')).toEqual([{ outcome: 'interrupted' }, { outcome: 'done' }]);
        await other.end();
    }, 60_000);
});

// M7.22-AC-09: the check at the start of an application, and an instance that waits, stay as they are behind a pooler.
describe('The question with which a check asks whether a run is going on', () => {
    /** The statement as the Java check sends it for the schema public, read from its source. */
    const question = (() => {
        const source = fs.readFileSync(fileURLToPath(new URL('../../../clients/java/src/startCheck/java/org/openbrod/migace/MigAceCheck.java', import.meta.url)), 'utf8');
        const pieces = [...source.matchAll(/"((?:select case when pg_try_advisory_lock_shared| from \(select \(1296648001::bigint << 32\) \| s\.oid)[^"]*)"/g)].map(([, piece]) => piece);
        expect(pieces).toHaveLength(2);
        return `${pieces.join('')}'public') k`;
    })();
    const LOCK = "(1296648001::bigint << 32) | 'public'::regnamespace::oid::bigint";
    const held = async (session: pg.Client) => (await session.query("select count(*)::integer as locks from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()")).rows[0].locks;

    test('is one statement that does not wait and leaves nothing in its session, whether a run holds the lock or not: so any session that a pooler gives it will do', async () => {
        const database = await bookshop();
        const [run, check] = [await connect(database), await connect(database)];
        expect(question).not.toContain(';');

        // No run: the check gets the lock and gives it back in the same statement.
        expect((await check.query(question)).rows).toEqual([{ case: false }]);
        expect(await held(check)).toBe(0);

        // A run holds the lock: the check is told so at once, and holds nothing.
        await run.query(`select pg_advisory_lock(${LOCK})`);
        expect((await check.query(question)).rows).toEqual([{ case: true }]);
        expect(await held(check)).toBe(0);
        expect((await check.query("select count(*)::integer as waiting from pg_locks where locktype = 'advisory' and not granted")).rows).toEqual([{ waiting: 0 }]);

        // And the run is not touched by the question: its lock is still its own.
        expect(await held(run)).toBe(1);
        await Promise.all([run.end(), check.end()]);
    }, 60_000);
});
