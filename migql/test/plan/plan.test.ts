import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { compilePlan, compileProject, PlanError } from '../../generators/postgresql/plan.js';
import { loadProject } from '../../src/project.js';
import { folderWith, projectWith } from './project-folder.js';

const BOOKSHOP = fileURLToPath(new URL('../../../examples/bookshop/migrations', import.meta.url));
const BOOKSHOP_SCHEMA_FOLDER = fileURLToPath(new URL('../../../examples/bookshop/schema', import.meta.url));
const HERE = fileURLToPath(new URL('.', import.meta.url));

const DELETE = ['parts:', '  - p:', '      do: delete from t'];

async function planOf(snippets: Record<string, string[]>) {
    return compilePlan(await loadProject(projectWith(snippets)));
}

async function problemsOf(folder: string): Promise<string[]> {
    try {
        await compilePlan(await loadProject(folder));
        return [];
    } catch (error) {
        if (error instanceof PlanError) {
            return error.problems;
        }
        throw error;
    }
}

// The owner, 29 December 2026: what PostgreSQL's parser says about native SQL is shown at the place that it names.
describe('Native SQL that PostgreSQL cannot read', () => {
    const placesOf = async (rest: string[]) => {
        try {
            await compilePlan(await loadProject(projectWith({ '20260302-0900-a': rest })));
            return [];
        } catch (error) {
            return (error as PlanError).messages.map(each => `${each.line}:${each.column} ${each.message}`);
        }
    };

    test('is a problem at the word that the parser names, on the line of the key and in a text of several lines', async () => {
        // A snippet of these tests starts with two lines: its name and its uid.
        expect(await placesOf(['parts:', '  - p:', '      native:', '        postgresql: create index ix on book using (title']))
            .toEqual(['6:51 PostgreSQL cannot read the native SQL: syntax error at or near "("']);
        expect(await placesOf(['parts:', '  - p:', '      native:', '        postgresql: |', '          update book', '             set price = (1 +) * 2', '           where id = 1']))
            .toEqual(['8:30 PostgreSQL cannot read the native SQL: syntax error at or near ")"']);
    });

    test('in two parts with the same text: each problem stands in its own part', async () => {
        const broken = ['      native:', '        postgresql: update book set price = (1 +) * 2'];

        expect(await placesOf(['parts:', '  - p:', ...broken, '  - q:', ...broken])).toEqual([
            '6:49 PostgreSQL cannot read the native SQL: syntax error at or near ")"',
            '9:49 PostgreSQL cannot read the native SQL: syntax error at or near ")"',
        ]);
    });

    test('that ends too early is a problem behind its last character', async () => {
        expect(await placesOf(['parts:', '  - p:', '      native:', '        postgresql: update book set']))
            .toEqual(['6:36 PostgreSQL cannot read the native SQL: syntax error at end of input']);
    });

    test('with letters of more than one byte before the place: the place is that of the character', async () => {
        expect(await placesOf(['parts:', '  - p:', '      native:', "        postgresql: update book set title = 'Überraschung für Zoë' wher id = 1"]))
            .toEqual(['6:68 PostgreSQL cannot read the native SQL: syntax error at or near "wher"']);
    });
});

// M4.1-AC-01
describe('The bookshop snippets', () => {
    test('load without a problem, and every snippet has a uid', async () => {
        const project = await loadProject(BOOKSHOP);

        expect(project.problems).toEqual([]);
        expect(project.files).toHaveLength(10);
        expect((await compilePlan(project)).snippets.map(snippet => snippet.uid).every(uid => /^[0-9A-Z]{26}$/.test(uid))).toBe(true);
    });
});

