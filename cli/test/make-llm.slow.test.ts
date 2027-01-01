import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGLITE } from '@openbrod/migace-postgresql';
import { describe, expect, test } from 'vitest';
import { parse, stringify } from 'yaml';
import { makeCommand } from '../src/make-command.js';
import { COMMANDS } from '../src/main.js';
import { unreleasedBookshop, mig, temporaryFolder, withoutDocs } from './support.js';

const ANSWERS = fileURLToPath(new URL('./llm/make-answers.yaml', import.meta.url));
let uids = 0;
const MAKE = makeCommand(PGLITE, { now: () => new Date(2026, 11, 6, 9, 5), uid: () => `01LLMTEST${String(++uids).padStart(4, '0')}` });
const WITH_MAKE = [...COMMANDS.filter(command => command.name !== 'make'), MAKE];
const LOYALTY = '  loyalty_level varchar(10)   not null,\n';

/** A copy of the bookshop with a new column of customer, given as its line in schema/. */
function withColumn(line: string): string {
    const folder = unreleasedBookshop();
    const file = path.join(folder, 'schema', '101-generated.sql');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(LOYALTY, `${LOYALTY}${line}\n`));
    return folder;
}

const make = (folder: string, args: string[], env: Record<string, string> = { MIGACE_LLM_ENDPOINT: `file:${ANSWERS}` }, answers?: string[]) =>
    mig(['make', ...args], { cwd: folder, commands: WITH_MAKE, env: { NO_COLOR: '1', ...env }, ...(answers ? { answers } : {}) });

const written = (folder: string) => Object.fromEntries(fs.readdirSync(path.join(folder, 'migrations')).filter(file => file.startsWith('20261206'))
    .map(file => [file, fs.readFileSync(path.join(folder, 'migrations', file), 'utf8')]));

/** A snippet without the names of its snippet and parts, without docs, without its uid and without the values of its test data: the statements and the entries. */
const statementsOnly = (text: string) => withoutDocs(text).split('\n').filter(line => !line.startsWith('migration: ') && !line.startsWith('    row: '))
    .map(line => line.replace(/^ {2}- [a-z0-9-]+:$/, '  - part:')).join('\n');

const testData = (text: string) => text.slice(text.indexOf('testdata:'));

/** The warnings of the command itself, without the findings of the compiler about the bookshop. */
const warnings = (stderr: string) => stderr.split('\n').filter(line => line.startsWith('warning: ')).join('\n');

// M6.2-AC-01, M6.2-AC-11, M6.2-AC-12, M6.2-AC-13: the fake answers from cli/test/llm/make-answers.yaml.
describe('mig make with an LLM that answers right', () => {
    test('writes the snippets of the answer, with the statements, test data and check of M6.1, and shows their doc lines', async () => {
        const folder = withColumn('  phone         varchar(30),');
        const { code, stdout, stderr } = await make(folder, []);

        expect(stderr).not.toContain('warning: the answer of the LLM');
        expect(Object.keys(written(folder))).toEqual(['20261206-0905-customer-phone.migql.yaml']);
        const text = written(folder)['20261206-0905-customer-phone.migql.yaml'];
        expect(text).toContain('doc: Customers can leave a phone number\n');
        expect(text).toContain('  - add-phone:\n      doc: Adds the empty column phone to customer. A short ACCESS EXCLUSIVE lock; the table is not read or rewritten.\n');
        expect(stdout).toContain('Wrote 1 snippet:\n  migrations/20261206-0905-customer-phone.migql.yaml\n    "Customers can leave a phone number"\n    + add-phone\n');
        expect(stdout).not.toContain('Tip:');
        expect(stdout).toMatch(/check +the new snippets reach schema\/ +ok/);
        expect(code).toBe(0);

        const plain = withColumn('  phone         varchar(30),');
        expect((await make(plain, ['--no-llm'])).code).toBe(0);
        expect(statementsOnly(text)).toBe(statementsOnly(written(plain)['20261206-0905-customer.migql.yaml']));
        expect((await mig(['test'], { cwd: folder })).code).toBe(0);
    }, 300_000);

    // M6.5-AC-24
    test('writes the doc of the LLM as it is, whatever the setting make.doc says', async () => {
        const short = withColumn('  phone         varchar(30),');
        const full = withColumn('  phone         varchar(30),');

        await make(short, ['--doc', 'short']);
        await make(full, ['--doc', 'full']);

        const text = written(full)['20261206-0905-customer-phone.migql.yaml'];
        expect(text).toContain('  - add-phone:\n      doc: Adds the empty column phone to customer. A short ACCESS EXCLUSIVE lock; the table is not read or rewritten.\n');
        expect(text.replace(/^uid: .*$/m, '')).toBe(written(short)['20261206-0905-customer-phone.migql.yaml'].replace(/^uid: .*$/m, ''));
    }, 300_000);
});

