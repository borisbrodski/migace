import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { type CompileOptions, compileProject, PlanError } from '../../generators/postgresql/plan.js';
import { nameBetweenThePhases } from '../../generators/postgresql/rename-in-phases.js';
import { generatedInsteadText } from '../../src/constructs/generated-instead.js';
import { loadProject } from '../../src/project.js';
import { ReleaseSet } from '../../src/releases/guard.js';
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

/** What the build says about the one part of a snippet and is no error. */
async function findingsOf(lines: string[], options: CompileOptions): Promise<string[]> {
    return (await compileProject(await loadProject(projectWith({ '20260302-0900-a': ['parts:', '  - p:', ...lines.map(line => `      ${line}`)] })), options)).findings.map(each => each.message);
}

// M7.40-AC-13: found by the tester on 1 January 2027. The statement keeps the type, so no comparison of two schemas sees it, and
// PostgreSQL writes the whole table again under a lock: a read of one row waited 661 ms with a million small books.
describe('A statement that changes a type with using, in a project with rolling upgrades', () => {
    const USING = ['do: alter table orders alter column note type varchar(200) using upper(note)'];
    const SAYS = 'the statement changes the type of orders.note with using, which counts as a change of the type whatever the type is afterwards: '
        + 'PostgreSQL writes the whole table again and lets nobody read or write it for that time. In a rolling upgrade the application runs during both phases. '
        + 'Change the values with update … batch, which works in portions and holds no such lock.';

    test('is an error of the build in the phase start and in the phase finish, and the message names update … batch', async () => {
        expect(await partOf(USING, { ha: true })).toEqual({ problems: [SAYS] });
        expect(await partOf([...USING, 'phase: finish'], { ha: true })).toEqual({ problems: [SAYS] });
    });

    test('is what it was without rolling upgrades, and in a snippet that no rolling upgrade runs', async () => {
        expect(await partOf(USING, {})).toMatchObject({ steps: [{ sql: 'alter table orders alter column note type varchar(200) using upper(note)' }] });
        expect(await partOf(USING, { ha: true, ranBeforeRolling: new Set(['UID1']) })).toMatchObject({ steps: [{ sql: 'alter table orders alter column note type varchar(200) using upper(note)' }] });
    });

    test('as native SQL of the phase start is a warning of the build, however it is spelled, and none in the phase finish or without rolling upgrades', async () => {
        const native = (sql: string) => ['native:', `  postgresql: ${sql}`];
        const warning = 'the statement changes the type of a column with using: PostgreSQL writes the whole table again and lets nobody read or write it for that time, '
            + 'while the application runs. Change the values with update … batch, which works in portions and holds no such lock.';

        expect(await findingsOf(native('alter table orders alter column note type varchar(200) using upper(note)'), { ha: true })).toEqual([warning]);
        expect(await findingsOf(native('ALTER TABLE orders ALTER note SET DATA TYPE text USING note::text'), { ha: true })).toHaveLength(1);
        expect(await findingsOf([...native('alter table orders alter column note type varchar(200) using upper(note)'), 'phase: finish'], { ha: true })).toEqual([]);
        expect(await findingsOf(native('alter table orders alter column note type varchar(200) using upper(note)'), {})).toEqual([]);
        expect(await findingsOf(native("update orders set note = 'type x using y'"), { ha: true })).toEqual([]);
    });
});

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
            { sql: 'create unique index concurrently uq_orders_note on orders (note, id)', outsideTransaction: true, cleanup: 'drop index if exists uq_orders_note', undo: 'drop index if exists uq_orders_note' },
            // M7.28-AC-01: each step says what takes it away again, for a part that starts again.
            { sql: 'alter table orders add constraint uq_orders_note unique using index uq_orders_note', outsideTransaction: false, undo: 'alter table orders drop constraint if exists uq_orders_note' },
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
            { sql: "alter table orders add column code varchar(10) not null default ''", outsideTransaction: false, undo: 'alter table orders drop column if exists code' },
            { sql: 'create unique index concurrently orders_code_key on orders (code)', outsideTransaction: true, cleanup: 'drop index if exists orders_code_key', undo: 'drop index if exists orders_code_key' },
            { sql: 'alter table orders add constraint orders_code_key unique using index orders_code_key', outsideTransaction: false, undo: 'alter table orders drop constraint if exists orders_code_key' },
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
            { sql: 'alter table orders add constraint mig_pk_orders check (note is not null and id is not null) not valid', outsideTransaction: false, undo: 'alter table orders drop constraint if exists mig_pk_orders' },
            { sql: 'alter table orders validate constraint mig_pk_orders', outsideTransaction: false },
            { sql: 'create unique index concurrently pk_orders on orders (note, id)', outsideTransaction: true, cleanup: 'drop index if exists pk_orders', undo: 'drop index if exists pk_orders' },
            { sql: 'alter table orders add constraint pk_orders primary key using index pk_orders', outsideTransaction: false, undo: 'alter table orders drop constraint if exists pk_orders' },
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
            'start: create trigger "~mig_sync_customer_mail" before insert or up',
            "start: execute format('alter table %s add constraint %I foreign key",
            'start, outside a transaction: update customer set email = mail where row(email)::record *<',
            "start: execute format('alter table %s validate constraint %I', 'cus",
            'start: alter table customer add constraint mig_sync_customer_mail_s',
            'start: alter table customer validate constraint mig_sync_customer_m',
            'start: alter table customer alter column email set not null;',
            'start: alter table customer drop constraint mig_sync_customer_mail_',
            // The phase finish begins with the copy of a foreign key that the old column got after the phase start, where it has one.
            "finish: execute format('alter table %s add constraint %I foreign key",
        ]);
    });

    // M7.21-AC-11
    const DESCRIBED = [
        ...RENAME,
        'new-column:',
        "  - alter table customer add column email varchar(255) not null default 'none' check (email <> '') unique",
        '  - create index ix_customer_mail on customer (email, name)',
        '  - alter table customer add constraint uq_customer_mail_name unique (name, email)',
        "  - alter table customer add constraint ck_customer_mail check (email like '%@%')",
        '  - postgresql: create unique index ix_customer_lower on customer (lower(email)) where email is not null',
    ];
    const described = async (options: CompileOptions, lines = DESCRIBED) => (await partOf(lines, options) as { steps: Array<{ sql: string, phase?: string, outsideTransaction: boolean, cleanup?: string }> }).steps;
    const meanwhile = (sql: string) => sql.replace(/mig_n_[0-9a-f]{8}_\w+/g, 'mig_n_…');

    test('with a description builds what the description says: the column with its type, then behind the trigger each index and constraint as a statement of its own, in the order of the list', async () => {
        const steps = await described({ ha: true });

        expect(steps[0].sql).toContain("execute format('alter table %s add column %I %s%s', 'customer'::regclass, 'email', 'varchar(255)', v_old.collation);");
        // Behind the trigger, the names of the list that the table has already: the phase finish reads them from the comment of the function.
        expect(steps[3].sql).toContain("execute format('comment on function %I() is %L', 'mig_sync_customer_mail',");
        expect(steps[3].sql).toContain("from unnest(array['customer_email_check', 'customer_email_key', 'ix_customer_mail', 'uq_customer_mail_name', 'ck_customer_mail', 'ix_customer_lower']::text[]) as n where (exists");
        const built = steps.slice(4, 12).map(step => ({
            ...step, sql: meanwhile(step.sql), ...(step.cleanup ? { cleanup: meanwhile(step.cleanup) } : {}), ...(step.undo ? { undo: meanwhile(step.undo) } : {}),
        }));
        expect(built).toEqual([
            // What the line of the column says: its check, and the word unique.
            { sql: "alter table customer add constraint mig_n_… check (email <> '') not valid", outsideTransaction: false },
            { sql: 'create unique index concurrently if not exists mig_n_… on customer (email)', outsideTransaction: true, cleanup: 'drop index if exists mig_n_…', undo: 'drop index if exists mig_n_…' },
            { sql: 'alter table customer add constraint mig_n_… unique using index mig_n_…', outsideTransaction: false, undo: 'alter table customer drop constraint if exists mig_n_…' },
            { sql: 'create index concurrently if not exists mig_n_… on customer (email, name)', outsideTransaction: true, cleanup: 'drop index if exists mig_n_…', undo: 'drop index if exists mig_n_…' },
            { sql: 'create unique index concurrently if not exists mig_n_… on customer (name, email)', outsideTransaction: true, cleanup: 'drop index if exists mig_n_…', undo: 'drop index if exists mig_n_…' },
            { sql: 'alter table customer add constraint mig_n_… unique using index mig_n_…', outsideTransaction: false, undo: 'alter table customer drop constraint if exists mig_n_…' },
            { sql: "alter table customer add constraint mig_n_… check (email like '%@%') not valid", outsideTransaction: false },
            { sql: 'create unique index concurrently if not exists mig_n_… on customer (lower(email)) where email is not null', outsideTransaction: true, cleanup: 'drop index if exists mig_n_…', undo: 'drop index if exists mig_n_…' },
        ]);
    });

    // M7.28-AC-01
    test('a rename in two phases that starts again takes its trigger, its function and its new column away, in that order: what was built on the column goes with it', async () => {
        const steps = await described({ ha: true });

        expect(steps.slice(0, 3).map(step => step.undo)).toEqual([
            'alter table customer drop column if exists email', 'drop function if exists mig_sync_customer_mail()', 'drop trigger if exists "~mig_sync_customer_mail" on customer',
        ]);
    });

    test('with a description: behind the copy the check constraints are validated, and the mandatory rule comes in the four steps that hold no strong lock for long', async () => {
        const steps = await described({ ha: true });

        expect(steps).toHaveLength(22);
        expect(firstOf(steps[13].sql)).toBe('update customer set email = mail where row(email)::record *<');
        expect(steps.slice(15, 21).map(step => meanwhile(step.sql))).toEqual([
            'alter table customer validate constraint mig_n_…',
            'alter table customer validate constraint mig_n_…',
            'alter table customer add constraint mig_sync_customer_mail_set check (email is not null) not valid',
            'alter table customer validate constraint mig_sync_customer_mail_set',
            'alter table customer alter column email set not null',
            'alter table customer drop constraint mig_sync_customer_mail_set',
        ]);
        expect(steps.map(step => step.phase ?? 'start')).toEqual([...Array.from({ length: 21 }, () => 'start'), 'finish']);
    });

    test('with a description: the phase finish sets the default that the description gives, and gives every index and constraint its name, unless a later part made it under that name', async () => {
        const steps = await described({ ha: true });
        const last = steps.at(-1)!.sql;
        const [check, index] = [/constraint (mig_n_\w+) check \(email <> ''\)/.exec(steps[4].sql)![1], /exists (mig_n_\w+)/.exec(steps[7].sql)![1]];

        expect(last).toContain("    alter table customer alter column email set default 'none';");
        expect(last).not.toContain('pg_attrdef');
        expect(last).toContain(`        alter index ${index} rename to ix_customer_mail;`);
        expect(last).toContain(`        drop index ${index};`);
        // M7.21-AC-15: what a later part dropped of the old column between the phases is not given to the new one.
        expect(last).toContain("    v_dropped := array(select n from unnest(coalesce(obj_description('mig_sync_customer_mail()'::regprocedure, 'pg_proc'), '{}')::text[]) as n where not (exists");
        expect(last).toContain("    if 'ix_customer_mail' = any(v_dropped) or to_regclass('ix_customer_mail') is not null then");
        expect(last).toContain("    if 'ck_customer_mail' = any(v_dropped) or exists (select 1 from pg_constraint c where c.conrelid = 'customer'::regclass and c.conname = 'ck_customer_mail') then");
        expect(last).toContain(`        alter table customer rename constraint ${check} to customer_email_check;`);
        expect(last).toContain(`        alter table customer drop constraint ${check};`);
        for (const name of ['customer_email_key', 'uq_customer_mail_name', 'ck_customer_mail', 'ix_customer_lower']) {
            expect(last).toMatch(new RegExp(`rename (constraint mig_n_\\w+ )?to ${name};`));
        }
    });

    test('with a description that gives no default and no mandatory rule: the default of the old column moves, and the new column may be empty', async () => {
        const steps = await described({ ha: true }, [...RENAME, 'new-column:', '  - alter table customer add column email varchar(255)']);

        expect(steps).toHaveLength(7);
        expect(steps.at(-1)!.sql).toContain('select pg_get_expr(d.adbin, d.adrelid) into v_default from pg_attrdef d');
        expect(steps.map(step => step.sql).join('\n')).not.toContain('set not null');
    });

    // M7.21-AC-14
    test('with a description that gives another type than the old column has: the first step stops and says that another type waits for a conversion', async () => {
        const [first] = await described({ ha: true });

        expect(first.sql).toContain("execute 'create type pg_temp.migace_described as (described varchar(255))';");
        expect(first.sql).toContain('if v_described <> v_old.type then');
        expect(first.sql).toContain("raise exception 'column-rename customer.mail to email: \"new-column\" gives the column the type %, and mail has the type %. "
            + 'A rename copies the values as they are. Give the new column the type of the old one, and change the type in a part of its own.\', v_described, v_old.type;');
    });

    // M7.21-AC-11
    test('reads nothing from schema/: a rename without a description builds the column and no index, whatever schema/ gives the new column', async () => {
        const schemaFolder = `${folderWith({ 'schema/100-tables.sql': [
            'create table customer (id bigint primary key, email text constraint uq_customer_mail unique, name text);',
            'create index ix_customer_mail on customer (email, name);',
        ].join('\n') })}/schema`;

        expect((await stepsOf({ ha: true, schemaFolder })).map(step => step.sql)).toEqual((await stepsOf({ ha: true })).map(step => step.sql));
        expect((await described({ ha: true, schemaFolder })).map(step => step.sql)).toEqual((await described({ ha: true })).map(step => step.sql));
    });

    // M7.21-AC-12
    test('without a description is marked in the plan, for the proof and an editor to look at the column before it: in two phases only, and not in a snippet that no rolling upgrade runs', async () => {
        const marked = async (lines: string[], options: CompileOptions) => (await partOf(lines, options) as { renameWithoutDescription?: unknown }).renameWithoutDescription;

        expect(await marked(RENAME, { ha: true })).toEqual({ table: 'customer', from: 'mail', to: 'email' });
        expect(await marked(DESCRIBED, { ha: true })).toBeUndefined();
        expect(await marked(RENAME, {})).toBeUndefined();
        expect(await marked(RENAME, { ha: true, stopped: true })).toBeUndefined();
        expect(await marked(RENAME, { ha: true, ranBeforeRolling: new Set(['UID7']) })).toEqual({ table: 'customer', from: 'mail', to: 'email' });
        expect(await marked(RENAME, { ha: true, ranBeforeRolling: new Set(['UID1']) })).toBeUndefined();
    });

    // M7.21-AC-13
    test('no longer stops at a column that a check constraint or a computed index uses: the author writes them into the description', async () => {
        const all = [...await stepsOf({ ha: true }), ...await described({ ha: true })].map(step => step.sql).join('\n');

        expect(all).not.toContain('By hand');
        expect(all).not.toContain('a check constraint uses the column');
        expect(all).toContain('the column is in the primary key of the table');
        expect(all).toContain('a foreign key of another table refers to the column');
        expect(all).toContain('the column is an identity column or one that the database computes');
    });

    // M7.17-AC-12
    test('warns about a unique index of the description that is "nulls not distinct": it is built while the column is empty, as a plain unique index', async () => {
        const lines = [...RENAME, 'new-column:', '  - alter table customer add column email text', '  - postgresql: create unique index ux_one_empty on customer (email) nulls not distinct'];
        const findingsOf = async (options: CompileOptions) =>
            (await compileProject(await loadProject(projectWith({ '20260302-0900-a': ['parts:', '  - p:', ...lines.map(line => `      ${line}`)] })), options)).findings.map(each => each.text);

        expect(await findingsOf({ ha: true })).toEqual([
            '20260302-0900-a.migql.yaml, part "p": the unique index ux_one_empty of "new-column" is nulls not distinct. The rename builds it for the new column while that column is empty, '
            + 'as a plain unique index: the option is lost. A part of the phase finish behind the rename can make the index again with it.',
        ]);
        expect((await described({ ha: true }, lines))[4].sql).toMatch(/^create unique index concurrently if not exists mig_n_\w+ on customer \(email\)$/);
    });

    test('refuses SQL of the database under "new-column" that is not one "create index" on the table of the rename', async () => {
        const problemsOf = async (native: string) => (await partOf([...RENAME, 'new-column:', '  - alter table customer add column email text', `  - postgresql: ${native}`], { ha: true }) as { problems: string[] }).problems;
        const WHAT = 'Under "new-column", SQL of the database is one "create index" on the table customer, such as one with an expression or a condition, '
            + 'or one "alter table customer add constraint <name> check (…)", which MigQL cannot write.';

        expect(await problemsOf('create index ix_book_email on book (lower(email))')).toEqual([`${WHAT} This one is on the table book.`]);
        expect(await problemsOf('alter table customer add constraint x exclude (email with =)')).toEqual([`${WHAT} This one is another statement.`]);
        expect(await problemsOf('create index ix_a on customer (lower(email)); create index ix_b on customer (upper(email))')).toEqual([`${WHAT} These are 2 statements.`]);
        expect(await problemsOf('create index on customer (')).toEqual([expect.stringMatching(/^Under "new-column", PostgreSQL cannot read the SQL of the database: syntax error/)]);
    });

    // The steps of a rename are code of MIG-Ace. What the author wrote into the description is held to the rules of a part.
    test('holds what the author wrote under "new-column" to the rule of every part: it calls the functions that come with PostgreSQL, and nothing else', async () => {
        const problemsOf = async (options: CompileOptions, ...items: string[]) => (await partOf([...RENAME, 'new-column:', '  - alter table customer add column email text', ...items], options) as { problems?: string[] }).problems;
        const CALLS = /^calls the function normalized, which PostgreSQL 18 does not have\. /;

        expect(await problemsOf({ ha: true }, '  - postgresql: create index ix_customer_email_lower on customer (lower(email))')).toBeUndefined();
        expect(await problemsOf({ ha: true }, '  - postgresql: create index ix_customer_email_normalized on customer (normalized(email))')).toEqual([expect.stringMatching(CALLS)]);
        expect(await problemsOf({}, '  - postgresql: create index ix_customer_email_normalized on customer (normalized(email))')).toEqual([expect.stringMatching(CALLS)]);
        // A check in MigQL is held to the functions of MigQL by its checks. One in the SQL of the database is held to the rule here.
        expect(await problemsOf({ ha: true }, '  - postgresql: alter table customer add constraint ck_customer_email check (normalized(email) = email)')).toEqual([expect.stringMatching(CALLS)]);
        expect(await problemsOf({ ha: true }, "  - postgresql: alter table customer add constraint ck_customer_email check (lower(email) = email)")).toBeUndefined();
    });

    test('carries the prefix of the ledger in the names between the phases, and quotes a name of the description that needs it', async () => {
        const steps = await described({ ha: true, ledgerPrefix: 'shop_' }, [...RENAME, 'new-column:', '  - alter table customer add column email text', '  - create index "Ix Mail" on customer (email)']);

        expect(steps[4].sql).toMatch(/^create index concurrently if not exists "shop_n_[0-9a-f]{8}_Ix Mail" on customer \(email\)$/);
        expect(steps.at(-1)!.sql).toMatch(/alter index "shop_n_[0-9a-f]{8}_Ix Mail" rename to "Ix Mail";/);
    });

    // M7.21-AC-09: the part says what the new column has, in every form of the rename.
    test('with a description and without rolling upgrades: the one statement, and a second one that leaves the column with what the description says and nothing else', async () => {
        const steps = await described({});

        expect(steps).toHaveLength(2);
        expect(steps[0]).toMatchObject({ sql: 'alter table customer rename column mail to email', outsideTransaction: false });
        // M7.28-AC-01: a rename that starts again gives the column its old name back first, where the rename was made.
        expect(steps[0].undo).toContain("and not exists (select 1 from pg_attribute a where a.attrelid = 'customer'::regclass and a.attname = 'mail' and a.attnum > 0 and not a.attisdropped) then\n"
            + '        alter table customer rename column email to mail;');
        expect(steps[1].sql).toContain("and c.conname <> all(array['customer_email_check', 'customer_email_key', 'uq_customer_mail_name', 'ck_customer_mail']::name[])");
        expect(steps[1].sql).toContain("and c.relname <> all(array['ix_customer_mail', 'ix_customer_lower']::name[])");
        expect(steps[1].sql).toContain("    if to_regclass('ix_customer_mail') is null then\n        create index ix_customer_mail on customer (email, name);\n    end if;");
        expect(steps[1].sql).toContain("        alter table customer add constraint ck_customer_mail check (email like '%@%');");
        expect(steps[1].sql).toContain("    alter table customer alter column email set default 'none';");
        expect(steps[1].sql).toContain('    alter table customer alter column email set not null;');
    });

    // The rows are checked behind the copy, under a lock that lets everybody write: at first the key only holds for new rows.
    test('adds a foreign key of the new column as one that is not valid yet, and validates it behind the copy', async () => {
        const steps = await stepsOf({ ha: true });

        expect(steps[3].sql).toContain("add constraint %I foreign key (%s)%s%s'");
        expect(steps[3].sql).toContain("then '' else ' not valid' end");
        expect(steps[5].sql).toContain("'alter table %s validate constraint %I'");
        expect(steps[4].sql).toContain('update customer set email = mail');
    });

    test('drops the old column in its step of the phase finish', async () => {
        expect((await stepsOf({ ha: true })).filter(step => step.phase === 'finish').map(step => /^\s*alter table customer drop column mail;$/m.test(step.sql))).toEqual([true]);
    });

    test('names the trigger and its function with the prefix of the ledger, and gives the trigger the two columns', async () => {
        const steps = await stepsOf({ ha: true, ledgerPrefix: 'shop_' });

        expect(steps[2].sql).toBe("create trigger \"~shop_sync_customer_mail\" before insert or update on customer for each row execute function shop_sync_customer_mail('mail', 'email')");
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

        // The sign before it lets the trigger fire last; the name of its function is the same without the sign.
        expect(one).toMatch(/^"~mig_sync_a_table_of_the_shop_with_a_name_that_\w*_[0-9a-f]{8}"$/);
        expect(one).toHaveLength(56 + 3);
        expect(two).not.toBe(one);
        // The names that are made from it stay below the 63 characters of PostgreSQL too.
        expect(`${one.slice(2, -1)}_set`.length).toBeLessThanOrEqual(63);
    });

    test('quotes names that need it, in the statements and in what it asks the catalog', async () => {
        const steps = (await partOf(['column-rename: { table: "Order", from: "Mail", to: "E mail" }'], { ha: true }) as { steps: Array<{ sql: string }> }).steps;

        expect(steps[2].sql).toBe(`create trigger "~mig_sync_Order_Mail" before insert or update on "Order" for each row execute function "mig_sync_Order_Mail"('Mail', 'E mail')`);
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

// M7.24-AC-02
describe('The name that an index or a constraint of a renamed column has between the two phases', () => {
    const bytes = (written: string) => Buffer.byteLength(written, 'utf8');

    test('can be read by a person: the prefix of MIG-Ace, a short digest of the wanted name, and the wanted name', () => {
        expect(nameBetweenThePhases('mig_', 'ix_book_title_lower')).toMatch(/^mig_n_[0-9a-f]{8}_ix_book_title_lower$/);
        expect(nameBetweenThePhases('shop_', 'ck_book_price')).toMatch(/^shop_n_[0-9a-f]{8}_ck_book_price$/);
        // The digest follows from the wanted name alone: the same on every computer, and in every release.
        expect(nameBetweenThePhases('mig_', 'ix_book_title_lower')).toBe('mig_n_e64bfa6c_ix_book_title_lower');
    });

    test('fits the 63 bytes that PostgreSQL takes of a name: the wanted name is shortened, and the digest still tells two long names apart', () => {
        const long = `ix_${'order_item_'.repeat(5)}title`;
        const [one, other] = [nameBetweenThePhases('mig_', `${long}_a`), nameBetweenThePhases('mig_', `${long}_b`)];

        expect(bytes(long)).toBe(63);
        expect(bytes(nameBetweenThePhases('mig_', long))).toBe(63);
        expect(nameBetweenThePhases('mig_', long).slice(15)).toBe(long.slice(0, 48));
        expect(one.slice(15)).toBe(other.slice(15));
        expect(one).not.toBe(other);
    });

    test('is counted in bytes, and never ends in the middle of a letter', () => {
        const name = nameBetweenThePhases('mig_', `ix_${'ü'.repeat(40)}`);

        expect(Buffer.byteLength(name, 'utf8')).toBeLessThanOrEqual(63);
        expect(name).toMatch(/^mig_n_[0-9a-f]{8}_ix_ü+$/);
        expect(bytes(name)).toBe(62);
    });
});

describe('A block of code that a rename sends as one statement', () => {
    test('has a delimiter that its code does not contain: a column whose name holds the usual one gets the next', async () => {
        const part = await partOf(['column-rename: { table: customer, from: "a$migace$b", to: email }'], { ha: true }) as { steps: Array<{ sql: string }> };

        const first = part.steps[0].sql;
        expect(first.startsWith('do $migace1$\n')).toBe(true);
        expect(first.endsWith('\n$migace1$')).toBe(true);
        expect(first).toContain('a$migace$b');
    });
});

// M7.39-AC-01: each rename keeps its two columns the same with a trigger of its own. PostgreSQL fires the triggers of a
// table in the order of their names, each once, and for a chain no order is right in both directions.
describe('Two renames of one column that one rolling upgrade takes', () => {
    const rename = (table: string, from: string, to: string) => ['parts:', '  - p:', `      column-rename: { table: ${table}, from: ${from}, to: ${to} }`];
    const CHAIN = { '20260302-0900-mail': rename('customer', 'mail', 'email'), '20260402-0900-address': rename('customer', 'email', 'address') };
    const LOSES = 'An installation that takes both renames in one rolling upgrade loses what the older version of the application writes: each rename keeps its two columns the same with a '
        + 'trigger of its own, and no order of the two triggers carries a value from mail to address and back. ';

    async function problemsOf(snippets: Record<string, string[]>, options: CompileOptions): Promise<string[]> {
        try {
            await compileProject(await loadProject(projectWith(snippets)), options);
            return [];
        } catch (error) {
            if (!(error instanceof PlanError)) {
                throw error;
            }
            return error.messages.map(each => each.text.replace(/:\d+:\d+: /, ': '));
        }
    }
    const released = (release: string, ...uids: string[]) => new ReleaseSet([{
        release, date: '2026-03-20', basedOn: [], changed: new Map(), snippets: new Map(uids.map(uid => [uid, { name: '20260302-0900-mail', parts: new Map() }])),
    }]);

    test('is an error of the build at the second rename, which names the first with its release and the way out: the HA baseline at that release', async () => {
        expect(await problemsOf(CHAIN, { ha: true, releases: released('1.1.0', 'UID1') })).toEqual([
            '20260402-0900-address.migql.yaml, part "p": the column customer.email that this part renames got its name in the snippet 20260302-0900-mail, part p, of the release 1.1.0, '
            + `as a rename of mail. ${LOSES}If no instance of a release before 1.1.0 runs any more, move the HA baseline there: mig ha-baseline 1.1.0.`,
        ]);
    });

    test('says for two renames that no release has to rename once', async () => {
        expect(await problemsOf(CHAIN, { ha: true })).toEqual([
            '20260402-0900-address.migql.yaml, part "p": the column customer.email that this part renames got its name in the snippet 20260302-0900-mail, part p, which no release has yet, '
            + `as a rename of mail. ${LOSES}Rename mail to address in one part.`,
        ]);
    });

    test('is none where no rolling upgrade runs the first rename: the HA baseline has it', async () => {
        expect(await problemsOf(CHAIN, { ha: true, ranBeforeRolling: new Set(['UID1']), releases: released('1.1.0', 'UID1') })).toEqual([]);
    });

    test.each([
        ['without rolling upgrades', {}],
        ['with the application stopped', { ha: true, stopped: true }],
    ])('is none %s: a rename is one statement there', async (_, options) => {
        expect(await problemsOf(CHAIN, options)).toEqual([]);
    });

    test.each([
        ['another table', { '20260302-0900-mail': rename('customer', 'mail', 'email'), '20260402-0900-address': rename('supplier', 'email', 'address') }],
        ['another column', { '20260302-0900-mail': rename('customer', 'mail', 'email'), '20260402-0900-address': rename('customer', 'street', 'address') }],
    ])('is none for two renames of %s', async (_, snippets) => {
        expect(await problemsOf(snippets, { ha: true })).toEqual([]);
    });

    test('names each link of a longer chain: every rename behind the first', async () => {
        const problems = await problemsOf({ ...CHAIN, '20260502-0900-contact': rename('customer', 'address', 'contact') }, { ha: true });

        expect(problems.map(problem => problem.slice(0, problem.indexOf(', which no release')))).toEqual([
            '20260402-0900-address.migql.yaml, part "p": the column customer.email that this part renames got its name in the snippet 20260302-0900-mail, part p',
            '20260502-0900-contact.migql.yaml, part "p": the column customer.address that this part renames got its name in the snippet 20260402-0900-address, part p',
        ]);
    });
});
