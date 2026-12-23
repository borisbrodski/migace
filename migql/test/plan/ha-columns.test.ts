import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { type CompileOptions, compileProject, PlanError } from '../../generators/postgresql/plan.js';
import { loadProject } from '../../src/project.js';
import { projectWith } from './project-folder.js';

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

const RENAME = ['column-rename: { table: customer, from: mail, to: email }'];

// M7.12-AC-05, M7.12-AC-06, M7.12-AC-08
describe('column-rename in a project with rolling upgrades', () => {
    const stepsOf = async (options: CompileOptions) => (await partOf(RENAME, options) as { steps: Array<{ sql: string, phase?: string, outsideTransaction: boolean, columns?: string[] }> }).steps;

    test('is one part: at start the new column, the trigger that keeps both the same, the copy, the mandatory rule, the indexes and constraints; at finish the old column goes', async () => {
        const steps = await stepsOf({ ha: true });

        expect(steps.map(step => `${step.phase ?? 'start'}${step.outsideTransaction ? ', outside a transaction' : ''}: ${step.sql.split('\n').find(line => /^\s*(execute format\('alter table %s add column|create |update |.*add constraint|.*validate constraint|.*set not null|.*drop constraint|.*drop column|\s+for v_each in select c\.conname)/.test(line))?.trim().slice(0, 60)}`)).toEqual([
            "start: execute format('alter table %s add column %I %s%s', 'custome",
            'start: create function mig_sync_customer_mail() returns trigger lan',
            'start: create trigger mig_sync_customer_mail before insert or updat',
            'start, outside a transaction: update customer set email = mail',
            'start: alter table customer add constraint mig_sync_customer_mail_s',
            'start: alter table customer validate constraint mig_sync_customer_m',
            'start: alter table customer alter column email set not null;',
            'start: alter table customer drop constraint mig_sync_customer_mail_',
            "start: for v_each in select c.conname, c.contype, c.conkey, pg_get_",
            'finish: alter table customer drop column mail;',
        ]);
    });

    test('names the trigger and its function with the prefix of the ledger, and gives the trigger the two columns', async () => {
        const steps = await stepsOf({ ha: true, ledgerPrefix: 'shop_' });

        expect(steps[2].sql).toBe("create trigger shop_sync_customer_mail before insert or update on customer for each row execute function shop_sync_customer_mail('mail', 'email')");
        expect(steps[1].sql).toContain('create function shop_sync_customer_mail() returns trigger');
    });

    test('drops the views that still use the old column only with its last step', async () => {
        const steps = await stepsOf({ ha: true });

        expect(steps.map(step => step.columns)).toEqual([...Array.from({ length: 9 }, () => undefined), ['customer.mail']]);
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
        expect(steps[3].sql).toContain('update "Order" set "E mail" = "Mail"');
    });
});

// M7.12-AC-05, M7.12-AC-07
describe('The text for administrators of an action in two phases', () => {
    test('says what each phase does, where the action is generated in two phases, and is the text of the plain form otherwise', async () => {
        const text = async (lines: string[], options: CompileOptions) => (await partOf(lines, options) as { administratorText: string }).administratorText;

        expect(await text(RENAME, { ha: true })).toMatch(/^In the phase start the table gets the column a second time under the new name/);
        expect(await text(DROP, { ha: true })).toMatch(/^In the phase start the column only loses its mandatory rule/);
        expect(await text(RENAME, {})).toMatch(/^Changes only the catalog/);
        expect(await text(DROP, {})).toMatch(/^Takes an ACCESS EXCLUSIVE lock on the table for a moment/);
        // The plain drop in the phase finish does what the plain form does.
        expect(await text([...DROP, 'phase: finish'], { ha: true })).toMatch(/^Takes an ACCESS EXCLUSIVE lock on the table for a moment/);
    });
});