// M6.3-AC-09, M6.3-AC-12, M6.3-AC-15: the question for the test data comes after the question for the names.
describe('mig make with an LLM that gives values for the test data', () => {
    test('writes them into the entries, says how many rows have them, and mig test passes', async () => {
        const folder = withColumn('  phone         varchar(30),');
        const { code, stdout, stderr } = await make(folder, []);

        expect(warnings(stderr)).toBe('');
        expect(testData(written(folder)['20261206-0905-customer-phone.migql.yaml'])).toBe([
            'testdata:',
            '  - table: customer',
            '    fill: all',
            "    row: { name: 'Ada Lindqvist', email: 'ada.lindqvist@example.org', created_at: '2026-02-14 10:30:00', loyalty_level: 'SILVER', phone: '+46 70 555 01 42' }",
            '  - table: customer',
            '    fill: required',
            "    row: { name: 'Tom Okafor', created_at: '2026-03-01 08:05:00', loyalty_level: 'BRONZE' }",
            '',
        ].join('\n'));
        expect(stdout).toContain('\nTest data: values of the LLM in 2 of 2 rows, 8 of 8 values.\n');
        expect(code).toBe(0);
        const proof = await mig(['test'], { cwd: folder });
        expect(proof.stdout.split('\n').filter(line => /FAILED|✗/.test(line))).toEqual([]);
        expect(proof.code).toBe(0);
    }, 300_000);

    // M6.3-AC-13, M6.3-AC-16, M6.4-AC-09
    test('tries every row: a value that a check refuses is replaced by one that the check allows; a key that is no column is left out and counted', async () => {
        const folder = unreleasedBookshop();
        const file = path.join(folder, 'schema', '101-generated.sql');
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('  review_text varchar(2000),\n', '  review_text varchar(2000),\n  headline    varchar(80),\n'));
        const { code, stdout, stderr } = await make(folder, []);

        expect(warnings(stderr)).toBe('');
        expect(testData(written(folder)['20261206-0905-review-headline.migql.yaml'])).toBe([
            'testdata:',
            '  - table: review',
            '    fill: all',
            "    row: { stars: 1, review_text: 'Could not stop reading. The ending stays with you.', headline: 'A book for long evenings', created_at: '2026-04-01 21:10:00' }",
            '  - table: review',
            '    fill: required',
            "    row: { stars: 4, created_at: '2026-04-02 19:20:00' }",
            '',
        ].join('\n'));
        expect(stdout).toContain('\nTest data: values of the LLM in 2 of 2 rows, 5 of 6 values; 1 value of its answer left out.\n');
        expect(code).toBe(0);
        expect((await mig(['test'], { cwd: folder })).code).toBe(0);
    }, 300_000);
});

