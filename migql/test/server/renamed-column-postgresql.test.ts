import { loadModule } from 'libpg-query';
import type pg from 'pg';
import { beforeAll, describe, expect, test } from 'vitest';
import { playRenamedColumnCase, RENAMED_COLUMN_CASES, type RenamedColumnCase, type RenamedColumnHanging, type RenamedColumnKind, type RenamedColumnStage, type RenamedColumnWrite } from '@openbrod/migace-core';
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
type Indexes = NonNullable<RenamedColumnCase['indexes']>;

/** The columns of the indexes of a case: the first is of the column alone, a second one of the column and the key. */
const columnsOf = (column: string, at: number) => (at === 0 ? column : `${column}, id`);

/**
 * The type of PostgreSQL for each kind of column, and what the database needs before a table can have it. The type of
 * an extension is the point of its case, and is played where the server has the extension; the bookshop uses none.
 */
const KINDS: Record<RenamedColumnKind, { type: string, first?: string }> = {
    'a decimal number without a fixed scale': { type: 'numeric' },
    'a document that is kept as it was written': { type: 'json' },
    'a document in the form of the database': { type: 'jsonb' },
    'a text under a collation that ignores case': { type: 'text collate renamed_ignores_case', first: "create collation renamed_ignores_case (provider = icu, locale = 'und-u-ks-level2', deterministic = false)" },
    'a text of a type that ignores case': { type: 'citext', first: 'create extension citext' },
};

/** A part that describes its new column says its type in MigQL, which a column of a kind does not have: such a rename builds the column as the old one is. */
async function compiled(mandatory: boolean, indexes: Indexes = [], kind?: RenamedColumnKind): Promise<Steps> {
    const project = await loadProject(projectWith({ '20260302-0900-rename': ['parts:', '  - rename:', '      column-rename: { table: renamed_case, from: old_name, to: new_name }',
        ...(kind === undefined ? ['      new-column:', `        - alter table renamed_case add column new_name text${mandatory ? ' not null' : ''}`,
            ...indexes.map((index, at) => `        - create index ${index.wanted} on renamed_case (${columnsOf('new_name', at)})`)] : [])] }));
    return (await compileProject(project, { ha: true })).plan.snippets[0].parts[0].steps;
}

beforeAll(async () => {
    await loadModule();
});

