import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { bookshopCopy, mig } from './support.js';

const RELEASES = ['1.1.0', '1.1.1', '1.2.0', '1.2.1'];
const TABLES = 'schema/101-generated.sql';
const INDEXES = 'schema/102-indexes.sql';
const EMAIL = 'migrations/20260907-1000-customer-email.migql.yaml';
const CASE = '20261001-0900-rolling-case';

const edit = (folder: string, file: string, change: (text: string) => string) =>
    fs.writeFileSync(path.join(folder, file), change(fs.readFileSync(path.join(folder, file), 'utf8')));
const replaced = (text: string, from: string | RegExp, to: string) => {
    expect(text).toMatch(from);
    return text.replace(from, to);
};

/**
 * The bookshop as a project with rolling upgrades: every release can be running, and a rolling upgrade is proven
 * from `baseline` on. The one snippet after the last release renames a column, which MigQL does in two phases.
 */
function rollingBookshop(baseline = '1.2.1'): string {
    const folder = bookshopCopy();
    fs.appendFileSync(path.join(folder, 'migace.yaml'), `ha:\n  enabled: true\n  baseline: ${baseline}\n`);
    for (const release of RELEASES) {
        edit(folder, `releases/${release}.yaml`, text => replaced(text, /^based-on:/m, 'ha-relevant: true\nbased-on:'));
    }
    return folder;
}

interface Case {
    /** The statements of the parts of one more snippet. */
    parts: string[];
    /** The change of schema/ that the snippet leads to. */
    schema?: [file: string, from: string | RegExp, to: string];
    testdata?: string[];
    phase?: 'finish';
    /** The statements are SQL of PostgreSQL, for what MigQL has no statement. */
    native?: true;
}

/** The rolling bookshop with one more snippet after the last release. */
function withCase(each: Case): string {
    const folder = rollingBookshop();
    fs.writeFileSync(path.join(folder, `migrations/${CASE}.migql.yaml`), [
        `migration: ${CASE}`, 'uid: 01JH9Z0000000000000000CASE', 'parts:',
        ...each.parts.flatMap((sql, index) => [
            `  - part-${index + 1}:`, ...(each.native ? ['      native:', `        postgresql: ${sql}`] : [`      do: ${sql}`]), ...(each.phase ? [`      phase: ${each.phase}`] : []),
        ]),
        ...(each.testdata ? ['testdata:', ...each.testdata.flatMap(table => [`  - table: ${table}`, '    fill: all', `  - table: ${table}`, '    fill: required'])] : []),
        '',
    ].join('\n'));
    if (each.schema) {
        const [file, from, to] = each.schema;
        edit(folder, file, text => replaced(text, from, to));
    }
    return folder;
}

const walk = (stdout: string) => stdout.split('\n').filter(line => line.startsWith('ha ')).map(line => line.replace(/ in \d+\.\d s/, ' in 0.0 s').replace(/ +(ok|FAILED)$/, ': $1'));
/** The findings below the failed step of a walk: the lines with a rule. */
const findings = (stdout: string) => stdout.split('\n').filter(line => /^ {6}[a-z-]+: /.test(line)).map(line => line.trim());

const AT = ['ha 1.2.1   at 1.2.1: baseline 1.0.0, 9 snippets, 21 parts: ok', expect.stringMatching(/^ha 1\.2\.1 {3}test data up to 1\.2\.1: customer, order_status, …: ok$/)];
const PASSED = [
    ...AT,
    expect.stringMatching(/^ha 1\.2\.1 {3}start: \d snippets?, \d parts?; 1\.2\.1 still works: ok$/),
    expect.stringMatching(/^ha 1\.2\.1 {3}start: the new version works; test data: .*: ok$/),
    expect.stringMatching(/^ha 1\.2\.1 {3}finish: \d snippets?, \d parts?; A = finished: ok$/),
    'ha 1.2.1   proven from 1.2.1 in 0.0 s: ok',
];
const BROKEN = [...AT, 'ha 1.2.1   start: 1.2.1 no longer works: FAILED'];
/** The rename of the bookshop as one statement of PostgreSQL, which no phase splits: a part that breaks the release before. */
const plainRename = (folder: string) => edit(folder, EMAIL, text => replaced(text, / {6}column-rename: .*\n/, '      native:\n        postgresql: alter table customer rename column mail to email\n'));