// M6.3-AC-15: the copy of the bookshop of M6.1-AC-37.
describe('mig make with an LLM on the bookshop without the snippet order-status', () => {
    test('writes realistic rows for the new table and for orders; with the statuses that only the author knows, mig test passes', async () => {
        const folder = unreleasedBookshop();
        const migrations = path.join(folder, 'migrations');
        fs.rmSync(path.join(migrations, '20260518-1000-order-status.migql.yaml'));
        fs.rmSync(path.join(migrations, '20260622-0900-repair-order-status.migql.yaml'));

        const { stdout, stderr } = await mig(['make', 'order-status'], { cwd: folder, commands: WITH_MAKE, answers: ['5'], env: { NO_COLOR: '1', MIGACE_LLM_ENDPOINT: `file:${ANSWERS}` } });

        expect(warnings(stderr)).toBe('');
        const file = path.join(migrations, '20261206-0905-order-status.migql.yaml');
        expect(testData(fs.readFileSync(file, 'utf8'))).toBe([
            'testdata:',
            '  - table: order_status',
            '    fill: all',
            "    row: { code: 'RETURNED', label: 'Returned to the shop' }",
            '  - table: order_status',
            '    fill: required',
            "    row: { code: 'ON_HOLD', label: 'On hold' }",
            '  - table: orders',
            '    fill: all',
            "    row: { status: 'PAID', created_at: '2026-05-20 14:12:00', total_cents: 2980, ship_by: '2026-05-27' }",
            '  - table: orders',
            '    fill: required',
            "    row: { status: 'OPEN', created_at: '2026-05-21 09:03:00', total_cents: 990 }",
            '',
        ].join('\n'));
        expect(stdout).toContain('\nTest data: values of the LLM in 4 of 4 rows, 11 of 11 values.\n');

        const statuses = ["{ id: 1, code: 'OPEN', label: 'Open' }", "{ id: 2, code: 'PAID', label: 'Paid' }", "{ id: 3, code: 'SHIPPED', label: 'Shipped' }",
            "{ id: 4, code: 'CANCELLED', label: 'Cancelled' }", "{ id: 5, code: 'UNKNOWN', label: 'Unknown' }"];
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('  - add-status-id:',
            `  - add-statuses:\n      insert:\n        into: order_status\n        rows:\n${statuses.map(row => `          - ${row}\n`).join('')}\n  - add-status-id:`));
        const proof = await mig(['test'], { cwd: folder });
        expect(proof.stdout.split('\n').filter(line => /FAILED|✗/.test(line))).toEqual([]);
        expect(proof.code).toBe(0);
    }, 300_000);
});

