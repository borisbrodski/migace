import type pg from 'pg';
import { describe, expect, test } from 'vitest';
import { fingerprintOf, runScript } from '@openbrod/migace-postgresql';
import { scriptWith } from '../script/support.js';
import { executeOn, useServer } from './support.js';

const { bookshop, connect } = useServer();

const SNIPPET = { '20260302-0900-a': ['parts:', '  - first:', '      do: alter table customer add column seen_once integer', '  - second:', '      do: alter table customer add column seen_twice integer'] };

/** The settings of a session that a run changes for itself and that would harm another client of the session. */
const SETTINGS = ['default_transaction_read_only', 'search_path', 'lock_timeout', 'statement_timeout', 'standard_conforming_strings', 'client_connection_check_interval'];
const settingsOf = async (session: pg.Client) => (await session.query(`select name, setting from pg_settings where name = any($1) order by name`, [SETTINGS])).rows
    .map(row => `${String(row.name)}=${String(row.setting)}`).join(' ');
const pidOf = async (session: pg.Client) => Number((await session.query('select pg_backend_pid() as pid')).rows[0].pid);
const rowsOf = async (session: pg.Client, sql: string) => (await session.query(sql)).rows as Array<Record<string, unknown>>;

/** The same numbers every time, so that a failure can be played again. */
function numbers(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state * 1103515245 + 12345) % 2147483648;
        return state / 2147483648;
    };
}

interface Played {
    failure?: string;
    /** Everything that the run said: its notices and its error. */
    said: string;
    /** The sessions of the pool whose settings are not what they were, by their process number. */
    changed: number[];
    /** The sessions that still hold a lock of a run. */
    locked: number[];
}

/**
 * Sends a script as a pooler in transaction mode would. Such a pooler gives a statement the session of the server that
 * it used last, and another one when that session is busy with another client: so the statements of a run stay in one
 * session for a while and then stray. Here chance says when: one statement of four goes to another session of the pool.
 * `sendsFinally` is whether the statements behind an error are sent, as a runner does and psql does not.
 */
async function throughAPool(pool: pg.Client[], script: string, parameters: Record<string, string>, pick: () => number, sendsFinally: boolean): Promise<Played> {
    const before = await Promise.all(pool.map(settingsOf));
    let failed = false;
    const notices: string[] = [];
    let at = Math.floor(pick() * pool.length);
    const failure = await runScript(script, async (sql, onNotice) => {
        if (failed && !sendsFinally) {
            return [];
        }
        if (pick() < 0.25) {
            at = Math.floor(pick() * pool.length);
        }
        const session = pool[at];
        session.removeAllListeners('notice');
        session.on('notice', notice => onNotice(notice.message ?? ''));
        try {
            return (await session.query(sql)).rows as Array<Record<string, unknown>>;
        } catch (error) {
            failed = true;
            throw error;
        }
    }, { parameters, onNotice: notice => notices.push(notice) }).then(() => undefined, (error: Error) => error.message);
    const after = await Promise.all(pool.map(settingsOf));
    const pids = await Promise.all(pool.map(pidOf));
    const locks = (await pool[0].query("select pid from pg_locks where locktype = 'advisory' and classid = 1296648001")).rows.map(row => Number(row.pid));
    const differs = after.map((each, index) => (each === before[index] ? '' : `${pids[index]}: ${before[index]} -> ${each}`)).filter(each => each !== '').join(' | ');
    return { failure, said: [...notices, failure ?? '', differs === '' ? '' : `(the test: ${differs})`].join('\n'), changed: pids.filter((_, at) => after[at] !== before[at]), locked: pids.filter(pid => locks.includes(pid)) };
}

/** A pool of five sessions of one user, as a pooler holds them, each as the server gives it. */
async function poolOf(database: string): Promise<pg.Client[]> {
    return Promise.all(Array.from({ length: 5 }, () => connect(database)));
}

/** Ends the sessions of a pool and gives new ones: sessions in which no run has begun before. */
async function renewed(pool: pg.Client[], database: string): Promise<pg.Client[]> {
    await Promise.all(pool.map(session => session.end()));
    return poolOf(database);
}

