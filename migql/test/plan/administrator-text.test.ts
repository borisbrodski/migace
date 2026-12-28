import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { compilePlan } from '../../generators/postgresql/plan.js';
import { ADMINISTRATOR_TEXTS } from '../../src/constructs/administrator-texts.js';
import { loadProject } from '../../src/project.js';
import { projectWith } from './project-folder.js';

beforeAll(() => loadModule());

/** The text for administrators of each part, as the name of its construct. */
async function constructs(parts: string[][]): Promise<Array<string | undefined>> {
    const lines = ['parts:', ...parts.flatMap((part, index) => [`  - p${index}:`, ...part.map(line => `      ${line}`)])];
    const plan = await compilePlan(await loadProject(projectWith({ '20260302-0900-a': lines })));
    const names = new Map(Object.entries(ADMINISTRATOR_TEXTS).map(([name, text]) => [text, name]));
    return plan.snippets[0].parts.map(part => (part.administratorText === undefined ? undefined : names.get(part.administratorText) ?? 'unknown text'));
}

// M6.5-AC-25
describe('The text for administrators of a part', () => {
    test('is the text of the construct of its statement', async () => {
        expect(await constructs([
            ['do: create table t (id bigint not null, c integer, primary key (id))'],
            ['do: alter table t add column d integer'],
            ['do: alter table t add constraint ck_t check (c > 0)'],
            ['do: alter table t alter column c set default 1'],
            ['do: alter table t drop column d'],
            ['do: alter table t drop constraint ck_t'],
            ['do: alter table t rename column c to e'],
            ['do: create index ix_t on t (e)'],
            ['do: drop index ix_t'],
            ['do: update t set e = 1'],
            ['do: delete from t'],
            ['do: insert into t (id, e) values (1, 1)'],
            ['do: insert into t (id, e) select id + 1, e from t'],
            ['do: drop table t'],
        ])).toEqual([
            'create-table', 'alter-table-add-column', 'alter-table-add-constraint', 'alter-table-alter-column', 'alter-table-drop-column', 'alter-table-drop-constraint', 'alter-table-rename-column',
            'create-index', 'drop-index', 'update', 'delete', 'insert-values', 'insert-select', 'drop-table',
        ]);
    });

    test('is the text of its action, of an insert of one row, and of an upsert', async () => {
        expect(await constructs([
            ['column-ensure: { table: t, column: c, type: integer }'],
            ['column-rename: { table: t, from: c, to: d }'],
            ['column-set-not-null: { table: t, column: d }'],
            ['constraint-add-check:', '  table: t', '  name: ck_t', '  check: d > 0'],
            ['constraint-add-foreign-key: { table: t, name: fk_t, columns: d, references: u }'],
            ['insert:', '  into: t', '  values:', '    d: 1'],
            ['insert:', '  into: t', '  rows:', '    - { d: 1 }'],
            ['upsert:', '  into: t', '  key: d', '  rows:', '    - { d: 1 }'],
        ])).toEqual(['column-ensure', 'column-rename', 'column-set-not-null', 'constraint-add-check', 'constraint-add-foreign-key', 'insert-values', 'insert-values', 'upsert']);
    });

    test('is missing where no text fits: native SQL, an insert of several rows, a part that stops, and a retired part', async () => {
        expect(await constructs([
            ['native:', '  postgresql: delete from t'],
            ['insert:', '  into: t', '  rows:', '    - { d: 1 }', '    - { d: 2 }'],
            ['stop: Ask the team first.'],
            ['retired: Replaced.', 'do: delete from t'],
        ])).toEqual([undefined, undefined, undefined, undefined]);
    });
});
