import * as fs from 'node:fs';
import * as path from 'node:path';
import { ADMINISTRATOR_TEXTS } from '@openbrod/migace-migql';
import { PGLITE } from '@openbrod/migace-postgresql';
import { describe, expect, test } from 'vitest';
import { makeCommand, otherLines } from '../src/make-command.js';
import { partsOf } from '../src/make/parts.js';
import { COMMANDS } from '../src/main.js';
import { bookshopCopy, folderWith, mig, type RunOptions } from './support.js';

/** mig make with a fixed clock and fixed uids, as M6.1-AC-32 asks. */
const MAKE = makeCommand(PGLITE, { now: () => new Date(2026, 11, 6, 9, 5), uid: (() => { let count = 0; return () => `01TESTUID${String(++count).padStart(17, '0')}`; })() });
const COMMANDS_WITH_MAKE = [...COMMANDS.filter(command => command.name !== 'make'), MAKE];

const make = (args: string[], options: RunOptions) => mig(['make', ...args], { commands: COMMANDS_WITH_MAKE, env: { NO_COLOR: '1' }, ...options });

/** A copy of the bookshop whose schema/ has a change, given as a replacement in 101-generated.sql. */
function changedBookshop(from: string, to: string): string {
    const folder = bookshopCopy();
    const file = path.join(folder, 'schema', '101-generated.sql');
    const text = fs.readFileSync(file, 'utf8');
    expect(text).toContain(from);
    fs.writeFileSync(file, text.replace(from, to));
    return folder;
}

const LOYALTY_LINE = '  loyalty_level varchar(10)   not null,\n';

const newFiles = (folder: string) => fs.readdirSync(path.join(folder, 'migrations')).filter(file => file.startsWith('20261206'));

// M6.1-AC-02, M6.1-AC-03
describe('mig make on a project whose snippets reach schema/', () => {
    test('says so and writes nothing', async () => {
        const folder = bookshopCopy();
        const { code, stdout } = await make([], { cwd: folder });

        expect(stdout).toContain('Nothing to generate: the snippets reach schema/.');
        expect(newFiles(folder)).toEqual([]);
        expect(code).toBe(0);
    }, 120_000);
});

// M6.1-AC-06, M6.1-AC-25, M6.1-AC-29, M6.1-AC-30, M6.1-AC-34, M6.1-AC-35
describe('mig make with a new column', () => {
    test('writes one snippet for the table, checks it, and reports it', async () => {
        const folder = changedBookshop('  loyalty_level varchar(10)   not null,\n', '  loyalty_level varchar(10)   not null,\n  phone         varchar(30),\n');
        const { code, stdout, stderr } = await make([], { cwd: folder });

        expect(stderr).not.toContain(': error: ');
        // The check after writing compiles again, without repeating the warnings.
        expect(stderr.split('\n').filter(line => line.includes(': warning: '))).toHaveLength(1);
        expect(newFiles(folder)).toEqual(['20261206-0905-customer.migql.yaml']);
        expect(fs.readFileSync(path.join(folder, 'migrations', '20261206-0905-customer.migql.yaml'), 'utf8')).toBe([
            '# yaml-language-server: $schema=../.migace/schemas/migql.schema.json',
            'migration: 20261206-0905-customer',
            'uid: 01TESTUID00000000000000001',
            'doc: Adds the column customer.phone',
            '',
            'parts:',
            '  - customer-add-column-phone:',
            '      doc: Adds the column customer.phone.',
            '      do: alter table customer add column phone varchar(30)',
            '',
            'testdata:',
            '  - table: customer',
            '    fill: all',
            '  - table: customer',
            '    fill: required',
            '',
        ].join('\n'));
        expect(stdout.slice(stdout.indexOf('Wrote')).replace(/ {2,}(?=\S)/g, (spaces, at, text: string) => (text[at - 1] === '\n' ? spaces : ' '))).toBe([
            'Wrote 1 snippet, one per table:',
            '  migrations/20261206-0905-customer.migql.yaml',
            '    + customer-add-column-phone',
            '',
            'Tip: "mig make --single-snippet" writes all changes into one snippet.',
            '',
            '1.0.0 loaded from baselines/1.0.0/ ok',
            'check migrated: 11 snippets, 23 parts ok',
            'check the new snippets reach schema/ ok',
            '',
            'Run "mig test" to prove the new snippets with data.',
            '',
        ].join('\n'));
        expect(code).toBe(0);
        expect((await mig(['test'], { cwd: folder })).code).toBe(0);
    }, 240_000);
});

