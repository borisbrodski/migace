import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { type CompileOptions, compileProject, PlanError } from '../../generators/postgresql/plan.js';
import { generatedInsteadText } from '../../src/constructs/generated-instead.js';
import { loadProject } from '../../src/project.js';
import { folderWith, projectWith } from './project-folder.js';

beforeAll(() => loadModule());

/** The one part of a snippet, compiled; or the problems of the project. */
async function partOf(lines: string[], options: CompileOptions) {
    try {
        const { plan } = await compileProject(await loadProject(projectWith({ '20260302-0900-a': ['parts:', '  - p:', ...lines.map(line => `      ${line}`)] })), options);
        return plan.snippets[0].parts[0];
    } catch (error) {
        if (!(error instanceof PlanError)) {
            throw error;
        }
        return { problems: error.messages.map(each => each.message) };
    }
}

const DROP = ['do: alter table orders drop column note'];

// M7.12-AC-07
describe('drop column in a project with rolling upgrades', () => {
    test('is one part with a step for each phase: start lifts the mandatory rule, finish drops the column', async () => {
        expect(await partOf(DROP, { ha: true })).toMatchObject({
            name: 'p',
            steps: [
                { sql: 'alter table orders alter column note drop not null', outsideTransaction: false },
                { sql: 'alter table orders drop column note', outsideTransaction: false, phase: 'finish', columns: ['orders.note'] },
            ],
        });
    });

    test('has no phase of its own, and the views that use the column go only with the step that drops it', async () => {
        const part = await partOf(DROP, { ha: true });

        expect(part).not.toHaveProperty('phase');
        expect((part as { steps: object[] }).steps[0]).not.toHaveProperty('columns');
        expect((part as { steps: object[] }).steps[0]).not.toHaveProperty('phase');
    });

    test('written with "phase: finish" is the plain drop, all of it in the phase finish', async () => {
        const part = await partOf([...DROP, 'phase: finish'], { ha: true });

        expect(part).toMatchObject({ phase: 'finish', steps: [{ sql: 'alter table orders drop column note', columns: ['orders.note'] }] });
        expect((part as { steps: object[] }).steps[0]).not.toHaveProperty('phase');
    });

    // The script of a project without rolling upgrades is what it was.
    test('without rolling upgrades is one statement, as before', async () => {
        const part = await partOf(DROP, {});

        expect(part).toMatchObject({ steps: [{ sql: 'alter table orders drop column note', outsideTransaction: false, columns: ['orders.note'] }] });
        expect((part as { steps: object[] }).steps).toHaveLength(1);
        expect((part as { steps: object[] }).steps[0]).not.toHaveProperty('phase');
    });

    test('leaves every other change of a table as it is: one step in the phase of its part', async () => {
        for (const statement of ['alter table orders add column note text', 'alter table orders alter column note type text', 'alter table orders alter column note set not null']) {
            const part = await partOf([`do: ${statement}`], { ha: true });

            expect((part as { steps: Array<{ sql: string }> }).steps.map(step => step.sql)).toEqual([statement]);
        }
    });
});