const DROP_REVIEW: Case = {
    parts: ['drop table review'],
    schema: [TABLES, /create table review \([^;]*;\n/, ''],
};

// M7.9-AC-08: the rules of the table in the design, each with a snippet of the bookshop
describe('The proof of a rolling upgrade of the bookshop', () => {
    // M7.12-AC-08: the rename of the bookshop, written once, in a project with rolling upgrades
    test('passes with the bookshop as it is: its snippet after the last release renames the column of the customer, and MigQL does it in two phases', async () => {
        const { code, stdout, stderr } = await mig(['test'], { cwd: rollingBookshop() });

        expect(stderr).not.toContain(': error: ');
        expect(walk(stdout)).toEqual([
            ...AT,
            'ha 1.2.1   start: 1 snippet, 1 part; 1.2.1 still works: ok',
            'ha 1.2.1   start: the new version works; test data: no rows: ok',
            'ha 1.2.1   finish: 1 snippet, 1 part; A = finished: ok',
            'ha 1.2.1   proven from 1.2.1 in 0.0 s: ok',
        ]);
        expect(stdout).toContain('note: the release file of 1.2.1 records no views and functions. Whether those of this release are still as they were is not checked.\n');
        expect(code).toBe(0);
    });

    describe('fails when a part of the phase start', () => {
        test('renames a column with one plain statement: the old name is gone', async () => {
            const folder = rollingBookshop();
            plainRename(folder);

            const { code, stdout } = await mig(['test'], { cwd: folder });

            expect(code).toBe(1);
            expect(walk(stdout)).toEqual(BROKEN);
            expect(stdout).toContain('  ✗ 20260907-1000-customer-email, part rename-mail: an application of the release 1.2.1 no longer works after this part\n');
            expect(findings(stdout)).toEqual(['column-gone: The column customer.mail is gone.']);
        });

        test('drops a table', async () => {
            const folder = withCase(DROP_REVIEW);
            edit(folder, INDEXES, text => replaced(text, 'create index ix_review_book on review (book_id);\n', ''));

            const { code, stdout } = await mig(['test'], { cwd: folder });

            expect(code).toBe(1);
            expect(walk(stdout)).toEqual(BROKEN);
            expect(stdout).toContain(`  ✗ ${CASE}, part part-1: an application of the release 1.2.1 no longer works after this part\n`);
            expect(findings(stdout)).toEqual(['table-gone: The table review is gone.']);
        });

        test('drops a column', async () => {
            // In a native part: the drop of MigQL carries both phases and breaks nothing.
            const { stdout } = await mig(['test'], { cwd: withCase({ parts: ['alter table review drop column review_text'], schema: [TABLES, '  review_text varchar(2000),\n', ''], native: true }) });

            expect(walk(stdout)).toEqual(BROKEN);
            expect(findings(stdout)).toEqual(['column-gone: The column review.review_text is gone.']);
        });

        test('changes the type of a column', async () => {
            const { stdout } = await mig(['test'], { cwd: withCase({ parts: ['alter table book alter column stock type bigint'], schema: [TABLES, /stock +integer/, 'stock bigint'] }) });

            expect(walk(stdout)).toEqual(BROKEN);
            expect(findings(stdout)).toEqual(['type-changed: The column book.stock has the type bigint. It had the type integer.']);
        });

        test('makes a column mandatory that could be empty', async () => {
            const { stdout } = await mig(['test'], {
                cwd: withCase({
                    parts: ['update orders set ship_by = current_date where ship_by is null', 'alter table orders alter column ship_by set not null'],
                    schema: [TABLES, /ship_by +date,/, 'ship_by date not null,'],
                }),
            });

            expect(walk(stdout)).toEqual(BROKEN);
            expect(stdout).toContain(`  ✗ ${CASE}, part part-2: an application of the release 1.2.1 no longer works after this part\n`);
            expect(stdout).not.toContain(`${CASE}, part part-1:`);
            expect(findings(stdout)).toEqual(['no-longer-empty: The column orders.ship_by no longer takes an empty value. The application may write one.']);
        });

        test('adds a mandatory column without a default', async () => {
            const { stdout } = await mig(['test'], {
                cwd: withCase({
                    parts: ["alter table book add column language varchar(2) not null default 'en'", 'alter table book alter column language drop default'],
                    schema: [TABLES, /stock +integer +not null,\n/, 'stock integer not null,\n  language varchar(2) not null,\n'],
                }),
            });

            expect(walk(stdout)).toEqual(BROKEN);
            // With its default the column is fine for the release; the part that takes the default away is the one that breaks it.
            expect(stdout).toContain(`  ✗ ${CASE}, part part-2: an application of the release 1.2.1 no longer works after this part\n`);
            expect(findings(stdout)).toEqual(['new-mandatory-column: The new column book.language takes no empty value and has no default. An insert of the application does not know the column.']);
        });

        test('adds a constraint to a table of the release', async () => {
            const { stdout } = await mig(['test'], {
                cwd: withCase({ parts: ['alter table book add constraint ck_book_stock check (stock >= 0)'], schema: [TABLES, '  constraint ck_book_price check (price_cents >= 0)\n', '  constraint ck_book_price check (price_cents >= 0),\n  constraint ck_book_stock check (stock >= 0)\n'] }),
            });

            expect(walk(stdout)).toEqual(BROKEN);
            expect(findings(stdout)).toEqual(['new-constraint: The table book has the new check constraint ck_book_stock. A write of the application may break it.']);
        });
    });

    describe('passes when a part of the phase start', () => {
        test('creates a table', async () => {
            const { code, stdout } = await mig(['test'], {
                cwd: withCase({
                    parts: ['create table wish (id bigint not null, customer_id bigint not null references customer, book_id bigint not null references book, primary key (id))'],
                    schema: [TABLES, /$/, '\ncreate table wish (\n  id bigint not null,\n  customer_id bigint not null references customer,\n  book_id bigint not null references book,\n  primary key (id)\n);\n'],
                    testdata: ['wish'],
                }),
            });

            expect(walk(stdout)).toEqual(PASSED);
            expect(code).toBe(0);
        });

        test('adds a column that may be empty', async () => {
            const { code, stdout } = await mig(['test'], {
                cwd: withCase({ parts: ['alter table book add column subtitle varchar(200)'], schema: [TABLES, /stock +integer +not null,\n/, 'stock integer not null,\n  subtitle varchar(200),\n'], testdata: ['book'] }),
            });

            expect(walk(stdout)).toEqual(PASSED);
            expect(code).toBe(0);
        });

        test('drops a constraint', async () => {
            const { code, stdout, stderr } = await mig(['test'], {
                cwd: withCase({ parts: ['alter table book drop constraint ck_book_price'], schema: [TABLES, / {2}primary key \(id\),\n {2}constraint ck_book_price check \(price_cents >= 0\)\n/, '  primary key (id)\n'], testdata: ['book'], native: true }),
            });

            expect(walk(stdout), stdout + stderr).toEqual(PASSED);
            expect(code).toBe(0);
        });

        test('creates an index', async () => {
            const { code, stdout } = await mig(['test'], {
                cwd: withCase({ parts: ['create index ix_book_author on book (author)'], schema: [INDEXES, /$/, 'create index ix_book_author on book (author);\n'], testdata: ['book'] }),
            });

            expect(walk(stdout)).toEqual(PASSED);
            expect(code).toBe(0);
        });
    });

    test('passes when the part that drops a table is of the phase finish', async () => {
        const folder = withCase({ ...DROP_REVIEW, phase: 'finish' });
        edit(folder, INDEXES, text => replaced(text, 'create index ix_review_book on review (book_id);\n', ''));

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(walk(stdout)).toEqual([...AT, 'ha 1.2.1   start: 1 snippet, 1 part; 1.2.1 still works: ok', PASSED[3], 'ha 1.2.1   finish: 2 snippets, 2 parts; A = finished: ok', PASSED[5]]);
        expect(code).toBe(0);
    });

    // M7.9-AC-07: a walk for each release of the range. The snippets of the bookshop were written without phases.
    test('from its first release on names, for each release, the parts of the later releases that an instance of it would not survive', async () => {
        const { code, stdout } = await mig(['test'], { cwd: rollingBookshop('1.1.0') });

        expect(code).toBe(1);
        expect(walk(stdout).filter(line => !line.includes(' at 1.') && !line.includes('test data up to') && !line.includes('the new version works'))).toEqual([
            'ha 1.1.0   start: 1.1.0 no longer works: FAILED',
            'ha 1.1.1   start: 1.1.1 no longer works: FAILED',
            'ha 1.2.0   start: 2 snippets, 2 parts; 1.2.0 still works: ok',
            'ha 1.2.0   finish: 1 snippet, 1 part; A = finished: ok',
            'ha 1.2.0   proven from 1.2.0 in 0.0 s: ok',
            'ha 1.2.1   start: 1 snippet, 1 part; 1.2.1 still works: ok',
            'ha 1.2.1   finish: 1 snippet, 1 part; A = finished: ok',
            'ha 1.2.1   proven from 1.2.1 in 0.0 s: ok',
        ]);
        expect([...new Set(findings(stdout))]).toEqual([
            'new-constraint: The table orders has the new foreign key fk_orders_status. A write of the application may break it.',
            'new-mandatory-column: The new column orders.status_id takes no empty value and has no default. An insert of the application does not know the column.',
            'new-constraint: The table book has the new check constraint ck_book_price. A write of the application may break it.',
            'type-changed: The column orders.total_cents has the type bigint. It had the type integer.',
        ]);
        expect(stdout.split('\n').at(-2)).toBe('Not proven: 2 of 4 walks of rolling upgrades failed.');
    });
});