// M6.3-AC-04
describe('The questions of mig make to an LLM', () => {
    /** The entry that the fake asks for when it has no answer: the question as it was asked. */
    const refused = (stderr: string) => (parse(/Add this entry and write its answer:\n([\s\S]*?)\. The (?:snippets|test data)/.exec(stderr)![1]) as Array<{ system: string, question: string }>)[0];

    const NAMES = JSON.stringify({ snippets: [{ name: 'customer-nickname', doc: 'Customers get a nickname', parts: [
        { id: 'p1', name: 'add-nickname', doc: 'Adds the column nickname to customer.' },
        { id: 'p2', name: 'fill-nickname', doc: 'Fills the column nickname of customer.' },
        { id: 'p3', name: 'nickname-not-null', doc: 'Makes the column nickname of customer mandatory.' },
    ] }] });

    /** mig make for a new mandatory column of customer, with a fake that answers from the file. */
    async function nickname(answers: string, args: string[], typed?: string[]) {
        const folder = withColumn('  nickname      varchar(30)   not null,');
        return { folder, ...await make(folder, args, { MIGACE_LLM_ENDPOINT: `file:${answers}` }, typed) };
    }

    /** A file of answers with the names for the three parts of the new column. */
    async function withNames(): Promise<{ answers: string, naming: { system: string, question: string } }> {
        const answers = path.join(temporaryFolder(), 'answers.yaml');
        fs.writeFileSync(answers, '[]\n');
        const naming = refused((await nickname(answers, ['--batch'])).stderr);
        fs.writeFileSync(answers, stringify([{ ...naming, answer: NAMES }]));
        return { answers, naming };
    }

    test('hold no row of the baseline and no value that the author gave', async () => {
        const { answers, naming } = await withNames();
        const second = await nickname(answers, [], ["'ZANZIBAR'"]);
        const values = refused(second.stderr);

        expect(written(second.folder)['20261206-0905-customer-nickname.migql.yaml']).toContain("update customer set nickname = 'ZANZIBAR'");
        expect(naming.question).toContain('p2: fill\n  table: customer\n  objects: customer, nickname\n');
        expect(values.question).toContain('e1: a row of customer with a value in every column (fill: all)\n');
        // With names that cannot be used, the snippets keep the descriptions of MIG-Ace, which may name a value: they stay out of the context.
        fs.writeFileSync(answers, stringify([{ ...naming, answer: 'No names today.' }]));
        const third = await nickname(answers, [], ["'ZANZIBAR'"]);
        const unnamed = refused(third.stderr);

        expect(values.question).toContain('The snippets that are being written:\n- Customers get a nickname\n');
        expect(unnamed.question).not.toContain('The snippets that are being written:');
        for (const question of [naming.question, values.question, unnamed.question]) {
            expect(question).not.toMatch(/ZANZIBAR|Maria|Harbour Books|The Trial|Middlemarch|example\.org/);
        }
    }, 300_000);

    // M6.3-AC-09, M6.3-AC-12
    test('ask for the test data of a snippet only when an entry of it needs a value; an entry that the answer leaves out stays as it is', async () => {
        const answers = path.join(temporaryFolder(), 'answers.yaml');
        const run = async () => {
            const folder = withColumn('  phone         varchar(30),');
            fs.appendFileSync(path.join(folder, 'schema', '102-indexes.sql'), 'create index ix_orders_created on orders (created_at);\n');
            return { folder, ...await make(folder, [], { MIGACE_LLM_ENDPOINT: `file:${answers}` }) };
        };
        fs.writeFileSync(answers, '[]\n');
        const naming = refused((await run()).stderr);
        const names = JSON.stringify({ snippets: [
            { name: 'customer-phone', doc: 'Customers can leave a phone number', parts: [{ id: 'p1', name: 'add-phone', doc: 'Adds the column phone to customer.' }] },
            { name: 'orders-by-date', doc: 'Orders are found by their date', parts: [{ id: 'p2', name: 'add-index', doc: 'Adds the index ix_orders_created on orders.' }] },
        ] });
        fs.writeFileSync(answers, stringify([{ ...naming, answer: names }]));
        const values = refused((await run()).stderr);
        fs.writeFileSync(answers, stringify([{ ...naming, answer: names }, { ...values, answer: '{"e1": {"name": "Ada Lindqvist", "phone": "+46 70 555 01 42"}}' }]));

        const { folder, stdout, stderr } = await run();

        expect(values.question).not.toContain('a row of orders');
        expect(warnings(stderr)).toBe('');
        expect(testData(written(folder)['20261206-0905-customer-phone.migql.yaml'])).toBe([
            'testdata:', '  - table: customer', '    fill: all', "    row: { name: 'Ada Lindqvist', phone: '+46 70 555 01 42' }", '  - table: customer', '    fill: required', '',
        ].join('\n'));
        expect(written(folder)['20261206-0906-orders-by-date.migql.yaml']).not.toContain('testdata:');
        expect(stdout).toContain('\nTest data: values of the LLM in 1 of 2 rows, 2 of 8 values; 6 values of its answer left out.\n');
        expect(stdout).toMatch(/check +the new snippets reach schema\/ +ok/);
        const proof = await mig(['test'], { cwd: folder });
        expect(proof.stdout.split('\n').filter(line => /FAILED|✗/.test(line))).toEqual([]);
        expect(proof.code).toBe(0);
    }, 300_000);

    // M6.3-AC-13
    test('are answered with values that PostgreSQL refuses for a reason that is no check: the row loses them, with a warning', async () => {
        const answers = path.join(temporaryFolder(), 'answers.yaml');
        const run = async () => {
            const folder = unreleasedBookshop();
            fs.appendFileSync(path.join(folder, 'schema', '101-generated.sql'), '\ncreate table shelf (\n  id bigint not null,\n  code varchar(10) not null,\n  primary key (id),\n  constraint uq_shelf_code unique (code)\n);\n');
            return { folder, ...await make(folder, [], { MIGACE_LLM_ENDPOINT: `file:${answers}` }) };
        };
        fs.writeFileSync(answers, '[]\n');
        const naming = refused((await run()).stderr);
        const names = JSON.stringify({ snippets: [{ name: 'shelves', doc: 'The shop has shelves', parts: [{ id: 'p1', name: 'create-shelf', doc: 'Creates the table shelf.' }] }] });
        fs.writeFileSync(answers, stringify([{ ...naming, answer: names }]));
        const values = refused((await run()).stderr);
        fs.writeFileSync(answers, stringify([{ ...naming, answer: names }, { ...values, answer: '{"e1": {"code": "A-01"}, "e2": {"code": "A-01"}}' }]));

        const { folder, stdout, stderr } = await run();

        expect(warnings(stderr)).toBe('warning: the values of the LLM for a row of shelf (fill: required) in shelves are not used: duplicate key value violates unique constraint "uq_shelf_code".');
        expect(testData(written(folder)['20261206-0905-shelves.migql.yaml'])).toBe("testdata:\n  - table: shelf\n    fill: all\n    row: { code: 'A-01' }\n  - table: shelf\n    fill: required\n");
        expect(stdout).toContain('\nTest data: values of the LLM in 1 of 2 rows, 1 of 2 values.\n');
    }, 300_000);

    // Values cannot be tried while the snippets do not compile.
    test('do not ask for test data while a todo is left', async () => {
        const { answers } = await withNames();
        const { stdout, stderr, code } = await nickname(answers, ['--batch']);

        expect(stdout).toContain('    ~ fill-nickname (todo)\n');
        expect(warnings(stderr)).toBe('');
        expect(stdout).not.toContain('Test data:');
        expect(code).toBe(1);
    }, 300_000);
});