/** Ends the sessions that a run left with a lock, as the message of the run tells an administrator to do, and gives new ones in their place. */
async function withoutTheLocked(pool: pg.Client[], played: Played, database: string): Promise<pg.Client[]> {
    const pids = await Promise.all(pool.map(pidOf));
    return Promise.all(pool.map(async (session, at) => {
        if (!played.locked.includes(pids[at])) {
            return session;
        }
        await session.end();
        return connect(database);
    }));
}

// M7.32-AC-13, M7.32-AC-14
describe('A script whose statements a pooler spreads over its sessions', () => {
    test.each([
        ['a dry run', { dry_run: 'yes' }, 20261231],
        ['a run', {}, 5],
    ])('%s, forty times: a setting reaches the session of the run alone, and where it stays there the last word of the run names that session', async (_, more, seed) => {
        const database = await bookshop();
        const script = await scriptWith(SNIPPET);
        let pool = await poolOf(database);
        const pick = numbers(seed);
        let stayed = 0;

        for (let round = 0; round < 40; round++) {
            const played = await throughAPool(pool, script, { schema: 'public', ...more }, pick, true);

            // At most one session has anything of the run, and it is one that holds the lock of the run: every other session of the server can find it.
            expect(played.changed.length, `round ${round}: ${played.failure}`).toBeLessThanOrEqual(1);
            expect(played.locked, `round ${round}: ${played.failure}`).toEqual(expect.arrayContaining(played.changed));
            for (const pid of played.changed) {
                stayed++;
                // The run did not end well, and it said where its settings are: as its error, or behind another error as a line of its own.
                expect(played.failure, `round ${round}`).toBeDefined();
                expect(played.said, `round ${round}`).toContain(`The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number ${pid}, which holds the lock of the run.`);
                expect(played.said, `round ${round}`).toContain('End that session (select pg_terminate_backend(<number>))');
            }
            // A pool of sessions in which no run began: a statement that finds no note of a run in its session knows that it strayed.
            pool = await renewed(pool, database);
        }
        // The case that the test is about happened: with five sessions the last statements seldom find the first one.
        expect(stayed).toBeGreaterThan(0);
        await Promise.all(pool.map(session => session.end()));
    }, 120_000);

    test('sent as psql sends it, which stops at the first error: a setting is only in a session that holds the lock of the run', async () => {
        const database = await bookshop();
        const script = await scriptWith(SNIPPET);
        let pool = await poolOf(database);
        const pick = numbers(7);

        for (let round = 0; round < 40; round++) {
            const played = await throughAPool(pool, script, { schema: 'public', ...(round % 2 === 0 ? { dry_run: 'yes' } : {}) }, pick, false);

            expect(played.failure, `round ${round}`).toBeDefined();
            expect(played.changed.length, `round ${round}: ${played.failure}`).toBeLessThanOrEqual(1);
            expect(played.locked, `round ${round}: ${played.failure}`).toEqual(expect.arrayContaining(played.changed));
            // The pool lives on, as that of a pooler does, with the notes that the runs before left in its sessions.
            pool = await withoutTheLocked(pool, played, database);
        }
        await Promise.all(pool.map(session => session.end()));
    }, 120_000);

    test('on a connection of its own a run and a dry run leave the session as it was, as before', async () => {
        const database = await bookshop();
        const script = await scriptWith(SNIPPET);
        const pool = [await connect(database)];

        const dry = await throughAPool(pool, script, { schema: 'public', dry_run: 'yes' }, () => 0, true);
        const run = await throughAPool(pool, script, { schema: 'public' }, () => 0, true);

        expect(dry).toMatchObject({ failure: undefined, changed: [], locked: [] });
        expect(run).toMatchObject({ failure: undefined, changed: [], locked: [] });
        await pool[0].end();
    });
});

/** The first of the last statements of a script, by words that only it has. */
const LAST_STATEMENTS = 'The last statements of this run reached another session';