/** What gives the old column each thing that can hang on a column of PostgreSQL, and how the catalog says what a column has of it. */
const HANGINGS: Record<RenamedColumnHanging, { give: string[], read: string }> = {
    'the rights of a role on the column': {
        give: ["do $$ begin create role renamed_reader; exception when duplicate_object then null; end $$",
            'grant select (id, old_name) on renamed_case to renamed_reader', 'grant update (old_name) on renamed_case to renamed_reader with grant option',
            'grant select (old_name) on renamed_case to public'],
        read: "(select string_agg(case when g.grantee = 0 then 'public' else pg_get_userbyid(g.grantee) end || ' ' || g.privilege_type || case when g.is_grantable then ' with grant option' else '' end, ', ' "
            + "order by g.grantee, g.privilege_type) from aclexplode(a.attacl) g)",
    },
    'a comment': { give: ["comment on column renamed_case.old_name is 'The name as the first version wrote it'"], read: 'col_description(a.attrelid, a.attnum)' },
    'a statistics target': { give: ['alter table renamed_case alter column old_name set statistics 250'], read: 'nullif(a.attstattarget, -1)::text' },
    'an option of the column': { give: ['alter table renamed_case alter column old_name set (n_distinct = 5, n_distinct_inherited = 7)'], read: "nullif(array(select o from unnest(a.attoptions) as o where o like 'n\\_distinct%')::text, '{}')" },
    'a way to store its values': { give: ['alter table renamed_case alter column old_name set storage external'], read: "nullif(a.attstorage::text, 'x')" },
    'a way to compress its values': { give: ['alter table renamed_case alter column old_name set compression pglz'], read: "nullif(a.attcompression::text, '')" },
};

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
        async prepare(mandatory, given, indexes = [], hangs = [], kind) {
            steps = await compiled(mandatory, indexes, kind);
            const { type, first } = kind === undefined ? { type: 'text', first: undefined } : KINDS[kind];
            await run([...(first === undefined ? [] : [first]), `create table renamed_case (id bigint primary key, old_name ${type}${mandatory ? ' not null' : ''})`,
                ...indexes.map((index, at) => `create index ${index.before} on renamed_case (${columnsOf('old_name', at)})`),
                ...hangs.flatMap(hanging => HANGINGS[hanging].give)]);
            const client = await connect(database);
            await client.query(`insert into renamed_case (id, old_name) select id, value::${type.split(' ')[0]} from unnest($1::bigint[], $2::text[]) as given (id, value)`, [given.map(row => row.id), given.map(row => row.value)]);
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
        finish: () => run(steps.filter(step => step.phase === 'finish').map(step => step.sql)),
        async hanging(what) {
            const of = async (column: string, hanging: RenamedColumnHanging) => {
                const found = await rows(database, `select ${HANGINGS[hanging].read} as has from pg_attribute a where a.attrelid = 'renamed_case'::regclass and a.attname = '${column}' and not a.attisdropped`);
                return found.length === 0 ? null : found[0].has as string | null;
            };
            return Promise.all(what.map(async hanging => ({ what: hanging, older: await of('old_name', hanging), newer: await of('new_name', hanging) })));
        },
        indexNames: async () => (await rows(database, "select indexname from pg_indexes where tablename = 'renamed_case' and indexname <> 'renamed_case_pkey' order by indexname")).map(row => String(row.indexname)),
        rows: async () => (await rows(database, 'select id, old_name::text as older, new_name::text as newer from renamed_case order by id'))
            .map(row => ({ id: Number(row.id), older: row.older as string | null, newer: row.newer as string | null })),
    };
}

/** Whether the server of the test could install an extension: the packages of some systems do not bring the additional modules. */
const hasExtension = async (name: string) => (await rows('postgres', `select 1 from pg_available_extensions where name = '${name}'`)).length > 0;