// M6.2-AC-06
describe('mig make <name> with an LLM', () => {
    test('asks for the part names and the doc line of one snippet, and keeps the name', async () => {
        const folder = withColumn('  phone         varchar(30),');
        const { code } = await make(folder, ['customer-contact']);

        const text = written(folder)['20261206-0905-customer-contact.migql.yaml'];
        expect(text).toContain('migration: 20261206-0905-customer-contact\n');
        expect(text).toContain('  - add-phone-column:\n');
        expect(code).toBe(0);
    }, 300_000);
});

// M6.2-AC-10
describe('mig make with an LLM that does not help', () => {
    test('a wrong answer: the snippets of M6.1 and a warning that says what was wrong', async () => {
        const folder = withColumn('  fax           varchar(30),');
        const { code, stdout, stderr } = await make(folder, []);

        expect(stderr).toContain('warning: the answer of the LLM is not used: the part name "Add Fax" is not a slug that begins with a letter. The snippets are named by MIG-Ace.\n');
        expect(Object.keys(written(folder))).toEqual(['20261206-0905-customer.migql.yaml']);
        expect(stdout).toContain('    + customer-add-column-fax\n');
        // M6.3-AC-14: the question for the test data is asked all the same; here the LLM does not answer it.
        expect(stderr).toMatch(/warning: the LLM did not help: The file .* has no answer to this question[\s\S]*e1: a row of customer with a value in every column[\s\S]*\. The test data is written without values\.\n/);
        expect(stdout).not.toContain('Test data:');
        expect(testData(written(folder)['20261206-0905-customer.migql.yaml'])).not.toContain('row:');
        expect(code).toBe(0);
    }, 300_000);

    test('a server that cannot be reached: the snippets of M6.1 and a warning', async () => {
        const folder = withColumn('  phone         varchar(30),');
        const { code, stderr } = await make(folder, [], { MIGACE_LLM_ENDPOINT: 'http://127.0.0.1:9/v1', MIGACE_LLM_MODEL: 'none' });

        // A server that did not answer the first question is not asked a second one.
        expect(warnings(stderr)).toMatch(/^warning: the LLM did not help: The LLM at http:\/\/127\.0\.0\.1:9\/v1 cannot be reached: .*\. The snippets are named by MIG-Ace\.$/);
        expect(Object.keys(written(folder))).toEqual(['20261206-0905-customer.migql.yaml']);
        expect(code).toBe(0);
    }, 300_000);

    test('--no-llm asks nothing', async () => {
        const folder = withColumn('  mobile        varchar(30),');
        const { code, stderr } = await make(folder, ['--no-llm']);

        expect(stderr).not.toMatch(/warning: the (LLM|answer of the LLM)/);
        expect(code).toBe(0);
    }, 300_000);
});

