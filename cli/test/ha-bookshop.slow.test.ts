import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { dryRunBefore, PGLITE } from '@openbrod/migace-postgresql';
import { COMMANDS } from '../src/main.js';
import { testCommand } from '../src/test-command.js';
import { bookshopCopy, mig } from './support.js';

const RELEASES = ['1.1.0', '1.1.1', '1.2.0', '1.2.1'];
const TABLES = 'schema/101-generated.sql';
const INDEXES = 'schema/102-indexes.sql';
const EMAIL = 'migrations/20260907-1000-customer-email.migql.yaml';
const FUNCTIONS = 'schema/120-functions.sql';
/** The sum of the trigger function of the bookshop, which overflows, and the sum that does not (M7.28-AC-07). */
const AS_INTEGERS = 'sum(i.quantity * i.price_cents)';
const AS_BIGINT = 'sum(cast(i.quantity as bigint) * i.price_cents)';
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
    // M7.15-AC-05: the releases of the bookshop were made without rolling upgrades; the digests follow from their objects.
    'ha 1.2.1   views and functions of 1.2.1: as they were: ok',
    expect.stringMatching(/^ha 1\.2\.1 {3}finish: \d snippets?, \d parts?; A = finished: ok$/),
    'ha 1.2.1   proven from 1.2.1 in 0.0 s: ok',
];
const BROKEN = [...AT, 'ha 1.2.1   start: 1.2.1 no longer works: FAILED'];
/** The rename of the bookshop as one statement of PostgreSQL, which no phase splits: a part that breaks the release before. */
const plainRename = (folder: string) => edit(folder, EMAIL, text => replaced(text, / {6}column-rename: .*\n {6}new-column:\n {8}- .*\n/, '      native:\n        postgresql: alter table customer rename column mail to email\n'));