/**
 * Sends a script through two sessions: everything to the first, and to the second what `strays` says, by the text of
 * the statement and by whether the last statements of the script have begun.
 */
async function withOneThatStrays(home: pg.Client, other: pg.Client, script: string, parameters: Record<string, string>, strays: (sql: string, last: boolean) => boolean): Promise<Played & { code?: string }> {
    const pool = [home, other];
    const before = await Promise.all(pool.map(settingsOf));
    const notices: string[] = [];
    let last = false;
    const failed = await runScript(script, async (sql, onNotice) => {
        last ||= sql.includes(LAST_STATEMENTS);
        const session = strays(sql, last) ? other : home;
        session.removeAllListeners('notice');
        session.on('notice', notice => onNotice(notice.message ?? ''));
        return (await session.query(sql)).rows as Array<Record<string, unknown>>;
    }, { parameters, onNotice: notice => notices.push(notice) }).then(() => undefined, (error: Error & { code?: string }) => error);
    const after = await Promise.all(pool.map(settingsOf));
    const pids = await Promise.all(pool.map(pidOf));
    const locks = (await home.query("select pid from pg_locks where locktype = 'advisory' and classid = 1296648001")).rows.map(row => Number(row.pid));
    return { failure: failed?.message, code: failed?.code, said: [...notices, failed?.message ?? ''].join('\n'), changed: pids.filter((_, at) => after[at] !== before[at]), locked: pids.filter(pid => locks.includes(pid)) };
}

// M7.32-AC-13, M7.32-AC-14: one statement in another session, chosen and not left to chance.
describe('One statement of a script in another session than the others', () => {
    /** Two sessions that read a backslash in a text the old way, so that every setting of a run differs from what they have. */
    async function two(database: string): Promise<[pg.Client, pg.Client]> {
        const sessions: [pg.Client, pg.Client] = [await connect(database), await connect(database)];
        for (const session of sessions) {
            await session.query('set standard_conforming_strings = off');
        }
        return sessions;
    }

    test.each([
        ['the reading of texts', "set_config('standard_conforming_strings', 'on', false) where", {}],
        ['the look at the client', "set_config('client_connection_check_interval', '1s', false)", {}],
        ['the search path', "select set_config('search_path', (select string_agg(", {}],
        ['the limits', "select set_config('lock_timeout', lock_limit, false)", {}],
        ['the read-only session of a dry run', "set_config('default_transaction_read_only', 'on', false)", { dry_run: 'yes' }],
    ])('the statement that sets %s sets nothing in a session that is not the one of the run', async (_, text, more) => {
        const database = await bookshop();
        const script = await scriptWith(SNIPPET);
        expect(script.split(text)).toHaveLength(2);
        const [home, other] = await two(database);
        const otherPid = await pidOf(other);

        const played = await withOneThatStrays(home, other, script, { schema: 'public', ...more }, sql => sql.includes(text));

        expect(played.changed).not.toContain(otherPid);
        await home.end();
        await other.end();
    });

    test('the statement that takes the lock takes none in a session that is not the one of the run, and ends the run there', async () => {
        const database = await bookshop();
        const [home, other] = await two(database);

        const played = await withOneThatStrays(home, other, await scriptWith(SNIPPET), { schema: 'public' }, (sql, last) => !last && sql.includes('pg_try_advisory_lock('));

        expect(played.failure).toContain('This statement reached another session of the database than the statements before it');
        expect(played).toMatchObject({ changed: [], locked: [] });
        expect(await rowsOf(home, "select count(*)::integer as columns from information_schema.columns where table_name = 'customer' and column_name like 'seen%'")).toEqual([{ columns: 0 }]);
        await home.end();
        await other.end();
    });

    test('the last statements in another session: the run ends with the error MA007, though everything before went well, and names the session of the run and no session that is at work', async () => {
        const database = await bookshop();
        const [home, other] = await two(database);
        const homePid = await pidOf(home);
        // A third session holds the lock of a run in another schema and is at work: a migration that is going on.
        const atWork: pg.Client = await connect(database);
        await atWork.query('select pg_advisory_lock((1296648001::bigint << 32) | 1)');
        const atWorkPid = await pidOf(atWork);
        const working = atWork.query('select pg_sleep(3)');

        const played = await withOneThatStrays(home, other, await scriptWith(SNIPPET), { schema: 'public' }, (_, last) => last);
        await working;

        expect(played.code).toBe('MA007');
        expect(played.failure).toBe('The last statements of this run reached another session of the database than the one in which it began: a pooler stands between this run and the server. '
            + `The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number ${homePid}, which holds the lock of the run. `
            + 'End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.');
        expect(played.said).not.toContain(String(atWorkPid));
        // The run itself did its work: both parts ran.
        expect(await rowsOf(other, "select count(*)::integer as columns from information_schema.columns where table_name = 'customer' and column_name like 'seen%'")).toEqual([{ columns: 2 }]);
        expect(played.changed).toEqual([homePid]);
        await Promise.all([home, other, atWork].map(session => session.end()));
    });
});