// M6.5-AC-23, M6.5-AC-24
describe('The doc that mig make writes into a part', () => {
    const PHONE: [string, string] = ['  loyalty_level varchar(10)   not null,\n', '  loyalty_level varchar(10)   not null,\n  phone         varchar(30),\n'];
    const docLines = (folder: string) => {
        const lines = fs.readFileSync(path.join(folder, 'migrations', '20261206-0905-customer.migql.yaml'), 'utf8').split('\n');
        return lines.slice(lines.findIndex(line => line.startsWith('      doc:')), lines.findIndex(line => line.startsWith('      do:')));
    };
    // The text for administrators holds ": ", which YAML reads otherwise on the line of the key.
    const FULL = ['      doc: |', `        Adds the column customer.phone. ${ADMINISTRATOR_TEXTS['alter-table-add-column']}`];
    const SHORT = ['      doc: Adds the column customer.phone.'];

    test('is full with --doc full, with the variable, and with the setting of the project; the option wins', async () => {
        const withOption = changedBookshop(...PHONE);
        expect((await make(['--doc', 'full'], { cwd: withOption })).code).toBe(0);
        expect(docLines(withOption)).toEqual(FULL);

        const withVariable = changedBookshop(...PHONE);
        await make([], { cwd: withVariable, env: { NO_COLOR: '1', MIGACE_MAKE_DOC: 'full' } });
        expect(docLines(withVariable)).toEqual(FULL);

        const withSetting = changedBookshop(...PHONE);
        fs.appendFileSync(path.join(withSetting, 'migace.yaml'), '\nmake:\n  doc: full\n');
        await make(['--doc', 'short'], { cwd: withSetting });
        expect(docLines(withSetting)).toEqual(SHORT);
        fs.rmSync(path.join(withSetting, 'migrations', '20261206-0905-customer.migql.yaml'));
        await make([], { cwd: withSetting });
        expect(docLines(withSetting)).toEqual(FULL);
    }, 240_000);

    test('takes no other value', async () => {
        const { code, stderr } = await make(['--doc', 'long'], { cwd: changedBookshop(...PHONE) });

        expect(stderr).toBe('mig make: option: make.doc takes short or full.\n');
        expect(code).toBe(2);
    }, 120_000);
});

// M6.1-AC-08, M6.1-AC-15, M6.1-AC-21, M6.1-AC-23, M6.1-AC-24
// M7.28-AC-05
describe('mig make with a new table whose primary key is a foreign key', () => {
    test('writes a row of the parent for each of its test rows, with a name, and the snippet passes mig test', async () => {
        const folder = bookshopCopy();
        fs.appendFileSync(path.join(folder, 'schema', '101-generated.sql'),
            '\ncreate table customer_profile (\n  customer_id bigint not null,\n  about varchar(200),\n  primary key (customer_id),\n  constraint fk_profile_customer foreign key (customer_id) references customer\n);\n');

        const { code, stderr } = await make([], { cwd: folder });

        expect(stderr).not.toContain(': error: ');
        const text = fs.readFileSync(path.join(folder, 'migrations', '20261206-0905-customer-profile.migql.yaml'), 'utf8');
        const entries = text.slice(text.indexOf('testdata:')).split('\n').filter(line => !line.trim().startsWith('row:') || line.includes('customer_id'));
        expect(entries.join('\n')).toMatch(new RegExp(['^testdata:', '  - table: customer', '    as: customer_1', '    fill: all', '  - table: customer_profile', '    fill: all', '    row: \\{ customer_id: customer_1\\.id.*\\}',
            '  - table: customer', '    as: customer_2', '    fill: required', '  - table: customer_profile', '    fill: required', '    row: \\{ customer_id: customer_2\\.id \\}', '$'].join('\n')));
        expect(code).toBe(0);
        const proof = await mig(['test'], { cwd: folder });
        expect(proof.stdout + proof.stderr).not.toContain('duplicate key');
        expect(proof.code).toBe(0);
    }, 240_000);
});

