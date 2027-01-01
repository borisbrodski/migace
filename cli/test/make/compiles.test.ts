import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { compileProject, loadProject, PlanError } from '@openbrod/migace-migql';
import { afterEach, describe, expect, test } from 'vitest';
import type { Change } from '../../src/make/changes.js';
import { fileName, snippetText, stampsFor } from '../../src/make/files.js';
import { snippetsOf } from '../../src/make/order.js';
import { partsOf, type Questions } from '../../src/make/parts.js';
import { column, CUSTOMER, ID, model, table } from './models.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';

const MAIL = CUSTOMER.columns[2];
const SEQUENCE = { name: 'seq_orders', type: 'bigint', start: '1', increment: '50', min: '1', max: '9223372036854775807', cache: '1', cycle: false };
const VIEW = { name: 'mv_sales', columns: [], definition: ' SELECT count(*) AS sold\n   FROM customer;', indexes: [{ name: 'ix_mv_sales', unique: true, method: 'btree', columns: ['sold'] }] };
const DOMAIN = { name: 'positive', type: 'integer', nullable: false, default: '1', checks: [{ name: 'positive_check', expression: '(VALUE > 0)' }] };
const REVIEW = table('review', [ID, column('book_id', 'bigint', undefined, { nullable: false }), column('stars', 'integer', undefined, { nullable: false }),
    column('token', 'uuid', undefined, { default: 'gen_random_uuid()' }), column('state', 'character varying', '10', { default: "'NEW'::character varying" })], {
    primaryKey: { name: 'review_pkey', columns: ['id'] },
    uniques: [{ name: 'uq_review_book', columns: ['book_id', 'id'] }],
    checks: [{ name: 'review_stars_check', expression: '((stars >= 1) AND (stars <= 5))' }, { name: 'review_state_check', expression: "((state)::text = ANY ((ARRAY['NEW'::character varying, 'OLD'::character varying])::text[]))" }],
    foreignKeys: [
        { name: 'fk_review_book', columns: ['book_id'], target: 'book', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'cascade' },
        { name: 'fk_review_book_2', columns: ['book_id', 'id'], target: 'book', targetColumns: ['id', 'x'], onUpdate: 'cascade', onDelete: 'no action' },
    ],
    indexes: [{ name: 'ix_review_book', unique: false, method: 'btree', columns: ['book_id'] }, { name: 'ix_review_lower', unique: false, method: 'btree', columns: ['lower((state)::text)'], condition: '(stars > 3)' }],
});

/** One change of every kind that mig make turns into parts. */
const EVERY_KIND: Change[] = [
    { kind: 'create-table', table: REVIEW },
    { kind: 'drop-table', table: 'old_report', references: [], frees: [] },
    { kind: 'rename-table', from: 'customer', to: 'client', undecided: false },
    { kind: 'add-column', table: 'customer', column: column('loyalty_level', 'character varying', '10', { nullable: false }) },
    { kind: 'add-column', table: 'customer', column: column('since', 'date', undefined, { default: "'2026-01-01'::date" }) },
    { kind: 'add-column', table: 'customer', column: column('small', 'smallint', undefined, { nullable: false }) },
    { kind: 'drop-column', table: 'customer', column: 'fax' },
    { kind: 'rename-column', table: 'customer', from: 'mail', to: 'email', undecided: false },
    { kind: 'add-column', table: 'customer', column: column('where', 'integer', undefined, { nullable: false, comment: 'A key word as a name' }) },
    { kind: 'add-column', table: 'customer', column: column('no', 'bigint', undefined, { nullable: false, identity: 'always' }) },
    { kind: 'change-identity', table: 'customer', column: 'id', to: 'by default' },
    { kind: 'change-type', table: 'customer', column: 'mail', from: MAIL, to: { ...MAIL, typeDetails: '500' }, wider: true },
    { kind: 'change-type', table: 'customer', column: 'name', from: MAIL, to: column('name', 'integer'), wider: false },
    { kind: 'change-type', table: 'customer', column: 'note', from: MAIL, to: column('note', 'jsonb'), wider: false },
    { kind: 'set-not-null', table: 'customer', column: { ...MAIL, nullable: false } },
    { kind: 'drop-not-null', table: 'customer', column: 'name' },
    { kind: 'set-default', table: 'customer', column: 'name', default: "'x'::character varying" },
    { kind: 'set-default', table: 'customer', column: 'id', default: "nextval('seq_orders'::regclass)" },
    { kind: 'drop-default', table: 'customer', column: 'name' },
    { kind: 'set-comment', table: 'customer', column: 'mail', comment: "The customer's mail: where the invoice goes" },
    { kind: 'set-comment', table: 'customer' },
    { kind: 'add-primary-key', table: 'customer', constraint: { name: 'customer_pkey', columns: ['id'] } },
    { kind: 'add-unique', table: 'customer', constraint: { name: 'uq_customer_mail', columns: ['mail'] } },
    { kind: 'add-foreign-key', table: 'customer', foreignKey: { name: 'fk_customer_book', columns: ['id'], target: 'book', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'set null' } },
    { kind: 'add-check', table: 'customer', check: { name: 'ck_customer_name', expression: "(length((name)::text) > 0)" } },
    { kind: 'drop-primary-key', table: 'customer', constraint: 'customer_pkey' },
    { kind: 'drop-unique', table: 'customer', constraint: 'uq_customer_mail' },
    { kind: 'drop-foreign-key', table: 'customer', constraint: 'fk_customer_book', references: 'book' },
    { kind: 'drop-check', table: 'customer', constraint: 'ck_customer_name' },
    { kind: 'rename-constraint', table: 'customer', from: 'ck_a', to: 'ck_b' },
    { kind: 'add-index', table: 'customer', index: { name: 'ix_customer_mail', unique: false, method: 'btree', columns: ['mail'] } },
    { kind: 'add-index', table: 'customer', index: { name: 'ix_customer_lower', unique: true, method: 'btree', columns: ['lower((mail)::text)'] } },
    { kind: 'drop-index', table: 'customer', index: 'ix_customer_mail' },
    { kind: 'rename-index', table: 'customer', from: 'ix_a', to: 'ix_b' },
    { kind: 'create-sequence', sequence: SEQUENCE },
    { kind: 'change-sequence', from: SEQUENCE, to: { ...SEQUENCE, increment: '1' } },
    { kind: 'drop-sequence', name: 'seq_old' },
    { kind: 'create-enum', enum: { name: 'order_state', labels: ['new', "it's"] } },
    { kind: 'change-enum', from: { name: 'order_state', labels: ['new'] }, to: { name: 'order_state', labels: ['new', 'paid'] } },
    { kind: 'drop-enum', name: 'old_state' },
    { kind: 'create-domain', domain: DOMAIN },
    { kind: 'change-domain', from: DOMAIN, to: { ...DOMAIN, type: 'bigint' }, used: false },
    { kind: 'change-domain', from: DOMAIN, to: { ...DOMAIN, nullable: true, default: '2', checks: [] }, used: true },
    { kind: 'drop-domain', name: 'old_domain' },
    { kind: 'create-materialized-view', view: VIEW },
    { kind: 'drop-materialized-view', name: 'mv_old' },
];

