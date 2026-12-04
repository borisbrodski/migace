import { describe, expect, test } from 'vitest';
import { compileProject, PlanError } from '../../generators/postgresql/plan.js';
import { loadProject } from '../../src/project.js';
import { folderWith, projectWith } from './project-folder.js';

async function messagesOf(snippets: Record<string, string[]>, schema: Record<string, string> = {}) {
    try {
        return { findings: (await compileProject(await loadProject(projectWith(snippets)), { schemaFolder: folderWith(schema) })).findings, problems: [] };
    } catch (error) {
        if (!(error instanceof PlanError)) {
            throw error;
        }
        return { findings: [], problems: error.messages };
    }
}

// M5.1-AC-28
describe('The problems and findings of the build', () => {
    test('a problem of a snippet has the file, the line and the column of its place', async () => {
        const { problems } = await messagesOf({ '20260302-0900-a': ['parts:', '  - p:', '      do: update t set c = ?'] });

        expect(problems).toEqual([expect.objectContaining({ folder: 'migrations', file: '20260302-0900-a.migql.yaml', line: 5, column: 28 })]);
    });

    test('a problem of a part is at the name of the part', async () => {
        const { problems } = await messagesOf({ '20260302-0900-a': ['parts:', '  - first:', '      do: delete from t', '  - second:', '      todo: Choose a value', '      do: delete from t'] });

        expect(problems).toEqual([{
            folder: 'migrations', file: '20260302-0900-a.migql.yaml', line: 6, column: 5, message: 'a todo is left: Choose a value',
            text: '20260302-0900-a.migql.yaml, part "second": a todo is left: Choose a value',
        }]);
    });

    test('a problem of the schema folder is in the folder schema, at the line of the statement', async () => {
        const { problems } = await messagesOf({}, { '10-tables.sql': 'create table t (id bigint);\ncreate view other.v as select 1 as one;\n' });

        expect(problems).toEqual([{
            folder: 'schema', file: '10-tables.sql', line: 2, column: 1,
            message: 'the view other.v names a schema. A run puts its objects into the schema of the migration; write the name without it.',
            text: 'schema/10-tables.sql:2: the view other.v names a schema. A run puts its objects into the schema of the migration; write the name without it.',
        }]);
    });

    test('a finding has its place too', async () => {
        const schema = { '10-tables.sql': 'create table orders (id bigint, total integer);\n', '20-views.sql': 'create view v_totals as select sum(total) as total from orders;\n' };

        const { findings } = await messagesOf({ '20260302-0900-a': ['parts:', '  - widen:', '      do: alter table orders alter column total type bigint'] }, schema);

        expect(findings).toEqual([expect.objectContaining({ folder: 'migrations', file: '20260302-0900-a.migql.yaml', line: 4, column: 5 })]);
    });
});