// M7.28-AC-06
describe('mig make with a table that goes while another table gets its column', () => {
    test('writes one snippet: the column first, the removal last, as a todo that proposes the copy by the foreign key that the table had', async () => {
        const customer = (more: string) => `create table customer (id bigint primary key, name varchar(100) not null${more});\n`;
        const folder = folderWith({
            'migace.yaml': '', 'migrations/x.txt': '',
            'schema/10-tables.sql': `${customer('')}create table address (id bigint primary key, customer_id bigint not null references customer, street varchar(200));\n`,
        });
        expect((await mig(['baseline', 'b'], { cwd: folder })).code).toBe(0);
        fs.writeFileSync(path.join(folder, 'schema/10-tables.sql'), customer(', street varchar(200)'));

        const { stdout } = await make([], { cwd: folder });

        expect(newFiles(folder)).toEqual(['20261206-0905-customer.migql.yaml']);
        const text = fs.readFileSync(path.join(folder, 'migrations', '20261206-0905-customer.migql.yaml'), 'utf8');
        expect(text.match(/^ {2}- [\w-]+:$/gm)).toEqual(['  - customer-add-column-street:', '  - address-drop-table:']);
        // The foreign key from address to customer is gone with the table: the schema before says which rows belong together.
        expect(text).toContain('      todo: Copy the rows first if their values move. address goes with street, and customer gets a column of the same name and type. '
            + 'A part before this one can copy them, such as "update customer set street = (select o.street from address o where o.customer_id = customer.id)". Then take this todo away; take it away too if nothing is to copy\n');
        expect(stdout).toContain('    - address-drop-table (todo)\n');
        expect(stdout).toContain('The migration script cannot be built until every todo is resolved.');
    }, 240_000);

    // M7.35-AC-02
    test('in a project with rolling upgrades the todo says what the older version writes between the phases', async () => {
        const customer = (more: string) => `create table customer (id bigint primary key, name varchar(100) not null${more});\n`;
        const folder = folderWith({
            'migace.yaml': '', 'migrations/x.txt': '',
            'schema/10-tables.sql': `${customer('')}create table address (id bigint primary key, customer_id bigint not null references customer, street varchar(200));\n`,
        });
        expect((await mig(['baseline', 'b'], { cwd: folder })).code).toBe(0);
        fs.writeFileSync(path.join(folder, 'migace.yaml'), 'ha:\n  enabled: true\n');
        fs.writeFileSync(path.join(folder, 'schema/10-tables.sql'), customer(', street varchar(200)'));

        const made = await make([], { cwd: folder });

        expect(made.stdout + made.stderr).toContain('    - address-drop-table (todo)\n');
        const text = fs.readFileSync(path.join(folder, 'migrations', '20261206-0905-customer.migql.yaml'), 'utf8');
        expect(text).toContain('This project has rolling upgrades, and between the two phases the older version still writes address, so a copy in the phase start alone loses what it writes then. ');
    }, 240_000);
});

