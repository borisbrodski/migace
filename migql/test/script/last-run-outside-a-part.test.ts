import { describe, expect, test } from 'vitest';
import { REFUSALS, runOn } from '@openbrod/migace-postgresql';
import { bookshopBaseline } from './proof-support.js';
import { scriptWith } from './support.js';

// M9.2-AC-02, after M7.32-AC-26: the one failure of a run outside a part was the stop for a part that could not be placed.
describe('A ledger with a part that the script does not know, where a part of the script has not run', () => {
    test('is no failure outside a part any more: the part of the script runs, and the state of the last run is done, also in a session in which no script ran before', async () => {
        // A database of its own: its session has never run a script, so no setting of a run exists in it yet.
        const database = await bookshopBaseline();
        const script = await scriptWith({ '20260302-0900-a': ['parts:', '  - r:', '      do: delete from book where id < 0'] });
        const uid = /migace_known\('([^']+)', '20260302-0900-a'/.exec(script)![1];
        await database.send("insert into mig_run (started_at, ended_at, outcome) values (now(), now(), 'done')");
        await database.send(`insert into mig_part_run (run_id, snippet_uid, snippet_name, part, step, steps, state, checksum, started_at, ended_at)
            select max(id), '${uid}', '20260302-0900-a', 'p', 1, 1, 'done', 'v1:0', now(), now() from mig_run`);

        const { failure, notices } = await runOn(database, script, 'public');

        expect(failure).toBeUndefined();
        expect(notices.slice(0, 2)).toEqual([
            '20260302-0900-a: the ledger has the part "p", which this script does not know. It was removed, or renamed without former-names.',
            '20260302-0900-a, part r: done',
        ]);
        expect(await database.query("select value from mig_meta where key = 'run'")).toEqual([{ value: 'done' }]);
    });

    test('every way in which a run ends without trying a part is a refusal, and this one is not among them', () => {
        expect(Object.keys(REFUSALS)).not.toContain('a part that cannot be placed');
    });
});