/** Every question answered: a value, a rename, a removal and a conversion. */
const ANSWERED: Questions = {
    valueForRows: async () => "'BRONZE'",
    isRename: async () => true,
    confirmRemoval: async () => true,
    conversion: async (_, columnName) => (columnName === 'note' ? 'to_jsonb(note)' : ''),
    valueForCheck: async () => undefined,
};
const NOBODY: Questions = { valueForRows: async () => undefined, isRename: async () => undefined, confirmRemoval: async () => false, conversion: async () => undefined, valueForCheck: async () => undefined };
/** The changes that only an author can finish: a rename that nobody decided, another expression of a computed column, a domain in use with another type. */
const UNDECIDED: Change[] = [
    { kind: 'rename-table', from: 'shop', to: 'store', undecided: true },
    { kind: 'rename-column', table: 'book', from: 'title', to: 'name', undecided: true },
    { kind: 'change-generated', table: 'book', column: column('shout', 'text', undefined, { generated: 'upper(title)' }) },
    { kind: 'change-domain', from: DOMAIN, to: { ...DOMAIN, type: 'bigint' }, used: true },
];

const folders: string[] = [];
afterEach(() => folders.splice(0).forEach(folder => rmSync(folder, { recursive: true, force: true })));

/** The snippets of the changes, written into a new folder and loaded as mig compile loads them. */
async function written(questions: Questions, options: { single?: boolean }, changes = EVERY_KIND) {
    const folder = temporaryFolder('migace-make-');
    folders.push(folder);
    mkdirSync(path.join(folder, 'migrations'));
    const snippets = snippetsOf(await partsOf(changes, questions, model([CUSTOMER])), options);
    const stamps = stampsFor(new Date(2026, 11, 6, 9, 0), [], snippets.length);
    snippets.forEach((snippet, index) => {
        const migration = `${stamps[index]}-${snippet.name}`;
        writeFileSync(path.join(folder, 'migrations', fileName(stamps[index], snippet.name)), snippetText(snippet, migration, `UID${index}`));
    });
    return loadProject(path.join(folder, 'migrations'));
}