describe('mig make asks in a terminal and writes a todo without one', () => {
    const MANDATORY = ['  loyalty_level varchar(10)   not null,\n', '  loyalty_level varchar(10)   not null,\n  points        integer       not null,\n'] as const;

    test('in a terminal the value for the rows is asked, and the snippet passes mig test', async () => {
        const folder = changedBookshop(...MANDATORY);
        const { code, stdout } = await make(['--single-snippet'], { cwd: folder, answers: ['1 +', '0'] });

        expect(stdout).toContain([
            'Value for the rows of customer that exist, column points integer (empty: decide later): 1 +',
            '  Not a MigQL expression: Expected a value, but the value ends here.',
            'Value for the rows of customer that exist, column points integer (empty: decide later): 0',
        ].join('\n'));
        const text = fs.readFileSync(path.join(folder, 'migrations', '20261206-0905-customer.migql.yaml'), 'utf8');
        expect(text).toContain('      do: update customer set points = 0 where points is null\n');
        expect(text).toContain('      column-set-not-null: { table: customer, column: points }\n');
        expect(code).toBe(0);
        expect((await mig(['test'], { cwd: folder })).code).toBe(0);
    }, 240_000);

    test('without a terminal nothing is asked: the fill is a todo, the report ends with it, and there is no check', async () => {
        const folder = changedBookshop(...MANDATORY);
        const { code, stdout } = await make([], { cwd: folder });

        expect(stdout).not.toContain('Value for the rows');
        expect(stdout).toContain('    ~ customer-fill-points (todo)\n');
        expect(fs.readFileSync(path.join(folder, 'migrations', '20261206-0905-customer.migql.yaml'), 'utf8'))
            .toContain('      todo: Choose a value for the rows of customer that exist\n      do: update customer set points = ? where points is null\n');
        expect(stdout).toContain([
            '1 todo part:',
            '  migrations/20261206-0905-customer.migql.yaml, part customer-fill-points: Choose a value for the rows of customer that exist',
            '  The migration script cannot be built until every todo is resolved.',
        ].join('\n'));
        expect(stdout).not.toMatch(/^check/m);
        expect(code).toBe(1);
    }, 240_000);

    test('--batch asks nothing in a terminal either, and a removal is accepted with a note and marked', async () => {
        const folder = changedBookshop('  ship_by     date,\n', '');
        const { code, stdout } = await make(['--batch'], { cwd: folder, answers: [] });

        expect(stdout).not.toContain('Remove column');
        expect(stdout).toContain('    - orders-drop-column-ship-by\n      ! drops data\n');
        expect(stdout).toContain('Removed without confirmation: column orders.ship_by.\n');
        expect(code).toBe(0);
    }, 240_000);

    test('in a terminal a removal is confirmed; refused, it is a todo', async () => {
        const folder = changedBookshop('  ship_by     date,\n', '');
        const { code, stdout } = await make([], { cwd: folder, answers: ['n'] });

        expect(stdout).toContain('Remove column orders.ship_by? Its data is lost. [Y/n] n\n');
        expect(stdout).toContain('part orders-drop-column-ship-by: Decide whether the column orders.ship_by is removed; its data would be lost');
        expect(code).toBe(1);
    }, 240_000);
});

// M6.1-AC-26, M6.1-AC-33
describe('mig make with a name', () => {
    test('writes one snippet with that name; a name that is not a slug is a usage error', async () => {
        const folder = changedBookshop('  loyalty_level varchar(10)   not null,\n', '  loyalty_level varchar(10)   not null,\n  phone         varchar(30),\n');

        expect(await make(['Customer Phone'], { cwd: folder })).toMatchObject({ code: 2, stderr: expect.stringContaining('"Customer Phone" is not a slug') });
        expect(await make(['customer-loyalty'], { cwd: folder })).toMatchObject({ code: 2, stderr: expect.stringContaining(
            'a snippet is named customer-loyalty already: migrations/20260302-0900-customer-loyalty.migql.yaml. Slugs are unique in a project; give another name.') });
        expect(await make(['customer-loyalty', '--empty'], { cwd: folder })).toMatchObject({ code: 2, stderr: expect.stringContaining('a snippet is named customer-loyalty already') });
        expect(newFiles(folder)).toEqual([]);
        const { code } = await make(['customer-phone'], { cwd: folder });
        expect(newFiles(folder)).toEqual(['20261206-0905-customer-phone.migql.yaml']);
        expect(code).toBe(0);
    }, 240_000);

    test('--empty writes a snippet that reminds the author, without comparing', async () => {
        const folder = bookshopCopy();
        const { code, stdout } = await make(['loyalty-points', '--empty'], { cwd: folder });

        expect(fs.readFileSync(path.join(folder, 'migrations', '20261206-0905-loyalty-points.migql.yaml'), 'utf8')).toContain('  - write-the-parts:\n      todo: write the parts\n');
        expect(stdout).not.toContain('schema A');
        expect(code).toBe(0);
        expect((await make(['--empty'], { cwd: folder })).code).toBe(2);
    }, 120_000);
});

