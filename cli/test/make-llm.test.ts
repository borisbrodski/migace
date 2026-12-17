import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGLITE } from '@migace/postgresql';
import { describe, expect, test } from 'vitest';
import { makeCommand } from '../src/make-command.js';
import { COMMANDS } from '../src/main.js';
import { bookshopCopy, mig, withoutDocs } from './support.js';

const ANSWERS = fileURLToPath(new URL('./llm/make-answers.yaml', import.meta.url));
const MAKE = makeCommand(PGLITE, { now: () => new Date(2026, 11, 6, 9, 5), uid: () => '01LLMTEST' });
const WITH_MAKE = [...COMMANDS.filter(command => command.name !== 'make'), MAKE];
const LOYALTY = '  loyalty_level varchar(10)   not null,\n';

/** A copy of the bookshop with a new column of customer, given as its line in schema/. */
function withColumn(line: string): string {
    const folder = bookshopCopy();
    const file = path.join(folder, 'schema', '101-generated.sql');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(LOYALTY, `${LOYALTY}${line}\n`));
    return folder;
}

const make = (folder: string, args: string[], env: Record<string, string> = { MIGACE_LLM_ENDPOINT: `file:${ANSWERS}` }) =>
    mig(['make', ...args], { cwd: folder, commands: WITH_MAKE, env: { NO_COLOR: '1', ...env } });

const written = (folder: string) => Object.fromEntries(fs.readdirSync(path.join(folder, 'migrations')).filter(file => file.startsWith('20261206'))
    .map(file => [file, fs.readFileSync(path.join(folder, 'migrations', file), 'utf8')]));

/** A snippet without the names of its snippet and parts, without docs and without its uid: the statements and the test data. */
const statementsOnly = (text: string) => withoutDocs(text).split('\n').filter(line => !line.startsWith('migration: ')).map(line => line.replace(/^ {2}- [a-z0-9-]+:$/, '  - part:')).join('\n');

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

        expect(stderr).toContain('warning: the answer of the LLM is not used: the part name "Add Fax" is not a slug. The snippets are named by MIG-Ace.\n');
        expect(Object.keys(written(folder))).toEqual(['20261206-0905-customer.migql.yaml']);
        expect(stdout).toContain('    + customer-add-column-fax\n');
        expect(code).toBe(0);
    }, 300_000);

    test('a server that cannot be reached: the snippets of M6.1 and a warning', async () => {
        const folder = withColumn('  phone         varchar(30),');
        const { code, stderr } = await make(folder, [], { MIGACE_LLM_ENDPOINT: 'http://127.0.0.1:9/v1', MIGACE_LLM_MODEL: 'none' });

        expect(stderr).toMatch(/warning: the LLM did not help: The LLM at http:\/\/127\.0\.0\.1:9\/v1 cannot be reached: .*\. The snippets are named by MIG-Ace\.\n/);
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
        const folder = bookshopCopy();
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
        expect(written(folder)['20261206-0905-customer-mobile.migql.yaml']).toContain('  - add-mobile:\n      doc: |\n        Adds the column customer.mobile. Takes an ACCESS EXCLUSIVE lock');
    }, 300_000);
});