// Found by the tester on 2 January 2027: a runner that finds its database up to date sends only the last statements of the
// script. They took the run of another schema in the same database, which does nothing between two of its statements, for a
// session in which the settings of this run had stayed, and told the host to end it.
describe('A database that is up to date, while another schema of it is upgraded', () => {
    test('ends well and says that it is up to date: the lock of the run of another schema is none of its own', async () => {
        const database = await bookshop();
        const script = await scriptWith(SNIPPET);
        const fingerprintFile = { text: JSON.stringify({ fingerprint: fingerprintOf(script), script: 'migration-script-pg.sql', 'ledger-prefix': 'mig_', format: 3 }), script: 'migration-script-pg.sql' };
        const mine = await connect(database);
        await runScript(script, executeOn(mine), { parameters: { schema: 'public' } });
        // The run of another tenant: it holds the lock of its schema and is between two of its statements.
        const tenant = await connect(database);
        await tenant.query("create schema tenant_b; select pg_advisory_lock((1296648001::bigint << 32) | 'tenant_b'::regnamespace::oid::bigint)");
        const said: string[] = [];

        await runScript(script, executeOn(mine), { parameters: { schema: 'public' }, fingerprintFile, onNotice: notice => said.push(notice) });

        expect(said.filter(line => /up to date|another session/.test(line))).toEqual([`The database is up to date: ${fingerprintOf(script)}.`]);
        expect((await tenant.query("select count(*)::integer as locks from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()")).rows).toEqual([{ locks: 1 }]);
        await Promise.all([mine, tenant].map(session => session.end()));
    });

    // The workflow found it on 2 January 2027, in the rolling upgrade of the sample: three runners ask for the phase start at once,
    // the second finds the phase done and sends the last statements alone, while the third holds the lock of the same schema
    // and is between two of its statements. Nothing began in the session of the second, so it has nothing to give back.
    test('ends well beside another run of the same schema too: a session in which no statement of the script ran has nothing to give back', async () => {
        const database = await bookshop();
        const script = await scriptWith(SNIPPET);
        const fingerprintFile = { text: JSON.stringify({ fingerprint: fingerprintOf(script), script: 'migration-script-pg.sql', 'ledger-prefix': 'mig_', format: 3 }), script: 'migration-script-pg.sql' };
        const mine = await connect(database);
        await runScript(script, executeOn(mine), { parameters: { schema: 'public' } });
        const other = await connect(database);
        await other.query("select pg_advisory_lock((1296648001::bigint << 32) | 'public'::regnamespace::oid::bigint)");
        const said: string[] = [];

        await runScript(script, executeOn(mine), { parameters: { schema: 'public' }, fingerprintFile, onNotice: notice => said.push(notice) });

        expect(said.filter(line => /up to date|another session/.test(line))).toEqual([`The database is up to date: ${fingerprintOf(script)}.`]);
        expect((await mine.query("select coalesce(current_setting('migace.schema', true), '') as schema")).rows).toEqual([{ schema: '' }]);
        await Promise.all([mine, other].map(session => session.end()));
    });
});
