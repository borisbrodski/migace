import { describe, expect, test } from 'vitest';
import { runScript } from '@openbrod/migace-postgresql';
import type pg from 'pg';
import { scriptWith } from '../script/support.js';
import { useServer } from './support.js';

const { bookshop, connect, run, rows } = useServer();

const SNIPPET = { '20260302-0900-a': ['parts:', '  - first:', '      do: alter table customer add column seen_once integer', '  - second:', '      do: alter table customer add column seen_twice integer'] };
const columns = async (database: string) => (await rows(database, "select column_name from information_schema.columns where table_name = 'customer' and column_name like 'seen%' order by 1")).map(row => row.column_name);

// M7.22-AC-03, with two real sessions: what a pooler in transaction mode does to a run, done by the test.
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

        expect(failure).toBe('20260302-0900-a, part second: This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. '
            + 'What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.');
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
