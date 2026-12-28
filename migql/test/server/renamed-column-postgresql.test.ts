import { loadModule } from 'libpg-query';
import type pg from 'pg';
import { beforeAll, describe, expect, test } from 'vitest';
import { playRenamedColumnCase, RENAMED_COLUMN_CASES, type RenamedColumnStage, type RenamedColumnWrite } from '@openbrod/migace-core';
import { compileProject } from '../../generators/postgresql/plan.js';
import { loadProject } from '../../src/project.js';
import { projectWith } from '../plan/project-folder.js';
import { useServer } from './support.js';

const { connect, rows, server } = useServer();

type Steps = Array<{ sql: string, phase?: 'finish' }>;

/**
 * The statements that MIG-Ace generates for the rename of a column in a rolling upgrade, in their order: those of the
 * phase start, then that of finish. The part says what the new column has (M7.21-AC-16): its type, and its mandatory
 * rule where the case has one.
 */
let stepsOf: { mandatory: Steps, optional: Steps };

beforeAll(async () => {
    await loadModule();
    const compiled = async (mandatory: boolean) => {
        const project = await loadProject(projectWith({ '20260302-0900-rename': ['parts:', '  - rename:', '      column-rename: { table: renamed_case, from: old_name, to: new_name }',
            '      new-column:', `        - alter table renamed_case add column new_name text${mandatory ? ' not null' : ''}`] }));
        return (await compileProject(project, { ha: true })).plan.snippets[0].parts[0].steps;
    };
    stepsOf = { mandatory: await compiled(true), optional: await compiled(false) };
});

/** The first statements of the rename: the new column, and the trigger with its function. After them both columns are kept the same. */
const UNTIL_BOTH_ARE_KEPT = 3;

let databases = 0;

/** The stage of PostgreSQL: a database of its own for a case, and a session for everybody who writes. */
async function stage(): Promise<RenamedColumnStage & { database: string, steps: () => Steps }> {
    const database = `renamed_${++databases}`;
    await server().createDatabase(database);
    const run = async (statements: string[]) => {
        const client = await connect(database);
        try {
            for (const sql of statements) {
                await client.query(sql);
            }
        } finally {
            await client.end();
        }
    };
    const sqlOf = (write: RenamedColumnWrite): { text: string, values: unknown[] } => {
        const column = write.by === 'older' ? 'old_name' : 'new_name';
        return 'insert' in write
            ? { text: `insert into renamed_case (id, ${column}) values ($1, $2)`, values: [write.insert.id, write.insert.value] }
            : { text: `update renamed_case set ${column} = $2 where id = $1`, values: [write.update.id, write.update.value] };
    };
    let steps: Steps = [];
    return {
        database,
        steps: () => steps,
        async prepare(mandatory, given) {
            steps = mandatory ? stepsOf.mandatory : stepsOf.optional;
            await run([`create table renamed_case (id bigint primary key, old_name text${mandatory ? ' not null' : ''})`]);
            const client = await connect(database);
            await client.query('insert into renamed_case (id, old_name) select * from unnest($1::bigint[], $2::text[])', [given.map(row => row.id), given.map(row => row.value)]);
            await client.end();
            await run(steps.slice(0, UNTIL_BOTH_ARE_KEPT).map(step => step.sql));
        },
        copy: () => run(steps.slice(UNTIL_BOTH_ARE_KEPT).filter(step => step.phase === undefined).map(step => step.sql)),
        async session() {
            const client: pg.Client = await connect(database);
            return {
                begin: async () => { await client.query('begin'); },
                write: async write => { await client.query(sqlOf(write)); },
                commit: async () => { await client.query('commit'); },
                close: () => client.end(),
            };
        },
        rows: async () => (await rows(database, 'select id, old_name as older, new_name as newer from renamed_case order by id'))
            .map(row => ({ id: Number(row.id), older: row.older as string | null, newer: row.newer as string | null })),
    };
}

// M7.12-AC-09: the test for every database, on a real PostgreSQL
describe('The rename of a column in a rolling upgrade, on PostgreSQL', () => {
    test.each(RENAMED_COLUMN_CASES.map(each => [each.name, each] as const))('%s: both columns hold the same value afterwards', async (_, given) => {
        const on = await stage();

        const found = await playRenamedColumnCase(given, on);

        expect(found.filter(row => row.older !== row.newer)).toEqual([]);
        expect(found).toEqual(given.expected.map(row => ({ id: row.id, older: row.value, newer: row.value })));
        // Where the old column is mandatory, the new one is too, and still every write of one column passed.
        expect(await rows(on.database, "select attname, attnotnull from pg_attribute where attrelid = 'renamed_case'::regclass and attname in ('old_name', 'new_name') order by attname"))
            .toEqual([{ attname: 'new_name', attnotnull: given.mandatory }, { attname: 'old_name', attnotnull: given.mandatory }]);
    });

    test('ends with the phase finish: the old column, the trigger and its function are gone, and every row has its value under the new name', async () => {
        const given = RENAMED_COLUMN_CASES.find(each => each.mandatory)!;
        const on = await stage();
        await playRenamedColumnCase(given, on);

        const client = await connect(on.database);
        for (const step of on.steps().filter(each => each.phase === 'finish')) {
            await client.query(step.sql);
        }
        await client.end();

        expect(await rows(on.database, 'select id::integer as id, new_name as value from renamed_case order by id')).toEqual(given.expected);
        expect(await rows(on.database, "select attname from pg_attribute where attrelid = 'renamed_case'::regclass and attnum > 0 and not attisdropped order by attnum")).toEqual([{ attname: 'id' }, { attname: 'new_name' }]);
        expect(await rows(on.database, "select count(*)::integer as left from pg_proc where proname like 'mig\\_sync\\_%'")).toEqual([{ left: 0 }]);
    });
});