/** A table whose facts alone are longer than a context of 1,000 tokens. */
const WIDE = `\ncreate table survey (\n  id bigint not null,\n${Array.from({ length: 90 }, (_, index) => `  answer_to_question_${index + 1} varchar(200),`).join('\n')}\n  primary key (id)\n);\n`;

// M6.3-AC-03
describe('mig make with a context that is longer than llm.context-length', () => {
    test('warns once, and asks all the same: the tables of the question are always in', async () => {
        const folder = unreleasedBookshop();
        fs.appendFileSync(path.join(folder, 'schema', '101-generated.sql'), WIDE);
        const { stderr, code } = await make(folder, [], { MIGACE_LLM_ENDPOINT: `file:${ANSWERS}`, MIGACE_LLM_CONTEXT_LENGTH: '1000' });

        expect(stderr.split('\n').filter(line => line.includes('llm.context-length'))).toEqual(['warning: the context of the LLM is longer than llm.context-length, 1000 tokens.']);
        // The fake has no answer to this question, which shows that it was asked, with the wide table in it.
        expect(stderr).toMatch(/warning: the LLM did not help: The file .* has no answer to this question[\s\S]*- answer_to_question_90: character varying\(200\), may be empty/);
        expect(code).toBe(0);
    }, 300_000);
});

// M6.2-AC-08
describe('mig make with an answer whose description of a part is too long', () => {
    test('warns, keeps the rest of the answer, and writes the description of MIG-Ace for that part', async () => {
        const folder = withColumn('  mobile        varchar(30),');
        const { stderr, stdout } = await make(folder, []);

        expect(stderr).toContain('warning: the LLM gave part add-mobile a description of 617 characters, more than 600; the one of MIG-Ace is used.\n');
        expect(stdout).toContain('migrations/20261206-0905-customer-mobile.migql.yaml\n    "Customers can leave a mobile number"\n    + add-mobile\n');
        expect(written(folder)['20261206-0905-customer-mobile.migql.yaml']).toContain('  - add-mobile:\n      doc: Adds the column customer.mobile.\n      do:');
        // M6.3-AC-14: the answer about the test data has no JSON.
        expect(warnings(stderr)).toContain('\nwarning: the answer of the LLM for the test data of customer-mobile is not used: the answer has no JSON object.');
        expect(testData(written(folder)['20261206-0905-customer-mobile.migql.yaml'])).toBe('testdata:\n  - table: customer\n    fill: all\n  - table: customer\n    fill: required\n');
        expect(stdout).toContain('\nTest data: values of the LLM in 0 of 2 rows, 0 of 8 values.\n');
    }, 300_000);
});