// M6.1-AC-01, M6.1-AC-02
describe('mig make stops', () => {
    test('on a problem of a snippet, with exit code 1', async () => {
        const folder = bookshopCopy();
        fs.writeFileSync(path.join(folder, 'migrations', '20261201-0900-broken.migql.yaml'), 'migration: 20261201-0900-broken\nuid: X\nparts:\n  - p:\n      todo: later\n      do: delete from book\n');

        const { code, stderr } = await make([], { cwd: folder });
        expect(stderr).toContain('a todo is left: later');
        expect(code).toBe(1);
    }, 120_000);

    test('without a baseline, with the hint to make one', async () => {
        const folder = bookshopCopy();
        fs.rmSync(path.join(folder, 'baselines'), { recursive: true });

        const { code, stderr } = await make([], { cwd: folder });
        expect(stderr).toContain('mig make: there is no baseline. mig make starts from a baseline migrated with the snippets of now; mig baseline will make one.');
        expect(code).toBe(1);
    }, 120_000);
});

// M6.1-AC-02
describe('mig make on a part that fails on the baseline', () => {
    test('ends with exit code 1 and the report of mig test for that part', async () => {
        const folder = bookshopCopy();
        fs.writeFileSync(path.join(folder, 'migrations', '20261201-0900-broken.migql.yaml'), 'migration: 20261201-0900-broken\nuid: 01BROKEN\nparts:\n  - p:\n      do: update book set stock = stock / 0\n');

        const { code, stdout } = await make([], { cwd: folder });
        expect(stdout).toMatch(/1\.0\.0 +migrated: stopped +FAILED\n {2}✗ 20261201-0900-broken, part p failed on baseline 1\.0\.0\n/);
        expect(stdout).toContain('ERROR: division by zero');
        expect(code).toBe(1);
    }, 120_000);
});

// M6.1-AC-34
describe('The check after writing', () => {
    test('finds a snippet that does not reach schema/: a defect of MIG-Ace, exit code 3, and the files stay', async () => {
        const wrong = makeCommand(PGLITE, {
            now: () => new Date(2026, 11, 6, 9, 5), uid: () => '01WRONG',
            parts: async (changes, questions, schema) => (await partsOf(changes, questions, schema)).map(part => ({ ...part, body: { do: 'alter table customer add column phone varchar(31)' } })),
        });
        const folder = changedBookshop('  loyalty_level varchar(10)   not null,\n', '  loyalty_level varchar(10)   not null,\n  phone         varchar(30),\n');
        const { code, stdout } = await mig(['make'], { cwd: folder, commands: [wrong], env: { NO_COLOR: '1' } });

        expect(stdout).toMatch(/check +the new snippets reach schema\/ +FAILED\n {2}✗ the new snippets leave 1 difference; this is a defect of MIG-Ace\. Please report it\. The files stay\.\n/);
        expect(stdout).toContain('column customer.phone: type details: expected 30, actual 31');
        expect(newFiles(folder)).toEqual(['20261206-0905-customer.migql.yaml']);
        // The snippets are wrong: there is nothing to prove with mig test.
        expect(stdout).not.toContain('Run "mig test"');
        expect(code).toBe(3);
    }, 240_000);
});