// M7.28-AC-07: the bookshop corrected its trigger function under a new name, with the function of before still in
// schema/. The test "passes with the bookshop as it is" below shows that this passes the proof of a rolling upgrade.
// This one shows why it was not corrected in place.
describe('A correction of the trigger function of the bookshop in a project with rolling upgrades', () => {
    test('made in place it fails the proof: a release that runs has the function, and the message asks for a new name', async () => {
        const folder = rollingBookshop();
        // The function of before gets the corrected sum too: an existing function with another body.
        edit(folder, FUNCTIONS, text => replaced(text, AS_INTEGERS, AS_BIGINT));

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(walk(stdout)).toContain('ha 1.2.1   views and functions of 1.2.1: 1 changed: FAILED');
        expect(stdout).toContain('function refresh_order_total() has another definition than in the release 1.2.1');
        expect(stdout).toContain('The change needs a new name: a new view or function next to the old one, which goes when no release uses it any more.');
    }, 300_000);

    test('the bookshop has the function of before, unchanged, and the corrected one under another name, which the trigger runs', () => {
        const functions = fs.readFileSync(path.join(bookshopCopy(), FUNCTIONS), 'utf8');

        expect(functions).toContain('create function refresh_order_total() returns trigger');
        expect(functions).toContain('create function sum_order_total() returns trigger');
        expect(functions.indexOf(AS_INTEGERS)).toBeLessThan(functions.indexOf(AS_BIGINT));
        expect(functions).toContain('for each row execute function sum_order_total();');
    });
});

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
            'ha 1.2.1   views and functions of 1.2.1: as they were: ok',
            'ha 1.2.1   finish: 1 snippet, 1 part; A = finished: ok',
            'ha 1.2.1   proven from 1.2.1 in 0.0 s: ok',
        ]);
        expect(stdout).not.toContain('note: the release file');
        expect(code).toBe(0);
    });

    // M7.32-AC-12: a walk plays the dry run of each phase before the phase.
    describe('plays the dry run of the script before each phase of a walk', () => {
        const commandsWith = (plays: Parameters<typeof testCommand>[1]) => [testCommand(PGLITE, plays), ...COMMANDS.filter(each => each.name !== 'test')];

        test('with the phase of the run, and the walk passes where they agree', async () => {
            const played: Array<{ phase?: string, wouldRun: string[] }> = [];
            const watching = commandsWith({
                dryRunBefore: async (database, script, schema, prefix, more = {}) => {
                    const dry = await dryRunBefore(database, script, schema, prefix, more);
                    played.push({ ...(more.phase ? { phase: more.phase } : {}), wouldRun: dry.wouldRun });
                    return dry;
                },
            });

            const { code } = await mig(['test'], { cwd: rollingBookshop(), commands: watching });

            expect(code).toBe(0);
            // An upgrade without a phase: the dry run has a line of the rename for each phase, and the part is named once.
            const whole = played.filter(each => each.phase === undefined);
            expect(whole.filter(each => each.wouldRun.includes('20260907-1000-customer-email, part rename-mail')).length).toBeGreaterThan(0);
            whole.forEach(each => expect(each.wouldRun).toEqual([...new Set(each.wouldRun)]));
            // The rename of the bookshop is one part with steps in both phases: each phase has its line of it.
            expect(played.filter(each => each.phase !== undefined)).toEqual([
                { phase: 'start', wouldRun: ['20260907-1000-customer-email, part rename-mail'] },
                { phase: 'finish', wouldRun: ['20260907-1000-customer-email, part rename-mail'] },
            ]);
        });

        test.each(['start', 'finish'])('a dry run of the phase %s that differs from the phase fails the walk', async phase => {
            const wrong = commandsWith({
                dryRunBefore: async (database, script, schema, prefix, more = {}) => {
                    const dry = await dryRunBefore(database, script, schema, prefix, more);
                    return more.phase === phase ? { ...dry, problems: async () => ['the dry run said that a part would run, and it did not'] } : dry;
                },
            });

            const { code, stdout } = await mig(['test'], { cwd: rollingBookshop(), commands: wrong });

            expect(code).toBe(1);
            expect(walk(stdout)).toContain('ha 1.2.1   dry run: differs from the run: FAILED');
            expect(walk(stdout)).not.toContain('ha 1.2.1   proven from 1.2.1 in 0.0 s: ok');
            // The phase before the one with the difference is reported as it went.
            expect(walk(stdout).some(line => line.startsWith('ha 1.2.1   start: 1 snippet, 1 part'))).toBe(phase === 'finish');
        });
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

        // M7.32-AC-19: the finding stays where the check does not hold for the rows of the release before, with that reason.
        test('adds a check on a new column that does not hold while the column is empty', async () => {
            const { stdout } = await mig(['test'], {
                cwd: withCase({
                    parts: ['alter table book add column supplier_id bigint', 'alter table book add constraint ck_book_supplier check (coalesce(supplier_id, 0) > 0) not valid'],
                    native: true,
                    schema: [TABLES, /create table book \([^;]*;\n/, ['create table book (', '  id bigint not null,', '  title varchar(200) not null,', '  author varchar(200) not null,',
                        '  price_cents integer not null,', '  stock integer not null,', '  supplier_id bigint,', '  primary key (id),',
                        '  constraint ck_book_price check (price_cents >= 0),', '  constraint ck_book_supplier check (coalesce(supplier_id, 0) > 0)', ');', ''].join('\n')],
                }),
            });

            expect(findings(stdout)).toEqual(['new-constraint: The table book has the new check constraint ck_book_supplier. A write of the application may break it: '
                + 'it does not hold for a row in which supplier_id is empty, and every row of the application has it so.']);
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
        // M7.32-AC-19: the most ordinary change of a Hibernate project, a new optional reference.
        const BOOK = /create table book \([^;]*;\n/;
        const book = (...more: string[]) => ['create table book (', '  id          bigint        not null,', '  title       varchar(200)  not null,', '  author      varchar(200)  not null,',
            '  price_cents integer       not null,', '  stock       integer       not null,', '  supplier_id bigint,', '  primary key (id),',
            ['  constraint ck_book_price check (price_cents >= 0)', ...more].join(',\n'), ');', ''].join('\n');

        test('adds a new table, a column of an old table that may be empty, and a foreign key from the one to the other: the release before writes none of it', async () => {
            const { stdout, code } = await mig(['test'], {
                cwd: withCase({
                    parts: ['create table supplier (id bigint not null, name varchar(100) not null, primary key (id))', 'alter table book add column supplier_id bigint',
                        'alter table book add constraint fk_book_supplier foreign key (supplier_id) references supplier (id)', 'create index ix_book_supplier on book (supplier_id)'],
                    schema: [TABLES, BOOK, `create table supplier (\n  id   bigint       not null,\n  name varchar(100) not null,\n  primary key (id)\n);\n\n${book('  constraint fk_book_supplier foreign key (supplier_id) references supplier (id)')}\ncreate index ix_book_supplier on book (supplier_id);\n`],
                    testdata: ['supplier', 'book'],
                }),
            });

            expect(findings(stdout)).toEqual([]);
            expect(walk(stdout).filter(line => line.includes('still works'))).toEqual([`ha 1.2.1   start: 2 snippets, 5 parts; 1.2.1 still works: ok`]);
            expect(code, stdout).toBe(0);
        });

        test('adds a check on such a column that holds while the column is empty, which the proof asks its database', async () => {
            const { stdout } = await mig(['test'], {
                cwd: withCase({
                    parts: ['alter table book add column supplier_id bigint', 'alter table book add constraint ck_book_supplier check (supplier_id > 0)'],
                    schema: [TABLES, BOOK, book('  constraint ck_book_supplier check (supplier_id > 0)')],
                }),
            });

            expect(findings(stdout)).toEqual([]);
            expect(walk(stdout).filter(line => line.includes('still works'))).toHaveLength(1);
        });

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

        expect(walk(stdout)).toEqual([...AT, 'ha 1.2.1   start: 1 snippet, 1 part; 1.2.1 still works: ok', PASSED[3], PASSED[4], 'ha 1.2.1   finish: 2 snippets, 2 parts; A = finished: ok', PASSED[6]]);
        expect(code).toBe(0);
    });

    // M7.15-AC-03: the bookshop widened the total of an order in 1.2.0, and two views use that column.
    test('from its first release on stops at the build of the script: a snippet after that release takes views away for a time', async () => {
        const { code, stdout, stderr } = await mig(['test'], { cwd: rollingBookshop('1.1.0') });

        expect(code).toBe(1);
        expect(stderr).toMatch(/migrations\/20260615-0900-order-total-bigint\.migql\.yaml:\d+:\d+: error: the views v_order_totals, v_top_customers go for a time: .* move the HA baseline there: mig ha-baseline 1\.2\.0\.\n/);
        expect(walk(stdout)).toEqual([]);
    });

    // M7.9-AC-07: a walk for each release of the range
    test('from the release 1.2.0 on makes a walk for each release that can be running, and the older snippet is a warning: no rolling upgrade runs it', async () => {
        const { code, stdout, stderr } = await mig(['test'], { cwd: rollingBookshop('1.2.0') });

        expect(stderr).toMatch(/order-total-bigint\.migql\.yaml:\d+:\d+: warning: the views v_order_totals, v_top_customers go for a time/);
        expect(walk(stdout).filter(line => !line.includes(' at 1.') && !line.includes('test data up to') && !line.includes('the new version works'))).toEqual([
            'ha 1.2.0   start: 2 snippets, 2 parts; 1.2.0 still works: ok',
            'ha 1.2.0   views and functions of 1.2.0: as they were: ok',
            'ha 1.2.0   finish: 1 snippet, 1 part; A = finished: ok',
            'ha 1.2.0   proven from 1.2.0 in 0.0 s: ok',
            'ha 1.2.1   start: 1 snippet, 1 part; 1.2.1 still works: ok',
            'ha 1.2.1   views and functions of 1.2.1: as they were: ok',
            'ha 1.2.1   finish: 1 snippet, 1 part; A = finished: ok',
            'ha 1.2.1   proven from 1.2.1 in 0.0 s: ok',
        ]);
        expect(stdout.split('\n').at(-2)).toBe('Proven with 1 baseline and 2 walks of rolling upgrades.');
        expect(code).toBe(0);
    });
});