// M7.17-AC-15
describe('An index that a part of the phase start creates, in a project with rolling upgrades', () => {
    const stepsOf = async (lines: string[], options: CompileOptions = { ha: true }) => (await partOf(lines, options) as { steps: object[] }).steps;

    test('is built without blocking writes: outside a transaction, and a try that did not end is cleared away first', async () => {
        expect(await stepsOf(['do: create index ix_orders_note on orders (note)'])).toEqual([
            { sql: 'create index concurrently ix_orders_note on orders (note)', outsideTransaction: true, cleanup: 'drop index if exists ix_orders_note' },
        ]);
        expect(await stepsOf(['do: create unique index concurrently "Ix Note" on orders (note, id)'])).toEqual([
            { sql: 'create unique index concurrently "Ix Note" on orders (note, id)', outsideTransaction: true, cleanup: 'drop index if exists "Ix Note"' },
        ]);
    });

    test('is the index of a unique constraint too: the index is built first, and the constraint takes it', async () => {
        expect(await stepsOf(['do: alter table orders add constraint uq_orders_note unique (note, id)'])).toEqual([
            { sql: 'create unique index concurrently uq_orders_note on orders (note, id)', outsideTransaction: true, cleanup: 'drop index if exists uq_orders_note' },
            { sql: 'alter table orders add constraint uq_orders_note unique using index uq_orders_note', outsideTransaction: false },
        ]);
    });

    test('has the name that PostgreSQL would choose where the constraint has none', async () => {
        expect((await stepsOf(['do: alter table orders add unique (note)']) as Array<{ sql: string }>).map(step => step.sql)).toEqual([
            'create unique index concurrently orders_note_key on orders (note)',
            'alter table orders add constraint orders_note_key unique using index orders_note_key',
        ]);
    });

    // M7.21-AC-17
    test('is the index of "unique" in add column too: the column first, then its index while the table is written, then the constraint that takes it', async () => {
        expect(await stepsOf(['do: alter table orders add column code varchar(10) not null default \'\' unique'])).toEqual([
            { sql: "alter table orders add column code varchar(10) not null default ''", outsideTransaction: false },
            { sql: 'create unique index concurrently orders_code_key on orders (code)', outsideTransaction: true, cleanup: 'drop index if exists orders_code_key' },
            { sql: 'alter table orders add constraint orders_code_key unique using index orders_code_key', outsideTransaction: false },
        ]);
    });

    // M7.21-AC-17
    test('the constraint of "unique" in add column has the name that schema/ gives it', async () => {
        const schemaFolder = `${folderWith({ 'schema/100-tables.sql': 'create table orders (id bigint primary key, note text, constraint uq_orders_code_note unique (code, note), code varchar(10) constraint uq_orders_code unique);\n' })}/schema`;

        expect((await stepsOf(['do: alter table orders add column code varchar(10) unique'], { ha: true, schemaFolder }) as Array<{ sql: string }>).map(step => step.sql)).toEqual([
            'alter table orders add column code varchar(10)',
            'create unique index concurrently uq_orders_code on orders (code)',
            'alter table orders add constraint uq_orders_code unique using index uq_orders_code',
        ]);
    });

    // M7.21-AC-18: the mandatory rule of a primary key is proven by a check constraint that is validated apart,
    // so that the statement which takes the index needs the table for a moment only.
    test('is the index of a primary key that a part adds: a check that no value is missing, validated apart, the index while the table is written, the key that takes it, and the check goes', async () => {
        expect(await stepsOf(['do: alter table orders add constraint pk_orders primary key (note, id)'])).toEqual([
            { sql: 'alter table orders add constraint mig_pk_orders check (note is not null and id is not null) not valid', outsideTransaction: false },
            { sql: 'alter table orders validate constraint mig_pk_orders', outsideTransaction: false },
            { sql: 'create unique index concurrently pk_orders on orders (note, id)', outsideTransaction: true, cleanup: 'drop index if exists pk_orders' },
            { sql: 'alter table orders add constraint pk_orders primary key using index pk_orders', outsideTransaction: false },
            { sql: 'alter table orders drop constraint mig_pk_orders', outsideTransaction: false },
        ]);
    });

    // M7.21-AC-18
    test('a primary key without a name has the name that PostgreSQL would choose, and what exists only on the way has the prefix of the ledger', async () => {
        expect((await stepsOf(['do: alter table orders add primary key (id)'], { ha: true, ledgerPrefix: 'lg_' }) as Array<{ sql: string }>).map(step => step.sql)).toEqual([
            'alter table orders add constraint lg_pk_orders check (id is not null) not valid',
            'alter table orders validate constraint lg_pk_orders',
            'create unique index concurrently orders_pkey on orders (id)',
            'alter table orders add constraint orders_pkey primary key using index orders_pkey',
            'alter table orders drop constraint lg_pk_orders',
        ]);
    });

    // M7.21-AC-17, M7.21-AC-18
    test('"unique" in add column and an added primary key are built as written in a part of the phase finish, and in a project without rolling upgrades', async () => {
        const column = ['do: alter table orders add column code varchar(10) unique'];
        const key = ['do: alter table orders add constraint pk_orders primary key (id)'];

        for (const [lines, options] of [[[...column, 'phase: finish'], { ha: true }], [column, {}]] as Array<[string[], CompileOptions]>) {
            expect(await stepsOf(lines, options)).toEqual([{ sql: 'alter table orders add column code varchar(10) unique', outsideTransaction: false }]);
        }
        for (const [lines, options] of [[[...key, 'phase: finish'], { ha: true }], [key, {}]] as Array<[string[], CompileOptions]>) {
            expect(await stepsOf(lines, options)).toEqual([{ sql: 'alter table orders add constraint pk_orders primary key (id)', outsideTransaction: false }]);
        }
    });

    test('is built as written in a part of the phase finish, and in a project without rolling upgrades', async () => {
        const plain = [{ sql: 'create index ix_orders_note on orders (note)', outsideTransaction: false }];
        const constraint = ['do: alter table orders add constraint uq_orders_note unique (note)'];

        expect(await stepsOf(['do: create index ix_orders_note on orders (note)', 'phase: finish'])).toEqual(plain);
        expect(await stepsOf(['do: create index ix_orders_note on orders (note)'], {})).toEqual(plain);
        expect(await stepsOf(constraint, {})).toEqual([{ sql: 'alter table orders add constraint uq_orders_note unique (note)', outsideTransaction: false }]);
        expect(await stepsOf([...constraint, 'phase: finish'])).toEqual([{ sql: 'alter table orders add constraint uq_orders_note unique (note)', outsideTransaction: false }]);
    });

    test('leaves every other constraint as it is written', async () => {
        // A primary key was among them until M7.21-AC-18; it is built without blocking writes now, see above.
        for (const statement of ['alter table orders add constraint ck check (note <> \'\')', 'alter table orders add constraint fk_customer foreign key (customer_id) references customer']) {
            expect((await stepsOf([`do: ${statement}`]) as Array<{ sql: string }>).map(step => step.sql)).toEqual([statement]);
        }
    });
});