// M6.1-AC-25
describe('mig make for a table whose name a snippet has already', () => {
    test('gives the new snippet a number, so that the slugs of the project stay unique', async () => {
        const folder = changedBookshop('  label varchar(50) not null,\n', '  label varchar(50) not null,\n  sort_order integer,\n');
        const { code, stdout } = await make([], { cwd: folder });

        expect(newFiles(folder)).toEqual(['20261206-0905-order-status-2.migql.yaml']);
        expect(stdout).toMatch(/check +the new snippets reach schema\/ +ok/);
        expect(code).toBe(0);
    }, 240_000);
});

// M6.1-AC-04
describe('The differences that are no snippet', () => {
    test('are listed as left to schema/, and an extension as created by an administrator', () => {
        expect(otherLines([{ kind: 'left-to-schema', what: 'view v_order_totals' }, { kind: 'left-to-schema', what: 'function f' }, { kind: 'extension', name: 'pg_trgm' },
            { kind: 'extension', name: 'citext' }, { kind: 'drop-index', table: 'a', index: 'b' }]))
            .toEqual(['Left to schema/: view v_order_totals, function f.', 'An administrator creates it: extension pg_trgm, extension citext.']);
        expect(otherLines([])).toEqual([]);
    });
});

describe('mig make, the remaining paths', () => {
    test('more than one name is a usage error', async () => {
        expect(await make(['a', 'b'], { cwd: bookshopCopy() })).toMatchObject({ code: 2, stderr: 'mig make: one name at most; got a, b.\n' });
    }, 120_000);

    test('a statement of schema/ that PostgreSQL refuses stops it with exit code 1', async () => {
        const folder = changedBookshop('create table book (', 'create table book (\n  cover       no_such_type,');

        const { code, stdout } = await make([], { cwd: folder });
        expect(stdout).toMatch(/schema A +built from schema\/ +FAILED/);
        expect(code).toBe(1);
    }, 120_000);

    test('--from chooses the baseline; an unknown one is a usage error; a part that MigQL cannot say is marked native', async () => {
        const folder = changedBookshop(LOYALTY_LINE, `${LOYALTY_LINE}  since         timestamp default now(),\n`);

        expect(await make(['--from', '0.9.0'], { cwd: folder })).toMatchObject({ code: 2, stderr: expect.stringContaining('mig make: there is no baseline "0.9.0". The baselines: 1.0.0.\n') });
        const { code, stdout } = await make(['--from', '1.0.0'], { cwd: folder });
        expect(stdout).toContain('    + customer-add-column-since (native)\n');
        expect(code).toBe(0);
    }, 240_000);

    test('snippets that do not compile after writing are a defect of MIG-Ace', async () => {
        const broken = makeCommand(PGLITE, { now: () => new Date(2026, 11, 6, 9, 5), uid: () => '01BROKEN',
            parts: async (changes, questions, schema) => (await partsOf(changes, questions, schema)).map(part => ({ ...part, body: { do: 'this is no statement' } })) });
        const folder = changedBookshop(LOYALTY_LINE, `${LOYALTY_LINE}  phone         varchar(30),\n`);

        const { code, stdout } = await mig(['make'], { cwd: folder, commands: [broken], env: { NO_COLOR: '1' } });
        expect(stdout).toMatch(/check +the new snippets compile +FAILED\n {2}✗ the written snippets do not compile; this is a defect of MIG-Ace\. Please report it\.\n/);
        expect(code).toBe(3);
    }, 240_000);

    test('without sources of its own it takes the clock and new uids', async () => {
        const folder = bookshopCopy();

        expect((await mig(['make', 'later', '--empty'], { cwd: folder })).code).toBe(0);
        const [file] = fs.readdirSync(path.join(folder, 'migrations')).filter(name => name.endsWith('-later.migql.yaml'));
        expect(file).toMatch(/^\d{8}-\d{4}-later\.migql\.yaml$/);
        expect(fs.readFileSync(path.join(folder, 'migrations', file), 'utf8')).toMatch(/^uid: [0-9A-HJKMNP-TV-Z]{26}$/m);
    }, 120_000);
});

