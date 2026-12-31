import { describe, expect, test } from 'vitest';
import { emptyLedgerScript, scriptWith } from '../script/support.js';
import { useServer } from './support.js';

const { connect, run, rows, server } = useServer();
let databases = 0;

const TITLE = ['  - title:', '      do: alter table shop_book add column subtitle text'];
const UNKNOWN = '20260302-0900-a: the ledger has the part "sub-title", which this script does not know. It was removed, or renamed without former-names.';

/** A database on which the snippet is half done: its first part ran under the name that it had then, and its second part was not there yet. */
async function halfDone(): Promise<string> {
    const database = `renamed_part_${++databases}`;
    await server().createDatabase(database);
    await run(database, emptyLedgerScript());
    const client = await connect(database);
    await client.query('create table shop_book (id bigint primary key, title text not null)');
    await client.end();
    await run(database, await scriptWith({ '20260302-0900-a': ['parts:', '  - sub-title:', TITLE[1]] }));
    return database;
}
const tries = (database: string) => rows(database, 'select part, state from mig_part_run order by id');

// M7.32-AC-26, the answer to question 178: a part is found in the ledger by its name or by one of its former names.
describe('A part that got another name, in a snippet that is half done', () => {
    const NOTE = ['  - note:', '      do: alter table shop_book add column note text'];

    test('with former-names it is the part that ran: it does not run again, and the part behind it runs', async () => {
        const database = await halfDone();

        const said = await run(database, await scriptWith({ '20260302-0900-a': ['parts:', TITLE[0], '      former-names: sub-title', TITLE[1], ...NOTE] }));

        expect(said).toEqual(['20260302-0900-a, part title: already done', '20260302-0900-a, part note: done', 'Done: 1 step ran.']);
        expect(await tries(database)).toEqual([{ part: 'sub-title', state: 'done' }, { part: 'note', state: 'done' }]);
        expect(await rows(database, "select value from mig_meta where key = 'run'")).toEqual([{ value: 'done' }]);
    });

    test('without, it is a new part and runs: here its statement finds the column there and fails as a part, not as a stop before the snippet', async () => {
        const database = await halfDone();
        const notices: string[] = [];

        const failed = await run(database, await scriptWith({ '20260302-0900-a': ['parts:', ...TITLE, ...NOTE] }), {}, notices).then(() => 'no failure', error => (error as Error).message);

        expect(notices[0]).toBe(UNKNOWN);
        expect(failed).toMatch(/^20260302-0900-a, part title: column "subtitle" of relation "shop_book" already exists/);
        expect(await tries(database)).toEqual([{ part: 'sub-title', state: 'done' }, { part: 'title', state: 'failed' }]);
    });

    test('without, and with a statement that can run again, the run names the part of before in one line and goes to its end', async () => {
        const database = await halfDone();
        const again = ['  - title:', '      do: update shop_book set title = trim(title)'];

        const said = await run(database, await scriptWith({ '20260302-0900-a': ['parts:', ...again, ...NOTE] }));

        expect(said).toEqual([UNKNOWN, '20260302-0900-a, part title: done', '20260302-0900-a, part note: done', 'Done: 2 steps ran.']);
        // The next run names it again, and has nothing to do.
        expect(await run(database, await scriptWith({ '20260302-0900-a': ['parts:', ...again, ...NOTE] }))).toEqual([
            UNKNOWN, '20260302-0900-a, part title: already done', '20260302-0900-a, part note: already done', 'Nothing to do.']);
    });
});