const RENAME = ['column-rename: { table: customer, from: mail, to: email }'];

// M7.12-AC-05, M7.12-AC-06, M7.12-AC-08
describe('column-rename in a project with rolling upgrades', () => {
    const stepsOf = async (options: CompileOptions) => (await partOf(RENAME, options) as { steps: Array<{ sql: string, phase?: string, outsideTransaction: boolean, cleanup?: string, columns?: string[] }> }).steps;

    const firstOf = (sql: string) => sql.split('\n').find(line => /^\s*(execute format\('alter table %s add column|execute format\('alter table %s (add|validate) constraint|create |update |.*add constraint|.*validate constraint|.*set not null|.*drop constraint|.*drop column)/.test(line))?.trim().slice(0, 60);

    test('is one part: at start the new column, the trigger that keeps both the same, the foreign keys, the copy, the mandatory rule; at finish the old column goes', async () => {
        const steps = await stepsOf({ ha: true });

        expect(steps.map(step => `${step.phase ?? 'start'}${step.outsideTransaction ? ', outside a transaction' : ''}: ${firstOf(step.sql)}`)).toEqual([
            "start: execute format('alter table %s add column %I %s%s', 'custome",
            'start: create function mig_sync_customer_mail() returns trigger lan',
            'start: create trigger mig_sync_customer_mail before insert or updat',
            "start: execute format('alter table %s add constraint %I foreign key",
            'start, outside a transaction: update customer set email = mail',
            "start: execute format('alter table %s validate constraint %I', 'cus",
            'start: alter table customer add constraint mig_sync_customer_mail_s',
            'start: alter table customer validate constraint mig_sync_customer_m',
            'start: alter table customer alter column email set not null;',
            'start: alter table customer drop constraint mig_sync_customer_mail_',
            'finish: alter table customer drop column mail;',
        ]);
    });

    // M7.17-AC-14, M7.17-AC-15
    test('builds the indexes and the unique constraints that schema/ gives the new column behind the trigger and before the copy, each as a statement of its own', async () => {
        const schemaFolder = `${folderWith({ 'schema/100-tables.sql': [
            'create table customer (id bigint primary key, email text constraint uq_customer_mail unique, name text);',
            'create index ix_customer_mail on customer (email, name);',
            'create index ix_customer_lower on customer (lower(email));',
            'create index ix_customer_name on customer (name);',
        ].join('\n') })}/schema`;

        const steps = await stepsOf({ ha: true, schemaFolder });

        const meanwhile = (sql: string) => sql.replace(/mig_n_[0-9a-f]{24}/g, 'mig_n_…');
        expect(steps.slice(3, 6).map(step => ({ ...step, sql: meanwhile(step.sql), ...(step.cleanup ? { cleanup: meanwhile(step.cleanup) } : {}) }))).toEqual([
            { sql: 'create index concurrently if not exists mig_n_… on customer (email, name)', outsideTransaction: true, cleanup: 'drop index if exists mig_n_…' },
            { sql: 'create unique index concurrently if not exists mig_n_… on customer (email)', outsideTransaction: true, cleanup: 'drop index if exists mig_n_…' },
            { sql: 'alter table customer add constraint mig_n_… unique using index mig_n_…', outsideTransaction: false },
        ]);
        expect(steps).toHaveLength(14);
        expect(firstOf(steps[7].sql)).toBe('update customer set email = mail');
        // The names between the phases follow from the names of schema/, and the phase finish gives those back.
        const [index, constraint] = [/exists (mig_n_\w+)/.exec(steps[3].sql)![1], /exists (mig_n_\w+)/.exec(steps[4].sql)![1]];
        expect(index).not.toBe(constraint);
        expect(steps[13].sql).toContain(`        alter index ${index} rename to ix_customer_mail;`);
        expect(steps[13].sql).toContain(`        alter table customer rename constraint ${constraint} to uq_customer_mail;`);
    });

    // Found by the scenarios of M7.18: an old database runs the rename and the later snippet in one go, and the constraint existed already.
    test('leaves an index or unique constraint of schema/ to a part behind the rename that creates it by its name, and builds one that a part before it created', async () => {
        const schemaFolder = `${folderWith({ 'schema/100-tables.sql': [
            'create table customer (id bigint primary key, email text, name text, constraint uq_customer_email unique (email), unique (email, name));',
            'create index ix_customer_mail on customer (email);',
            'create index ix_customer_email_name on customer (email, name);',
        ].join('\n') })}/schema`;
        const project = await loadProject(projectWith({
            '20260301-0900-before': ['parts:', '  - index:', '      do: create index ix_customer_mail on customer (mail)'],
            '20260302-0900-rename': ['parts:', `  - p:`, `      ${RENAME[0]}`, '  - later-in-the-snippet:', '      do: create index ix_customer_email_name on customer (email, name)'],
            '20260303-0900-later': ['parts:', '  - unique:', '      do: alter table customer add constraint uq_customer_email unique (email)',
                '  - without-a-name:', '      do: alter table customer add unique (email, name)',
                '  - gone:', '      retired: Never mind.', '      do: create index ix_customer_mail on customer (email)'],
        }));

        const steps = (await compileProject(project, { ha: true, schemaFolder })).plan.snippets[1].parts[0].steps;

        // Only the index that a part before the rename created on the old column is the rename's: the others come with their parts.
        expect(steps.filter(step => /^create /.test(step.sql) && step.outsideTransaction).map(step => step.sql.replace(/mig_n_[0-9a-f]{24}/, 'mig_n_…')))
            .toEqual(['create index concurrently if not exists mig_n_… on customer (email)']);
        expect(steps.at(-1)!.sql).toContain('rename to ix_customer_mail;');
        expect(steps.at(-1)!.sql).not.toContain('uq_customer_email');
    });

    // M7.17-AC-12
    test('warns about a unique constraint or index of schema/ with an option that the copy on an empty column does not keep, with the option that is lost', async () => {
        const schemaFolder = `${folderWith({ 'schema/100-tables.sql': [
            'create table customer (id bigint primary key, email text, name text, constraint uq_late unique (email) deferrable initially deferred, constraint uq_plain unique (email, name));',
            'alter table customer add constraint uq_one_empty unique nulls not distinct (name, email) deferrable;',
            'create unique index ux_one_empty on customer (email) nulls not distinct;',
        ].join('\n') })}/schema`;
        const findingsOf = async (options: CompileOptions) =>
            (await compileProject(await loadProject(projectWith({ '20260302-0900-a': ['parts:', '  - p:', `      ${RENAME[0]}`] })), { schemaFolder, ...options })).findings.map(each => each.text);
        const WHY = 'The rename builds it for the new column while that column is empty, as a plain unique';

        expect(await findingsOf({ ha: true })).toEqual([
            `20260302-0900-a.migql.yaml, part "p": the unique constraint uq_late of schema/ is deferrable. ${WHY} constraint: the option is lost. A part of the phase finish behind the rename can make the constraint again with it.`,
            `20260302-0900-a.migql.yaml, part "p": the unique constraint uq_one_empty of schema/ is deferrable and nulls not distinct. ${WHY} constraint: the options are lost. A part of the phase finish behind the rename can make the constraint again with them.`,
            `20260302-0900-a.migql.yaml, part "p": the unique index ux_one_empty of schema/ is nulls not distinct. ${WHY} index: the option is lost. A part of the phase finish behind the rename can make the index again with it.`,
        ]);
        expect(await findingsOf({})).toEqual([]);
    });

    test('carries the prefix of the ledger in the names between the phases, and quotes a name of schema/ that needs it', async () => {
        const schemaFolder = `${folderWith({ 'schema/100-tables.sql': 'create index "Ix Mail" on customer (email);' })}/schema`;

        const steps = await stepsOf({ ha: true, ledgerPrefix: 'shop_', schemaFolder });

        expect(steps[3].sql).toMatch(/^create index concurrently if not exists shop_n_[0-9a-f]{24} on customer \(email\)$/);
        expect(steps.at(-1)!.sql).toMatch(/alter index shop_n_[0-9a-f]{24} rename to "Ix Mail";/);
    });

    // The rows are checked behind the copy, under a lock that lets everybody write: at first the key only holds for new rows.
    test('adds a foreign key of the new column as one that is not valid yet, and validates it behind the copy', async () => {
        const steps = await stepsOf({ ha: true });

        expect(steps[3].sql).toContain("add constraint %I foreign key (%s)%s not valid'");
        expect(steps[5].sql).toContain("'alter table %s validate constraint %I'");
        expect(steps[4].sql).toContain('update customer set email = mail');
    });

    test('names the trigger and its function with the prefix of the ledger, and gives the trigger the two columns', async () => {
        const steps = await stepsOf({ ha: true, ledgerPrefix: 'shop_' });

        expect(steps[2].sql).toBe("create trigger shop_sync_customer_mail before insert or update on customer for each row execute function shop_sync_customer_mail('mail', 'email')");
        expect(steps[1].sql).toContain('create function shop_sync_customer_mail() returns trigger');
    });

    test('drops the views that still use the old column only with its last step', async () => {
        const steps = await stepsOf({ ha: true });

        expect(steps.map(step => step.columns)).toEqual([...Array.from({ length: 10 }, () => undefined), ['customer.mail']]);
    });

    // M7.12-AC-06
    test('without rolling upgrades is the one statement that it was', async () => {
        expect(await stepsOf({})).toEqual([{ sql: 'alter table customer rename column mail to email', outsideTransaction: false }]);
        expect(await stepsOf({ ha: false, ledgerPrefix: 'shop_' })).toEqual([{ sql: 'alter table customer rename column mail to email', outsideTransaction: false }]);
    });

    // M7.12-AC-08
    test('written with "phase: finish" is an error that says to leave the phase out', async () => {
        expect(await partOf([...RENAME, 'phase: finish'], { ha: true })).toEqual({ problems: [
            'column-rename carries both phases: at start it adds the new column and keeps the two the same, at finish it drops the old one. Leave "phase: finish" out. '
            + 'A plain rename in one phase would break the older or the new version of the application.',
        ] });
    });

    test('gives the trigger a name that PostgreSQL takes whole, also for long names: two long names that start alike get two names', async () => {
        const long = 'a_table_of_the_shop_with_a_name_that_is_very_long_indeed';
        const nameOf = async (from: string) => /create trigger (\S+) /.exec((await partOf([`column-rename: { table: ${long}, from: ${from}, to: other }`], { ha: true }) as { steps: Array<{ sql: string }> }).steps[2].sql)![1];

        const [one, two] = [await nameOf('first_column'), await nameOf('second_column')];

        expect(one).toMatch(/^mig_sync_a_table_of_the_shop_with_a_name_that_\w*_[0-9a-f]{8}$/);
        expect(one).toHaveLength(56);
        expect(two).not.toBe(one);
        // The names that are made from it stay below the 63 characters of PostgreSQL too.
        expect(`${one}_set`.length).toBeLessThanOrEqual(63);
    });

    test('quotes names that need it, in the statements and in what it asks the catalog', async () => {
        const steps = (await partOf(['column-rename: { table: "Order", from: "Mail", to: "E mail" }'], { ha: true }) as { steps: Array<{ sql: string }> }).steps;

        expect(steps[2].sql).toBe(`create trigger "mig_sync_Order_Mail" before insert or update on "Order" for each row execute function "mig_sync_Order_Mail"('Mail', 'E mail')`);
        expect(steps[0].sql).toContain(`where a.attrelid = '"Order"'::regclass and a.attname = 'Mail'`);
        expect(steps[4].sql).toContain('update "Order" set "E mail" = "Mail"');
    });
});

// M7.12-AC-05, M7.12-AC-07
describe('The text for administrators of an action in two phases', () => {
    test('says what each phase does, where the action is generated in two phases, and is the text of the plain form otherwise', async () => {
        const text = async (lines: string[], options: CompileOptions) => (await partOf(lines, options) as { administratorText: string }).administratorText;

        expect(await text(RENAME, { ha: true })).toMatch(/^In the phase start the table gets the column a second time under the new name/);
        expect(await text(DROP, { ha: true })).toMatch(/^In the phase start the column only loses its mandatory rule/);
        // M7.17-AC-15: an index that is built in another way than the part says
        expect(await text(['do: create index ix_note on orders (note)'], { ha: true })).toMatch(/^The index is built with `concurrently`, whether the part says so or not/);
        expect(await text(['do: alter table orders add constraint uq_note unique (note)'], { ha: true })).toMatch(/^The index of a unique constraint is built first/);
        expect(await text(["do: alter table orders add constraint ck_note check (note <> '')"], { ha: true })).toMatch(/^A check or unique constraint takes an ACCESS EXCLUSIVE lock/);
        expect(await text(['do: create index ix_note on orders (note)'], {})).toMatch(/^Without `concurrently`, the index is built under a SHARE lock/);
        expect(await text(['do: create index ix_note on orders (note)', 'phase: finish'], { ha: true })).toMatch(/^Without `concurrently`/);
        expect(await text(RENAME, {})).toMatch(/^Changes only the catalog/);
        expect(await text(DROP, {})).toMatch(/^Takes an ACCESS EXCLUSIVE lock on the table for a moment/);
        // The plain drop in the phase finish does what the plain form does.
        expect(await text([...DROP, 'phase: finish'], { ha: true })).toMatch(/^Takes an ACCESS EXCLUSIVE lock on the table for a moment/);
    });
});

// M7.17-AC-16
describe('The notes of a build about parts that are generated in another form', () => {
    const SNIPPET = { '20260302-0900-a': [
        'parts:',
        '  - rename:', '      column-rename: { table: customer, from: mail, to: email }',
        '  - add:', '      do: alter table customer add column note text',
        '  - drop:', '      do: alter table customer drop column fax',
        '  - index:', '      do: create index ix_customer_note on customer (note)',
        '  - unique:', '      do: alter table customer add constraint uq_note unique (note)',
        '  - later:', '      do: create index ix_customer_later on customer (note)', '      phase: finish',
    ] };
    const notesOf = async (options: CompileOptions) => (await compileProject(await loadProject(projectWith(SNIPPET)), options)).notes;

    test('are one for each such part of the phase start, at the part, with the words that the editor shows', async () => {
        const notes = await notesOf({ ha: true });

        expect(notes.map(note => `${note.file}:${note.line}:${note.column}: ${note.message}`)).toEqual([
            `20260302-0900-a.migql.yaml:4:5: ${generatedInsteadText('column-rename')}`,
            `20260302-0900-a.migql.yaml:8:5: ${generatedInsteadText('drop-column')}`,
            `20260302-0900-a.migql.yaml:10:5: ${generatedInsteadText('create-index')}`,
            `20260302-0900-a.migql.yaml:12:5: ${generatedInsteadText('add-unique')}`,
        ]);
        expect(notes[0].text).toBe(`20260302-0900-a.migql.yaml, part "rename": ${generatedInsteadText('column-rename')}`);
    });

    test('are none without rolling upgrades, and none in a plan for a stopped application', async () => {
        expect(await notesOf({})).toEqual([]);
        expect(await notesOf({ ha: true, stopped: true })).toEqual([]);
    });
});