// M7.7-AC-12, M7.7-AC-14
describe('mig make and the spelling of a function', () => {
    const CHECK = ['  constraint ck_book_price check (price_cents >= 0)\n', '  constraint ck_book_price check (price_cents >= 0),\n  constraint ck_book_stock check (coalesce(stock, 0) >= 0)\n'] as const;
    const uses = (...calls: string[]) => ['migration: 20260910-0900-book-stock', 'uid: 01JH0000000000000000000099', 'parts:',
        ...calls.flatMap((call, index) => [`  - p${index}:`, `      do: update book set stock = ${call} where stock < 0`]), ''].join('\n');
    const written = (folder: string) => fs.readFileSync(path.join(folder, 'migrations', newFiles(folder)[0]), 'utf8');

    test('writes the alias that the snippets of the project use most', async () => {
        const folder = changedBookshop(...CHECK);
        fs.writeFileSync(path.join(folder, 'migrations/20260910-0900-book-stock.migql.yaml'), uses('nvl(stock, 0)', 'nvl(stock, 1)', 'nvl(stock, 2)', 'coalesce(stock, 3)'));

        const { code, stderr } = await make([], { cwd: folder });

        expect(stderr).not.toContain(': error: ');
        expect(code).toBe(0);
        expect(written(folder)).toContain('\n        check: (nvl(stock, 0) >= 0)\n');
    });

    test('writes the main name in a project that uses it most', async () => {
        const folder = changedBookshop(...CHECK);
        fs.writeFileSync(path.join(folder, 'migrations/20260910-0900-book-stock.migql.yaml'), uses('nvl(stock, 0)', 'coalesce(stock, 1)', 'coalesce(stock, 2)'));

        await make([], { cwd: folder });

        expect(written(folder)).toMatch(/\n {8}check: \(coalesce\(stock, 0\) >= 0\)\n/i);
    });
});

// M8.1-AC-02
describe('The reference to the schema in a snippet that mig make writes', () => {
    const PHONE = `${LOYALTY_LINE}  phone         varchar(30),\n`;
    const SNIPPET = '20261206-0905-customer.migql.yaml';
    const schemas = (folder: string) => path.join(folder, '.migace', 'schemas');

    test('is the first line, with the path from the folder of the snippet; the schemas are written when they are missing', async () => {
        const folder = changedBookshop(LOYALTY_LINE, PHONE);
        fs.rmSync(path.join(folder, '.migace'), { recursive: true, force: true });

        const { code } = await make([], { cwd: folder });

        expect(code).toBe(0);
        expect(fs.readFileSync(path.join(folder, 'migrations', SNIPPET), 'utf8').split('\n').slice(0, 2)).toEqual([
            '# yaml-language-server: $schema=../.migace/schemas/migql.schema.json',
            'migration: 20261206-0905-customer',
        ]);
        expect(fs.readdirSync(schemas(folder))).toHaveLength(7);
    }, 120_000);

    test('follows the folder of the snippets, and schemas that are there stay as they are', async () => {
        const folder = changedBookshop(LOYALTY_LINE, PHONE);
        fs.mkdirSync(path.join(folder, 'db'));
        fs.renameSync(path.join(folder, 'migrations'), path.join(folder, 'db', 'changes'));
        fs.appendFileSync(path.join(folder, 'migace.yaml'), 'migrations: db/changes\n');
        await mig(['schemas'], { cwd: folder });
        fs.writeFileSync(path.join(schemas(folder), 'user.schema.json'), '{}\n');

        const { code } = await make([], { cwd: folder });

        expect(code).toBe(0);
        expect(fs.readFileSync(path.join(folder, 'db', 'changes', SNIPPET), 'utf8').split('\n')[0]).toBe('# yaml-language-server: $schema=../../.migace/schemas/migql.schema.json');
        expect(fs.readFileSync(path.join(schemas(folder), 'user.schema.json'), 'utf8')).toBe('{}\n');
    }, 120_000);
});