// M7.12-AC-09: the test for every database, on a real PostgreSQL
describe('The rename of a column in a rolling upgrade, on PostgreSQL', () => {
    test.each(RENAMED_COLUMN_CASES.map(each => [each.name, each] as const))('%s: both columns hold the same value afterwards', async (_, given, context) => {
        if (given.whereTheDatabaseHasIt && !(await hasExtension('citext'))) {
            context.skip();
        }
        const on = await stage();

        const found = await playRenamedColumnCase(given, on);

        expect(found.filter(row => row.older !== row.newer)).toEqual([]);
        expect(found).toEqual(given.expected.map(row => ({ id: row.id, older: row.value, newer: row.value })));
        // Where the old column is mandatory, the new one is too, and still every write of one column passed.
        expect(await rows(on.database, "select attname, attnotnull from pg_attribute where attrelid = 'renamed_case'::regclass and attname in ('old_name', 'new_name') order by attname"))
            .toEqual([{ attname: 'new_name', attnotnull: given.mandatory }, { attname: 'old_name', attnotnull: given.mandatory }]);
    });

    // M7.24-AC-05
    test.each(RENAMED_COLUMN_CASES.filter(each => each.indexes !== undefined).map(each => [each.name, each] as const))(
        '%s: between the phases both columns have their index, the one of the new column under a name of MIG-Ace that fits the database, and after finish under the wanted name', async (_, given) => {
            const on = await stage();
            const [before, wanted] = [given.indexes!.map(index => index.before).sort(), given.indexes!.map(index => index.wanted).sort()];

            const found = await playRenamedColumnCase(given, on);
            const between = await on.indexNames();
            await on.finish();

            expect(found).toEqual(given.expected.map(row => ({ id: row.id, older: row.value, newer: row.value })));
            const ofMigAce = between.filter(name => !before.includes(name));
            expect(between.filter(name => before.includes(name))).toEqual(before);
            expect(ofMigAce).toHaveLength(wanted.length);
            expect(new Set(ofMigAce).size).toBe(wanted.length);
            for (const name of ofMigAce) {
                // The prefix of MIG-Ace, a digest, and the start of the wanted name, which a person can read.
                expect(name).toMatch(/^mig_n_[0-9a-f]{8}_ix_renamed_case_/);
                expect(Buffer.byteLength(name, 'utf8')).toBeLessThanOrEqual(63);
            }
            expect(await on.indexNames()).toEqual(wanted);
            expect(await rows(on.database, "select indexdef from pg_indexes where tablename = 'renamed_case' and indexname <> 'renamed_case_pkey' order by indexname"))
                .toEqual(wanted.map((_name, at) => ({ indexdef: expect.stringContaining(`(${at === 0 ? 'new_name' : 'new_name, id'})`) })));
        });

    // M7.32-AC-17
    test.each(RENAMED_COLUMN_CASES.filter(each => each.hangs !== undefined).map(each => [each.name, each] as const))(
        '%s: from the phase start on, and it keeps it behind the phase finish', async (_, given) => {
            const on = await stage();

            await playRenamedColumnCase(given, on);
            const between = await on.hanging(given.hangs!);
            await on.finish();
            const after = await on.hanging(given.hangs!);

            for (const each of between) {
                // The old column has it, so the case is about something; and the new column has the same.
                expect(each.older, each.what).not.toBeNull();
                expect(each.newer, each.what).toBe(each.older);
            }
            expect(after).toEqual(between.map(each => ({ what: each.what, older: null, newer: each.older })));
        });

    // M7.32-AC-17: the rename without phases is the rename of PostgreSQL itself, which keeps what hangs on the column. Held
    // here so that a plain rename which builds the column again, should one come, does not lose it without a word.
    test('the plain rename of a project without rolling upgrades keeps everything that hangs on the column', async () => {
        const on = await stage();
        const all = Object.keys(HANGINGS) as RenamedColumnHanging[];
        const project = await loadProject(projectWith({ '20260302-0900-rename': ['parts:', '  - rename:', '      column-rename: { table: renamed_case, from: old_name, to: new_name }',
            '      new-column:', '        - alter table renamed_case add column new_name text'] }));
        const plain = (await compileProject(project, {})).plan.snippets[0].parts[0].steps;
        const client = await connect(on.database);
        for (const sql of ['create table renamed_case (id bigint primary key, old_name text)', ...all.flatMap(hanging => HANGINGS[hanging].give)]) {
            await client.query(sql);
        }
        const before = (await on.hanging(all)).map(each => each.older);
        expect(before).not.toContain(null);

        for (const step of plain) {
            await client.query(step.sql);
        }
        await client.end();

        expect((await on.hanging(all)).map(each => ({ older: each.older, newer: each.newer }))).toEqual(before.map(had => ({ older: null, newer: had })));
    });

    test('ends with the phase finish: the old column, the trigger and its function are gone, and every row has its value under the new name', async () => {
        const given = RENAMED_COLUMN_CASES.find(each => each.mandatory)!;
        const on = await stage();
        await playRenamedColumnCase(given, on);

        await on.finish();

        expect(await rows(on.database, 'select id::integer as id, new_name as value from renamed_case order by id')).toEqual(given.expected);
        expect(await rows(on.database, "select attname from pg_attribute where attrelid = 'renamed_case'::regclass and attnum > 0 and not attisdropped order by attnum")).toEqual([{ attname: 'id' }, { attname: 'new_name' }]);
        expect(await rows(on.database, "select count(*)::integer as left from pg_proc where proname like 'mig\\_sync\\_%'")).toEqual([{ left: 0 }]);
    });
});
