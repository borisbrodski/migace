import { describe, expect, test } from 'vitest';
import { fingerprintOf, statusQuery, writeScript } from '@openbrod/migace-postgresql';
import type { CompileOptions } from '../../generators/postgresql/plan.js';
import { projectWith } from '../plan/project-folder.js';
import { createScriptDatabase, planOf } from './support.js';

const { bare, bookshop, run, runFailing, rows, exec, schema } = createScriptDatabase();

const TABLES = ['create table t_a (id bigint primary key, old_a integer)'];
const FIRST = { '20260301-0900-r': ['parts:', '  - p:', '      do: alter table t_a add column r integer'] };
const SECOND = {
    ...FIRST,
    '20260302-0900-a': ['parts:', '  - add:', '      do: alter table t_a add column new_a integer', '  - fill:', '      do: update t_a set new_a = 100 / old_a', '  - drop:', '      do: alter table t_a drop column old_a', '      phase: finish'],
};

const planWith = (snippets: Record<string, string[]>, options: CompileOptions = {}) => planOf(projectWith(snippets), options);
/** What the query says in a session of the schema of the run, as a runner asks it: with the parameter of the schema set. */
const asked = async (query: string) => {
    await exec(`select set_config('migace.schema', '${schema()}', false)`);
    try {
        return (await rows(query)).map(row => `${row.phase}: ${row.snippet}, part ${row.part}: ${row.state}`);
    } finally {
        await exec("select set_config('migace.schema', '', false)");
    }
};

// M9.6-AC-08: what a script would do, asked without a change
describe('The query of the status of a script', () => {
    test('names every part of the script in its order, with its phase, and says which ones are done in the ledger of the schema', async () => {
        await bookshop(...TABLES);
        await run(writeScript(await planWith(FIRST, { ha: true })));
        const upgrade = await planWith(SECOND, { ha: true, compatible: [fingerprintOf(writeScript(await planWith(FIRST, { ha: true })))!] });

        expect(await asked(statusQuery(upgrade))).toEqual([
            'start: 20260301-0900-r, part p: done',
            'start: 20260302-0900-a, part add: to run',
            'start: 20260302-0900-a, part fill: to run',
            'finish: 20260302-0900-a, part drop: to run',
        ]);

        await run(writeScript(upgrade), { schema: schema(), phase: 'start' });
        expect(await asked(statusQuery(upgrade))).toEqual([
            'start: 20260301-0900-r, part p: done',
            'start: 20260302-0900-a, part add: done',
            'start: 20260302-0900-a, part fill: done',
            'finish: 20260302-0900-a, part drop: to run',
        ]);
    });

    test('says of a script without phases that its parts are of the one run', async () => {
        await bookshop(...TABLES);
        await run(writeScript(await planWith(FIRST)));

        expect(await asked(statusQuery(await planWith(SECOND)))).toEqual([
            'all: 20260301-0900-r, part p: done',
            'all: 20260302-0900-a, part add: to run',
            'all: 20260302-0900-a, part fill: to run',
            'all: 20260302-0900-a, part drop: to run',
        ]);
    });

    test('names the part at which the last run failed as failed, and a part that is retired as retired', async () => {
        await bookshop(...TABLES);
        await exec('insert into t_a (id, old_a) values (1, 0)');
        await run(writeScript(await planWith(FIRST)));
        await runFailing(writeScript(await planWith(SECOND)));
        const retired = { ...SECOND, '20260301-0900-r': ['parts:', '  - p:', '      retired: No longer wanted', '      do: alter table t_a add column r integer'] };

        expect(await asked(statusQuery(await planWith(retired)))).toEqual([
            'all: 20260301-0900-r, part p: retired',
            'all: 20260302-0900-a, part add: done',
            'all: 20260302-0900-a, part fill: failed',
            'all: 20260302-0900-a, part drop: to run',
        ]);
    });

    test('finds a part that ran under a former name', async () => {
        await bookshop(...TABLES);
        await run(writeScript(await planWith(FIRST)));
        const renamed = { '20260301-0900-r': ['parts:', '  - add-r:', '      former-names: [p]', '      do: alter table t_a add column r integer'] };

        expect(await asked(statusQuery(await planWith(renamed)))).toEqual(['all: 20260301-0900-r, part add-r: done']);
    });

    test('gives every part as one to run in a schema without a ledger, and is no error there', async () => {
        await bare();

        expect(await asked(statusQuery(await planWith(FIRST)))).toEqual(['all: 20260301-0900-r, part p: to run']);
    });

    test('changes nothing: it is one select, and the ledger has the rows it had', async () => {
        await bookshop(...TABLES);
        await run(writeScript(await planWith(FIRST)));
        const before = await rows('select count(*)::integer as runs from mig_run');
        const query = statusQuery(await planWith(SECOND));

        await asked(query);

        expect(query).toMatch(/^with run as \(select /);
        expect(query).not.toMatch(/\b(insert|update|delete|create|alter|drop)\s/i);
        expect(await rows('select count(*)::integer as runs from mig_run')).toEqual(before);
    });

    test('is the same text for the same plan, and has no part twice', async () => {
        const plan = await planWith(SECOND, { ha: true });

        expect(statusQuery(plan)).toBe(statusQuery(await planWith(SECOND, { ha: true })));
        expect(statusQuery(plan).match(/'20260302-0900-a', 'fill'/g)).toHaveLength(1);
    });
});