// M4.1-AC-02, M4.1-AC-03
describe('The plan', () => {
    test('of the bookshop is the committed expected file, and the same every time', async () => {
        const first = JSON.stringify(await compilePlan(await loadProject(BOOKSHOP), { schemaFolder: BOOKSHOP_SCHEMA_FOLDER }), null, 2) + '\n';
        const second = JSON.stringify(await compilePlan(await loadProject(BOOKSHOP), { schemaFolder: BOOKSHOP_SCHEMA_FOLDER }), null, 2) + '\n';

        expect(second).toBe(first);
        await expect(first).toMatchFileSnapshot(path.join(HERE, 'bookshop-plan.json'));
    });

    // M6.5-AC-26
    test('of the bookshop has in no doc the text for administrators of a construct: the script adds it', async () => {
        const plan = await compilePlan(await loadProject(BOOKSHOP), { schemaFolder: BOOKSHOP_SCHEMA_FOLDER });
        const parts = plan.snippets.flatMap(snippet => snippet.parts);

        expect(parts.filter(part => part.administratorText !== undefined).length).toBeGreaterThan(15);
        expect(parts.filter(part => part.administratorText !== undefined && part.doc!.includes(part.administratorText)).map(part => part.name)).toEqual([]);
        // A sentence for the case is short: the longest doc of a part that has a text of its construct.
        expect(Math.max(...parts.filter(part => part.administratorText !== undefined).map(part => part.doc!.length))).toBeLessThan(200);
    });

    // M5.6-AC-14
    test('of the bookshop has a doc for every snippet and every part', async () => {
        const plan = await compilePlan(await loadProject(BOOKSHOP), { schemaFolder: BOOKSHOP_SCHEMA_FOLDER });

        expect(plan.snippets.filter(snippet => !snippet.doc).map(snippet => snippet.name)).toEqual([]);
        expect(plan.snippets.flatMap(snippet => snippet.parts.filter(part => !part.doc).map(part => `${snippet.name} ${part.name}`))).toEqual([]);
    });

    test('has the snippets in the order of their names and the parts in the order of the file', async () => {
        const plan = await planOf({
            '20260302-0900-b': ['parts:', '  - second:', '      do: delete from b', '  - first:', '      do: delete from a'],
            '20260301-0900-c': DELETE,
            '20260303-0900-a': DELETE,
        });

        expect(plan.snippets.map(snippet => [snippet.name, snippet.slug, snippet.uid])).toEqual([
            ['20260301-0900-c', 'c', 'UID2'], ['20260302-0900-b', 'b', 'UID1'], ['20260303-0900-a', 'a', 'UID3'],
        ]);
        expect(plan.snippets[1].parts.map(part => part.name)).toEqual(['second', 'first']);
    });

    test('has the steps of every part, and what the script has to know about them', async () => {
        const plan = await planOf({
            '20260302-0900-a': [
                'let:', '  has_mail: column customer.mail exists',
                'parts:',
                '  - mandatory:', '      when: has_mail and not table gone exists', '      column-set-not-null: { table: customer, column: mail }',
                '  - index:', '      do: create index concurrently ix_customer_mail on customer (mail)',
                '  - checked:', '      verify-before: exists (select 1 from customer)', '      do: delete from customer where mail is null',
                '      verify-after:', '        - none: customer.mail is null', "        - all: customer.name <> ''",
                "        - exists: customer.id > 0", "        - single: customer.name = 'Jo'",
                '  - halt:', '      when: not index ix_customer_mail exists', '      stop: Call the administrator.',
            ],
        });

        const [snippet] = plan.snippets;
        expect(snippet).not.toHaveProperty('when');
        const [mandatory, index, checked, halt] = snippet.parts;
        expect(mandatory.steps.map(step => step.sql)).toEqual([
            'alter table customer add constraint customer_mail_not_null check (mail is not null) not valid',
            'alter table customer validate constraint customer_mail_not_null',
            'alter table customer alter column mail set not null',
            'alter table customer drop constraint customer_mail_not_null',
        ]);
        expect(mandatory.when?.sql).toBe(
            '(exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace ' +
            "where n.nspname = current_schema() and c.relname = 'customer' and a.attname = 'mail' and a.attnum > 0 and not a.attisdropped))" +
            ' and not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace ' +
            "where n.nspname = current_schema() and c.relname = 'gone' and c.relkind in ('r', 'p'))");
        expect(mandatory.checksum).toMatch(/^v1:[0-9a-f]{64}$/);
        expect(index.steps).toEqual([{
            sql: 'create index concurrently ix_customer_mail on customer (mail)', outsideTransaction: true, cleanup: 'drop index if exists ix_customer_mail',
        }]);
        expect(checked.verifyBefore).toEqual([{ text: 'exists (select 1 from customer)', sql: 'exists (select 1 from customer)' }]);
        expect(checked.verifyAfter).toEqual([
            { text: 'none: customer.mail is null', sql: 'not exists (select 1 from customer where (customer.mail is null))' },
            { text: "all: customer.name <> ''", sql: "not exists (select 1 from customer where (customer.name <> '') is not true)" },
            { text: 'exists: customer.id > 0', sql: 'exists (select 1 from customer where (customer.id > 0))' },
            { text: "single: customer.name = 'Jo'", sql: "(select count(*) from customer where (customer.name = 'Jo')) = 1" },
        ]);
        expect(halt).toMatchObject({ stop: 'Call the administrator.', steps: [] });
        expect(halt.when?.sql).toBe('not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace ' +
            "where n.nspname = current_schema() and c.relname = 'ix_customer_mail' and c.relkind in ('i', 'I'))");
    });

    // M4.1-AC-33
    // M4.7-AC-03
    test('takes batch from a part with an update or a delete: the statement with the place of the range, the key, and a count of its rows', async () => {
        const plan = await planOf({
            '20260302-0900-a': [
                'parts:',
                '  - fill:', '      do: update orders set ship_by = created_at where ship_by is null', '      batch: 20000 by id',
                '  - remove:', '      do: delete from order_item i where i.quantity = 0', '      batch: 500 by "Item Id"',
                '  - all:', '      do: delete from cart', '      batch: 10 by id',
            ],
        });

        expect(plan.snippets[0].parts.map(part => part.batch)).toEqual([
            {
                size: 20000, table: 'orders', column: 'id', key: 'orders.id',
                before: 'update orders set ship_by = created_at where ', after: ' and (ship_by is null)',
            },
            {
                size: 500, table: 'order_item', column: '"Item Id"', key: 'i."Item Id"',
                before: 'delete from order_item i where ', after: ' and (i.quantity = 0)',
            },
            { size: 10, table: 'cart', column: 'id', key: 'cart.id', before: 'delete from cart where ', after: '' },
        ]);
        expect(plan.snippets[0].parts[0].steps).toEqual([{ sql: 'update orders set ship_by = created_at where ship_by is null', outsideTransaction: true }]);
    });

    // M4.7-AC-03
    test('takes a batch of one row in a portion', async () => {
        const plan = await planOf({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from t', '      batch: 1 by id'] });

        expect(plan.snippets[0].parts[0].batch?.size).toBe(1);
    });

    // M4.6-AC-37
    test('marks the steps that drop a column or change its type, and no other change of a column', async () => {
        const plan = await planOf({
            '20260302-0900-a': [
                'parts:',
                '  - drop:', '      do: alter table orders drop column note',
                '  - type:', '      do: alter table orders alter column total type bigint',
                '  - mandatory:', '      do: alter table orders alter column total set not null',
            ],
        });

        expect(plan.snippets[0].parts.map(part => part.steps[0].columns)).toEqual([['orders.note'], ['orders.total'], undefined]);
    });

    // M7.28-AC-04
    test('marks the step that drops a table with the table, and no other step', async () => {
        const plan = await planOf({
            '20260302-0900-a': [
                'parts:',
                '  - drop:', '      do: drop table order_item',
                '  - column:', '      do: alter table orders drop column note',
            ],
        });

        expect(plan.snippets[0].parts.map(part => part.steps[0].tables)).toEqual([['order_item'], undefined]);
        expect(plan.snippets[0].parts.map(part => part.steps[0].columns)).toEqual([undefined, ['orders.note']]);
    });

    // M4.7-AC-01, M4.7-AC-02, M4.8-AC-23
    test('takes expect-rows from a part that changes rows, as a range and the bounds as written', async () => {
        const plan = await planOf({
            '20260302-0900-a': [
                'parts:',
                '  - a:', '      do: delete from t where c = 0', '      expect-rows: { at-least: 0, at-most: 50 }',
                '  - b:', '      do: update t set c = 1', '      expect-rows: { exactly: 5 }',
                '  - c:', '      native:', '        postgresql: delete from t', '      expect-rows:', '        more-than: 0', '        less-than: 3',
                '  - d:', '      do: insert into t (c) values (1)', '      expect-rows: { at-least: 1 }',
                '  - e:', '      insert:', '        into: t', '        values:', '          c: 1', '      expect-rows: { exactly: 1 }',
                '  - f:', '      upsert:', '        into: t', '        key: c', '        rows:', '          - { c: 1 }', '      expect-rows: { at-most: 1 }',
                '  - g:', '      do: delete from t',
            ],
        });

        expect(plan.snippets[0].parts.map(part => part.expectRows)).toEqual([
            { min: 0, max: 50, text: 'at-least 0, at-most 50' }, { min: 5, max: 5, text: 'exactly 5' }, { min: 1, max: 2, text: 'more-than 0, less-than 3' },
            { min: 1, text: 'at-least 1' }, { min: 1, max: 1, text: 'exactly 1' }, { min: 0, max: 1, text: 'at-most 1' }, undefined,
        ]);
    });

    test('a condition on the history asks the ledger for the part of the other snippet', async () => {
        const plan = await planOf({
            '20260302-0900-first': ['parts:', '  - link:', '      do: delete from t'],
            '20260303-0900-repair': ['parts:', '  - p:', '      when: ran first.link', '      do: delete from t'],
        });

        expect(plan.snippets[1].parts[0].when).toEqual({ text: 'ran first.link', sql: "pg_temp.migace_ran('UID1', array['link'])" });
    });

    // M4.4-AC-40
    // M7.8-AC-01
    test('a part of the phase finish is marked in a project with ha.enabled; a part without the key and one with phase: start are not', async () => {
        const plan = await compilePlan(await loadProject(projectWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from t', '  - q:', '      do: delete from u', '      phase: start',
            '  - r:', '      do: delete from v', '      phase: finish'] })), { ha: true });

        expect(plan.snippets[0].parts.map(part => [part.name, part.phase])).toEqual([['p', undefined], ['q', undefined], ['r', 'finish']]);
    });

    // M7.13-AC-03, which takes the place of M7.8, choice 1: a project can switch rolling upgrades off
    test('phase: finish in a project without ha.enabled is read and means nothing: the part is a plain part, and one finding says so for all of them', async () => {
        const compiled = await compileProject(await loadProject(projectWith({
            '20260302-0900-a': ['parts:', '  - p:', '      do: delete from t', '      phase: start', '  - q:', '      do: delete from u', '      phase: finish'],
            '20260303-0900-b': ['parts:', '  - r:', '      do: delete from v', '      phase: finish'],
        })));

        expect(compiled.plan.snippets.flatMap(snippet => snippet.parts.map(part => [part.name, part.phase]))).toEqual([['p', undefined], ['q', undefined], ['r', undefined]]);
        expect(compiled.findings.map(finding => `${finding.file}:${finding.line}: ${finding.message}`)).toEqual([
            '20260302-0900-a.migql.yaml:7: 2 parts have "phase: finish", which means nothing here: the project has no ha.enabled, and a run does every part in the order of the snippets. '
                + 'The first is the part "q".',
        ]);
    });

    test('one part with phase: finish in a project without ha.enabled is named alone, and a project without one has no such finding', async () => {
        const findings = async (...more: string[]) => (await compileProject(await loadProject(projectWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from t', ...more] })))).findings.map(finding => finding.message);

        expect(await findings('      phase: finish')).toEqual(['The part "p" has "phase: finish", which means nothing here: the project has no ha.enabled, and a run does every part in the order of the snippets.']);
        expect(await findings('      phase: start')).toEqual([]);
    });

    // M7.8, choice 2
    test('the phase counts for the checksum of a part when it is written', async () => {
        const checksumOf = async (...more: string[]) => (await planOf({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from t', ...more] })).snippets[0].parts[0].checksum;

        expect(await checksumOf('      phase: start')).not.toBe(await checksumOf());
        expect(await checksumOf('      phase: start')).not.toBe((await compilePlan(await loadProject(projectWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete from t', '      phase: finish'] })), { ha: true })).snippets[0].parts[0].checksum);
    });

    test('a retired part is marked with its reason, and keeps its steps', async () => {
        const plan = await planOf({ '20260302-0900-a': ['parts:', '  - p:', '      retired: The application fills it now.', '      do: delete from t', '  - q:', '      do: delete from u'] });

        expect(plan.snippets[0].parts.map(part => [part.name, part.retired, part.steps.length])).toEqual([['p', 'The application fills it now.', 1], ['q', undefined, 1]]);
    });

    test('a retired snippet is marked, and the prefix of the ledger is an option', async () => {
        const project = await loadProject(projectWith({ '20260302-0900-a': ['retired: The index slowed down the import.', ...DELETE] }));

        const plan = await compilePlan(project, { ledgerPrefix: 'lg_' });

        expect(plan).toMatchObject({ ledgerPrefix: 'lg_', snippets: [{ retired: 'The index slowed down the import.' }] });
        expect((await compilePlan(project)).ledgerPrefix).toBe('mig_');
    });
});

// M4.1-AC-05
describe('What cannot be compiled', () => {
    test('a project with an error', async () => {
        expect(await problemsOf(projectWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: delete t'] }))).toEqual([
            '20260302-0900-a.migql.yaml:5:18: Expected "from", but found "t".',
        ]);
    });

    test('a warning does not stop the compiler', async () => {
        expect(await problemsOf(projectWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: alter table t alter column c set not null'] }))).toEqual([]);
    });

    test.each([
        [['parts:', '  - p:', '      todo: Choose a value', '      do: update t set c = ?'],
            '20260302-0900-a.migql.yaml, part "p": a todo is left: Choose a value'],
        // M4.7-AC-03
        [['parts:', '  - p:', '      do: delete from t', '      batch: 0 by id'],
            '20260302-0900-a.migql.yaml, part "p": "batch: 0 by id" has no rows in a portion. Write a number above 0.'],
        [['parts:', '  - p:', '      native:', '        postgresql: delete from t', '      batch: 100 by id'], '20260302-0900-a.migql.yaml, part "p": "batch" belongs to a part with one update or delete of MigQL. The script adds the range of each portion to its condition, so native SQL, insert, upsert and actions cannot run in portions.'],
        [['parts:', '  - p:', '      do: insert into t (c) values (1)', '      batch: 100 by id'], '20260302-0900-a.migql.yaml, part "p": "batch" belongs to a part with one update or delete of MigQL. The script adds the range of each portion to its condition, so native SQL, insert, upsert and actions cannot run in portions.'],
        [['parts:', '  - p:', '      upsert:', '        into: t', '        key: c', '        rows:', '          - { c: 1 }', '      batch: 100 by id'], '20260302-0900-a.migql.yaml, part "p": "batch" belongs to a part with one update or delete of MigQL. The script adds the range of each portion to its condition, so native SQL, insert, upsert and actions cannot run in portions.'],
        [['parts:', '  - p:', '      column-set-not-null: { table: t, column: c }', '      batch: 100 by id'], '20260302-0900-a.migql.yaml, part "p": "batch" belongs to a part with one update or delete of MigQL. The script adds the range of each portion to its condition, so native SQL, insert, upsert and actions cannot run in portions.'],
        [['parts:', '  - p:', '      do: alter table t add column c integer', '      batch: 100 by id'], '20260302-0900-a.migql.yaml, part "p": "batch" belongs to a part with one update or delete of MigQL. The script adds the range of each portion to its condition, so native SQL, insert, upsert and actions cannot run in portions.'],
        // M4.7-AC-01, M4.7-AC-02
        [['parts:', '  - p:', '      do: alter table t add column c integer', '      expect-rows: { exactly: 0 }'],
            '20260302-0900-a.migql.yaml, part "p": "expect-rows" belongs to a part that changes rows: insert, update, delete, upsert or native SQL.'],
        [['parts:', '  - p:', '      column-set-not-null: { table: t, column: c }', '      expect-rows: { exactly: 0 }'],
            '20260302-0900-a.migql.yaml, part "p": "expect-rows" belongs to a part that changes rows: insert, update, delete, upsert or native SQL.'],
        [['parts:', '  - p:', '      native:', '        oracle: select 1 from dual'],
            '20260302-0900-a.migql.yaml, part "p": The part "p" has native SQL for oracle, but none for postgresql.'],
        // M4.1-AC-42
        [['parts:', '  - p:', '      native:', '        postgresql: |', '          create index ix_title on book (lower(title));', '          create index ix_author on book (lower(author))'],
            '20260302-0900-a.migql.yaml, part "p": the native SQL has 2 statements. A part is one statement or one block; write two parts.'],
        [['parts:', '  - p:', '      native:', '        postgresql: create index ix on book using (title'],
            '20260302-0900-a.migql.yaml, part "p": PostgreSQL cannot read the native SQL: syntax error at or near "("'],
        [['parts:', '  - p:', '      do: delete from t', '      verify-after:', '        - all: c is not null'],
            '20260302-0900-a.migql.yaml, part "p": the check "all: c is not null" names no table. Write the table in front of a column: orders.status_id is not null.'],
        [['parts:', '  - p:', '      do: delete from t', '      verify-after:', '        - none: a.x = b.y'],
            '20260302-0900-a.migql.yaml, part "p": the check "none: a.x = b.y" names the tables a and b. A check on rows looks at one table.'],
    ])('%j', async (rest, problem) => {
        expect(await problemsOf(projectWith({ '20260302-0900-a': rest }))).toEqual([problem]);
    });

    // M4.6-AC-06
    test('a problem in the schema folder, with its file and line', async () => {
        const schemaFolder = folderWith({ '110-views.sql': 'create view v as select 1;\ncreate view v as select 2;\n' });

        await expect(compilePlan(await loadProject(projectWith({ '20260302-0900-a': DELETE })), { schemaFolder })).rejects.toThrow(
            'schema/110-views.sql:2: the view v is defined a second time; the first is at 110-views.sql:1.');
    });

    test('a snippet without a uid', async () => {
        expect(await problemsOf(folderWith({ '20260302-0900-a.migql.yaml': ['migration: 20260302-0900-a', ...DELETE].join('\n') + '\n' }))).toEqual([
            '20260302-0900-a.migql.yaml: the snippet has no uid. Every snippet needs one; the ledger knows a snippet by it.',
        ]);
    });

    test('a condition on a release, until release files exist', async () => {
        expect(await problemsOf(projectWith({
            '20260302-0900-first': ['parts:', '  - link:', '      do: delete from t'],
            '20260303-0900-repair': ['parts:', '  - p:', '      when: ran first.link from 1.2.0', '      do: delete from t'],
        }))).toEqual([
            '20260303-0900-repair.migql.yaml, part "p": "ran first.link from 1.2.0" needs the checksums of a release file. A condition cannot read them yet; write the condition without "from".',
        ]);
    });

    test('all problems of all snippets are reported together', async () => {
        expect(await problemsOf(folderWith({
            '20260302-0900-a.migql.yaml': ['migration: 20260302-0900-a', ...DELETE, '      batch: 0 by id'].join('\n') + '\n',
            '20260303-0900-b.migql.yaml': ['migration: 20260303-0900-b', 'uid: B', ...DELETE, '      todo: Later'].join('\n') + '\n',
        }))).toHaveLength(3);
    });
});
