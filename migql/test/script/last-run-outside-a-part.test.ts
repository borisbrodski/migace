import { describe, expect, test } from 'vitest';
import { runOn } from '@openbrod/migace-postgresql';
import { bookshopBaseline } from './proof-support.js';
import { scriptWith } from './support.js';

// M9.2-AC-02
describe('The state of the last run after a failure outside a part', () => {
    test('is failed, without a snippet and a part, also in a session in which no script ran before', async () => {
        // A database of its own: its session has never run a script, so no setting of a run exists in it yet.
        const database = await bookshopBaseline();
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - r:', '      do: delete from book where id < 0'] });
        const uid = /migace_known\('([^']+)', '20260302-0900-a'/.exec(script)![1];
        // The ledger has a part that the script does not know, and a part of the script did not run: the run stops before any part.
        await database.send("insert into mig_run (started_at, ended_at, outcome) values (now(), now(), 'done')");
        await database.send(`insert into mig_part_run (run_id, snippet_uid, snippet_name, part, step, steps, state, checksum, started_at, ended_at)
            select max(id), '${uid}', '20260302-0900-a', 'p', 1, 1, 'done', 'v1:0', now(), now() from mig_run`);

        const { failure } = await runOn(database, script, 'public');

        expect(failure?.message).toContain('the ledger has the part "p", which this script does not know');
        expect(await database.query("select value from mig_meta where key = 'run'")).toEqual([{ value: 'failed' }]);
    });
});
