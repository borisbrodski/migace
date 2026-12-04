import { describe, expect, test } from 'vitest';
import { createScriptDatabase, scriptWith } from './support.js';

const { empty, rows, run, schema, session } = createScriptDatabase();

// M4.8-AC-18
describe('The questions of the part API in a run', () => {
    test('answer for the schema of the run, in a condition and in a statement, whatever a schema of extra_schemas has', async () => {
        for (const sql of ['create table if not exists public.legacy (id bigint)', 'create table if not exists public.review (id bigint)', 'insert into public.review values (1)']) {
            await session(sql);
        }
        await empty('create table review (id bigint primary key)', 'create table orders (id bigint primary key, note text)', 'insert into orders values (1, null)');

        const notices = await run(await scriptWith({
            '20260302-0900-a': [
                'parts:',
                '  - from-legacy:', '      when: table legacy exists', "      do: update orders set note = 'legacy'",
                '  - mark:', "      do: update orders set note = 'reviewed' where table review has rows",
                '  - mark-empty:', "      do: update orders set note = 'no reviews' where not table review has rows",
            ],
        }), { schema: schema(), extra_schemas: 'public' });

        expect(notices).toContain('20260302-0900-a, part from-legacy: skipped, because this is not true: table legacy exists');
        expect(await rows('select note from orders')).toEqual([{ note: 'no reviews' }]);
    });
});