// M6.1-AC-17, M6.1-AC-22
describe('The snippets that mig make writes', () => {
    test('for every kind of change, all answered, pass the checks of MigQL and of native parts and compile', async () => {
        for (const single of [true, false]) {
            const project = await written(ANSWERED, { single });

            expect(project.problems.map(problem => `${problem.file}:${problem.line}: ${problem.message}`)).toEqual([]);
            await expect(compileProject(project)).resolves.toBeDefined();
        }
    });

    // M6.3-AC-12
    test('with values in their test data entries compile, whatever characters a text has, on one line and in the block form', async () => {
        const folder = temporaryFolder('migace-make-');
        folders.push(folder);
        mkdirSync(path.join(folder, 'migrations'));
        const [snippet] = snippetsOf(await partsOf([{ kind: 'add-column', table: 'customer', column: column('Note', 'text') }], ANSWERED, model([CUSTOMER])), {});
        const tricky = `'It''s: a # "test", {yes} [no] | > - \\ ünï'`;
        const entries = [
            { table: 'customer', fill: 'all' as const, row: [['Note', tricky], ['name', "'Ada: {a}, [b] ''c'' \"d\"'"]] as Array<[string, string]> },
            { table: 'customer', fill: 'all' as const, row: [['name', `'Bo: {a}, [b] ''c'' "d"'`], ['id', '3']] as Array<[string, string]> },
            { table: 'customer', fill: 'required' as const, row: [['Note', `'${'long '.repeat(40)}${tricky.slice(1)}`], ['id', '-7'], ['mail', "'2026-01-02'"]] as Array<[string, string]> },
        ];
        writeFileSync(path.join(folder, 'migrations', fileName('20261206-0900', snippet.name)), snippetText({ ...snippet, entries }, `20261206-0900-${snippet.name}`, 'UID'));

        const project = await loadProject(path.join(folder, 'migrations'));

        expect(project.problems.map(problem => `${problem.file}:${problem.line}: ${problem.message}`)).toEqual([]);
        const { plan } = await compileProject(project);
        expect(plan.snippets[0].testData?.map(row => row.values)).toEqual([
            { Note: { sql: expect.stringContaining('ünï') }, name: { sql: `'Ada: {a}, [b] ''c'' "d"'` } },
            { name: { sql: `'Bo: {a}, [b] ''c'' "d"'` }, id: { sql: '3' } },
            { Note: { sql: expect.stringContaining('long long') }, id: { sql: '-7' }, mail: { sql: "'2026-01-02'" } },
        ]);
    });

    // M7.41-AC-13: found by the tester on 1 January 2027. A name with a brace, a comma and a number sign stood in a flow map of YAML
    // as mig make wrote it, and the snippet had errors that led elsewhere. MigQL has no objection to such a name.
    test('for names with the signs of YAML in them load and compile: a brace, a comma, a number sign, a colon and a bracket, in every place where a name stands', async () => {
        const odd = table('{shelf, #1}', [{ ...ID, name: '[id]: #' }, column('a, b', 'bigint'), column('note: {x}', 'text')], {
            primaryKey: { name: '{pk, #1}', columns: ['[id]: #'] },
            uniques: [{ name: 'uq: {a, b}', columns: ['a, b', '[id]: #'] }],
            foreignKeys: [{ name: '{fk_book, #1}', columns: ['a, b'], target: 'book', targetColumns: ['id'], onUpdate: 'no action', onDelete: 'cascade' }],
            checks: [{ name: '#check', expression: '("a, b" > 0)' }],
            indexes: [{ name: 'ix, #1', unique: false, method: 'btree', columns: ['"a, b"'] }],
        });
        const changes: Change[] = [
            { kind: 'create-table', table: odd },
            { kind: 'add-foreign-key', table: 'customer', foreignKey: { name: '{fk, #2}', columns: ['id'], target: '{shelf, #1}', targetColumns: ['[id]: #'], onUpdate: 'no action', onDelete: 'no action' } },
            { kind: 'add-check', table: 'customer', check: { name: '{ck, #3}', expression: '(id > 0)' } },
            { kind: 'add-unique', table: 'customer', constraint: { name: 'uq, #4', columns: ['id'] } },
            { kind: 'add-index', table: 'customer', index: { name: '{ix: #5}', unique: false, method: 'btree', columns: ['id'] } },
            { kind: 'rename-column', table: 'customer', from: 'mail', to: '{e, mail}: #', undecided: false },
            { kind: 'drop-check', table: 'customer', constraint: '{old, #6}' },
        ];

        for (const single of [true, false]) {
            const project = await written(ANSWERED, { single }, changes);

            expect(project.problems.map(problem => `${problem.file}:${problem.line}: ${problem.message}`)).toEqual([]);
            await expect(compileProject(project)).resolves.toBeDefined();
        }
    });

    test('with the questions unanswered, load without a problem and fail to compile only on their todo parts', async () => {
        const reordered: Change = { kind: 'change-enum', from: { name: 'pay_state', labels: ['a', 'b'] }, to: { name: 'pay_state', labels: ['b', 'a'] } };
        const project = await written(NOBODY, { single: true }, [...EVERY_KIND, reordered, ...UNDECIDED]);

        expect(project.problems).toEqual([]);
        const failure = await compileProject(project).catch((error: unknown) => error);
        expect(failure).toBeInstanceOf(PlanError);
        const messages = (failure as PlanError).messages.map(message => message.message);
        expect(messages.length).toBe(13);
        expect(messages.filter(message => !message.startsWith('a todo is left: '))).toEqual([]);
    });
});
