import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { statementsOf } from '@openbrod/migace-migql';
import { loadStatements, PGLITE } from '@openbrod/migace-postgresql';
import { TestRepository } from './git-support.js';
import { BOOKSHOP, bookshopCopy, mig, temporaryFolder } from './support.js';

const STATUS = 'migrations/20260518-1000-order-status.migql.yaml';
const REPAIR = 'migrations/20260622-0900-repair-order-status.migql.yaml';
const EMAIL = 'migrations/20260907-1000-customer-email.migql.yaml';
const TABLES = 'schema/101-generated.sql';
const bookshop = (file: string) => fs.readFileSync(path.join(BOOKSHOP, file), 'utf8');
const MISTAKE = (text: string) => text.replace('where s.code = upper(trim(o.status)))', 'where s.code = o.status)');

/**
 * The bookshop with a history, the story of the page Fixing mistakes:
 * - 1.2.0: order-status compares the status exactly, which is the mistake. The column of the customer is still `mail`.
 *   The release files are those of 1.1.0 and 1.2.0.
 * - 1.2.1: order-status is corrected, with `changed:`, and the repair snippet is added. The 1.1 line is merged back:
 *   the release files of 1.1.1 and 1.2.1 come.
 * - 1.3.0: customer-email renames the column. This is the bookshop as it is: the snippet is not released yet, so the
 *   tag does not stand at a release.
 * `after` is done to the working tree after the last commit.
 */
function history(after: (repository: TestRepository) => void = () => undefined): TestRepository {
    const repository = new TestRepository();
    fs.cpSync(BOOKSHOP, repository.folder, { recursive: true });
    repository.remove(REPAIR, EMAIL);
    // As in a real project, what a build writes is not in git.
    repository.write({ '.gitignore': 'build/\n' });
    repository.write({ [STATUS]: MISTAKE(bookshop(STATUS)), [TABLES]: bookshop(TABLES).replace('  email         varchar(255),', '  mail          varchar(255),') });
    repository.remove('releases/1.1.1.yaml', 'releases/1.2.1.yaml');
    expect(fs.readFileSync(path.join(repository.folder, TABLES), 'utf8')).not.toBe(bookshop(TABLES));
    repository.commit('Release 1.2.0', '1.2.0');
    repository.write({ [STATUS]: bookshop(STATUS).replace(/^(uid: .*\n)/m, '$1changed: Status values were matched exactly; now case and spaces are ignored\n'), [REPAIR]: bookshop(REPAIR),
        'releases/1.1.1.yaml': bookshop('releases/1.1.1.yaml'), 'releases/1.2.1.yaml': bookshop('releases/1.2.1.yaml') });
    repository.commit('Release 1.2.1', '1.2.1');
    repository.write({ [STATUS]: bookshop(STATUS), [EMAIL]: bookshop(EMAIL), [TABLES]: bookshop(TABLES) });
    repository.commit('Release 1.3.0', '1.3.0');
    // A path takes a name that is a release from the release files. The tags with a v are names of git only.
    ['1.2.0', '1.2.1', '1.3.0'].forEach(tag => repository.git('tag', `v${tag}`, tag));
    after(repository);
    return repository;
}

/** A line of the report: the label, the text, and the result in its column. */
const row = (label: string, text: string, result = 'ok') => `${label.padEnd(10)} ${text.padEnd(48)} ${result}`;
const run = (repository: TestRepository, args: string[]) => mig(args, { cwd: repository.folder, env: repository.env });
const steps = (stdout: string) => stdout.split('\n').filter(line => /^\S/.test(line));
const short = (repository: TestRepository, revision: string) => repository.git('rev-parse', revision).trim().slice(0, 7);

/** The answers of a query on the database of a dump. */
async function inDump(file: string, sql: string): Promise<Array<Record<string, unknown>>> {
    const database = await PGLITE.create();
    try {
        await loadStatements(database, statementsOf(fs.readFileSync(file, 'utf8')).map(each => ({ ...each, file })));
        return await database.query(sql);
    } finally {
        await database.close();
    }
}

describe('mig test --path', () => {
    // M7.2-AC-18, M7.2-AC-19
    test('replays the path step by step, each with the project of its revision, and ends at the working tree', async () => {
        const repository = history();
        const before = repository.state();

        const { code, stdout, stderr } = await run(repository, ['test', '--path', 'v1.2.0,v1.2.1,v1.3.0']);

        expect(stderr).not.toContain(': error: ');
        expect(code).toBe(0);
        expect(steps(stdout)).toEqual([
            row('1.0.0', 'loaded from baselines/1.0.0/'),
            row('v1.2.0', `step 1 of 4: v1.2.0 at ${short(repository, '1.2.0')}`),
            row('v1.2.0', 'migrated: 8 snippets, 20 parts'),
            row('v1.2.0', 'test data: customer, order_status, orders, revi…'),
            row('v1.2.0', 'compared: A = B'),
            row('v1.2.1', `step 2 of 4: v1.2.1 at ${short(repository, '1.2.1')}`),
            row('v1.2.1', 'migrated: 1 snippet, 1 part'),
            row('v1.2.1', 'test data: no rows'),
            row('v1.2.1', 'compared: A = B'),
            row('v1.3.0', `step 3 of 4: v1.3.0 at ${short(repository, '1.3.0')}`),
            row('v1.3.0', 'migrated: 1 snippet, 1 part'),
            row('v1.3.0', 'test data: no rows'),
            row('v1.3.0', 'compared: A = B'),
            row('tree', 'step 4 of 4: the working tree'),
            row('tree', 'migrated: 0 snippets, 0 parts'),
            row('tree', 'test data: no rows'),
            row('tree', 'compared: A = B'),
            row('tree', 'run again: nothing left to do'),
            'Proven on the path 1.0.0, v1.2.0, v1.2.1, v1.3.0, working tree.',
        ]);
        // M7.2-AC-03: the replay leaves the repository as it was, but for the script of the working tree with its fingerprint file
        // and its status query, which the command writes as mig compile does.
        expect(repository.state()).toEqual({
            ...before,
            files: {
                ...before.files, 'build/migace/migration-script-pg.sql': expect.any(String), 'build/migace/migration-script-pg.json': expect.any(String),
                'build/migace/migration-script-pg.status.sql': expect.any(String),
            },
        });
    });

    // M7.2-AC-03, choice 1
    test('removes the folders with the files of the revisions, after a proof, after a failed step and after a usage error', async () => {
        const repository = history();
        const temporary = temporaryFolder();
        const runIn = (args: string[]) => mig(args, { cwd: repository.folder, env: repository.env, temporary });

        expect((await runIn(['test', '--path', 'v1.2.0,v1.2.1'])).code).toBe(0);
        expect(fs.readdirSync(temporary)).toEqual([]);
        expect((await runIn(['test', '--path', 'v1.3.0,v1.2.0'])).code).toBe(1);
        expect(fs.readdirSync(temporary)).toEqual([]);
        expect((await runIn(['test', '--path', 'v1.2.0,9.9.9'])).code).toBe(2);
        expect(fs.readdirSync(temporary)).toEqual([]);
        expect((await runIn(['baseline', 'moved', '--at', '1.2.1'])).code).toBe(0);
        expect(fs.readdirSync(temporary)).toEqual([]);
    });

    // M7.11-AC-07
    test('mixes releases and revisions: a release is replayed from the release files, a name that is no release from git', async () => {
        const repository = history();

        const { code, stdout, stderr } = await run(repository, ['test', '--path', '1.1.0,1.2.0,v1.2.1,v1.3.0']);

        expect(stderr).not.toContain(': error: ');
        expect(steps(stdout)).toEqual([
            row('1.0.0', 'loaded from baselines/1.0.0/'),
            row('1.1.0', 'step 1 of 5: the release 1.1.0'),
            row('1.1.0', 'migrated: 2 snippets, 7 parts'),
            row('1.1.0', 'test data: customer, review'),
            row('1.2.0', 'step 2 of 5: the release 1.2.0'),
            row('1.2.0', 'migrated: 6 snippets, 13 parts'),
            row('1.2.0', 'test data: order_status, orders'),
            row('v1.2.1', `step 3 of 5: v1.2.1 at ${short(repository, '1.2.1')}`),
            row('v1.2.1', 'migrated: 1 snippet, 1 part'),
            row('v1.2.1', 'test data: no rows'),
            row('v1.2.1', 'compared: A = B'),
            row('v1.3.0', `step 4 of 5: v1.3.0 at ${short(repository, '1.3.0')}`),
            row('v1.3.0', 'migrated: 1 snippet, 1 part'),
            row('v1.3.0', 'test data: no rows'),
            row('v1.3.0', 'compared: A = B'),
            row('tree', 'step 5 of 5: the working tree'),
            row('tree', 'migrated: 0 snippets, 0 parts'),
            row('tree', 'test data: no rows'),
            row('tree', 'compared: A = B'),
            row('tree', 'run again: nothing left to do'),
            'Proven on the path 1.0.0, 1.1.0, 1.2.0, v1.2.1, v1.3.0, working tree.',
        ]);
        expect(code).toBe(0);
    });

    // M7.11-AC-07: the bookshop from its release files alone, along both of its release lines
    test.each([['1.1.0,1.1.1,1.2.1'], ['1.1.0,1.2.0,1.2.1']])('replays the releases %s of the bookshop without git, each with the views and functions of its release', async releases => {
        const folder = bookshopCopy();
        const dumps = temporaryFolder();

        const { code, stdout, stderr } = await mig(['test', '--path', releases, '--dump', dumps], { cwd: folder, env: { PATH: path.join(dumps, 'no-git') } });

        expect(stderr).not.toContain(': error: ');
        expect(steps(stdout).at(-1)).toBe(`Proven on the path 1.0.0, ${releases.split(',').join(', ')}, working tree.`);
        expect(code).toBe(0);
        // Up to 1.1.1 the bookshop had the totals without the day of the last order, and no view of the best customers.
        const first = fs.readFileSync(path.join(dumps, '1-1.1.0.sql'), 'utf8');
        const last = fs.readFileSync(path.join(dumps, '3-1.2.1.sql'), 'utf8');
        expect([first.includes('last_order_at'), first.includes('v_top_customers'), first.includes('cancel_open_orders')]).toEqual([false, false, false]);
        expect([last.includes('last_order_at'), last.includes('v_top_customers'), last.includes('cancel_open_orders')]).toEqual([true, true, true]);
    });

    // M7.2-AC-21
    test('works with one revision, and has no install on an empty database', async () => {
        const repository = history();

        const { code, stdout } = await run(repository, ['test', '--path', 'v1.2.1']);

        expect(code).toBe(0);
        expect(steps(stdout).map(line => line.split(/ {2,}/)[0])).toEqual(['1.0.0', 'v1.2.1', 'v1.2.1', 'v1.2.1', 'v1.2.1', 'tree', 'tree', 'tree', 'tree', 'tree', 'Proven on the path 1.0.0, v1.2.1, working tree.']);
        expect(stdout).not.toContain('install');
    });

    // M7.2-AC-23
    test('shows the story of Fixing mistakes: on the path, the release with the mistake leaves orders as UNKNOWN, and the repair part of the next release corrects them', async () => {
        const repository = history();
        const dumps = temporaryFolder();
        const repair = "select state from public.mig_part_run where part = 'relink'";
        const unknown = "select count(*)::integer as orders from public.orders where status_id = (select id from public.order_status where code = 'UNKNOWN') and upper(trim(status)) in (select code from public.order_status)";

        const onPath = await run(repository, ['test', '--path', 'v1.2.0,v1.2.1,v1.3.0', '--dump', path.join(dumps, 'path')]);
        const direct = await run(repository, ['test', '--dump', path.join(dumps, 'direct')]);

        expect([onPath.code, direct.code]).toEqual([0, 0]);
        // After the release with the mistake, orders with a known status are UNKNOWN, and the repair part is not there yet.
        expect((await inDump(path.join(dumps, 'path/1-v1.2.0.sql'), unknown))[0].orders).toBeGreaterThan(0);
        // At 1.2.1 the corrected part is skipped, because its old version ran. Only the repair part runs, and it corrects the orders.
        expect(await inDump(path.join(dumps, 'path/2-v1.2.1.sql'), repair)).toEqual([{ state: 'done' }]);
        expect(await inDump(path.join(dumps, 'path/2-v1.2.1.sql'), unknown)).toEqual([{ orders: 0 }]);
        expect(await inDump(path.join(dumps, 'path/2-v1.2.1.sql'), "select count(*)::integer as versions from (select distinct checksum from public.mig_part_run where part = 'link-status') as v")).toEqual([{ versions: 1 }]);
        // Without the path the corrected part runs, and no order is left for the repair part. Both ways end equal to schema/.
        expect(await inDump(path.join(dumps, 'direct/1.0.0.sql'), unknown)).toEqual([{ orders: 0 }]);
        expect(await inDump(path.join(dumps, 'path/4-tree.sql'), unknown)).toEqual([{ orders: 0 }]);
    });

    // M7.2-AC-22
    test('with --dump writes the database after every step, with / in a revision replaced', async () => {
        const repository = history();
        repository.git('branch', 'release/1.2', '1.2.1');
        const dumps = temporaryFolder();

        await run(repository, ['test', '--path', 'v1.2.0,release/1.2', '--dump', dumps]);

        expect(fs.readdirSync(dumps).sort()).toEqual(['1-v1.2.0.sql', '2-release-1.2.sql', '3-tree.sql']);
    });

    // M7.2-AC-13: at a revision a part has the checksum of its text of then
    test('records at every step the checksum of the text of that revision', async () => {
        const repository = history();
        const dumps = temporaryFolder();
        const checksum = "select checksum from public.mig_part_run where part = 'link-status' and state = 'done'";

        await run(repository, ['test', '--path', 'v1.2.0', '--dump', path.join(dumps, 'path')]);
        await run(repository, ['test', '--dump', path.join(dumps, 'direct')]);

        const old = (await inDump(path.join(dumps, 'path/2-tree.sql'), checksum))[0].checksum as string;
        const now = (await inDump(path.join(dumps, 'direct/1.0.0.sql'), checksum))[0].checksum as string;
        expect(old).not.toBe(now);
        expect(fs.readFileSync(path.join(repository.folder, 'releases/1.2.0.yaml'), 'utf8')).toContain(`link-status: ${old.slice(0, 15)},`);
        expect(fs.readFileSync(path.join(repository.folder, 'releases/1.2.1.yaml'), 'utf8')).toContain(`link-status: ${now.slice(0, 15)},`);
    });

    // M7.2-AC-19
    test('ends at the first step that fails, says at which step, and has exit code 1', async () => {
        const repository = history();
        // A snippet that cannot run on the database of 1.2.1: the column exists already.
        repository.git('checkout', '--quiet', '-b', 'broken', '1.2.1');
        repository.write({ 'migrations/20260701-0900-again.migql.yaml': ['migration: 20260701-0900-again', 'uid: 01JK0000000000000000000002', 'parts:', '  - again:', '      do: alter table orders add column status_id bigint', ''].join('\n') });
        repository.commit('A snippet that fails');
        repository.git('checkout', '--quiet', 'main');

        const { code, stdout } = await run(repository, ['test', '--path', 'v1.2.0,broken,v1.3.0']);

        expect(code).toBe(1);
        expect(steps(stdout).slice(5)).toEqual([
            row('broken', `step 2 of 4: broken at ${short(repository, 'broken')}`),
            row('broken', 'migrated: stopped', 'FAILED'),
            'Not proven: the path failed at step 2 of 4, broken.',
        ]);
        expect(stdout).toContain('  ✗ 20260701-0900-again, part again failed on the database of the path\n');
        expect(stdout).toMatch(/\n {4}ERROR: column "status_id" of relation "orders" already exists\n/);
    });

    // M7.2-AC-19
    test('fails at the step whose result differs from the schema of its revision', async () => {
        const repository = history();
        repository.git('checkout', '--quiet', '-b', 'differs', '1.2.1');
        repository.write({ [TABLES]: bookshop(TABLES) });
        repository.commit('The schema is ahead of the snippets');
        repository.git('checkout', '--quiet', 'main');

        const { code, stdout } = await run(repository, ['test', '--path', 'differs']);

        expect(code).toBe(1);
        expect(stdout).toContain('differs    compared: 2 differences                          FAILED\n  ✗ A and B differ\n    expected: schema/ at differs; actual: the database after step 1\n');
        expect(stdout).toMatch(/\nNot proven: the path failed at step 1 of 2, differs\.\n$/);
    });

    // M7.2-AC-10, M7.2-AC-20
    test('refuses a path that goes back in history: a step whose project lacks a snippet that the database has run', async () => {
        const repository = history();

        const { code, stdout } = await run(repository, ['test', '--path', 'v1.3.0,v1.2.0']);

        expect(code).toBe(1);
        expect(stdout).toContain([row('v1.2.0', 'migrated: stopped', 'FAILED'),
            '  ✗ the database has run the snippet 20260622-0900-repair-order-status, which the project at v1.2.0 does not have.',
            '    The database is newer than this revision: a path goes forward in history.', ''].join('\n'));
        expect(stdout).toMatch(/\nNot proven: the path failed at step 2 of 3, v1\.2\.0\.\n$/);
    });

    // M7.2-AC-05
    test('prints a finding of a snippet at a revision with the revision in front of the file, and ends with exit code 1', async () => {
        const repository = history();
        repository.git('checkout', '--quiet', '-b', 'wrong', '1.2.1');
        repository.write({ [REPAIR]: bookshop(REPAIR).replace('      do: |', '      does: |') });
        repository.commit('A snippet with an error');
        repository.git('checkout', '--quiet', 'main');

        const { code, stderr, stdout } = await run(repository, ['test', '--path', 'v1.2.0,wrong']);

        expect(code).toBe(1);
        expect(stderr).toMatch(/^wrong:migrations\/20260622-0900-repair-order-status\.migql\.yaml:\d+:\d+: error: /m);
        expect(stdout).toMatch(/\nNot proven: the path failed at step 2 of 3, wrong\.\n$/);
    });

    // M7.2-AC-06
    test('does not apply the guard of released snippets to a project at a revision: it is history', async () => {
        const repository = history();

        const { code, stderr } = await run(repository, ['test', '--path', 'v1.2.0,v1.2.1']);

        // At 1.2.0 the release file 1.2.1 lists a snippet that has no file yet, and at 1.2.1 a snippet has "changed:".
        expect(code).toBe(0);
        expect(stderr).not.toMatch(/is gone|changed|released snippet/);
    });

    // M7.2-AC-06: the working tree is no history
    test('applies the guard to the working tree, before the first step', async () => {
        const repository = history(each => each.write({ [STATUS]: bookshop(STATUS).replace('where o.status_id is null', 'where o.status_id is null and o.id > 0') }));

        const { code, stdout, stderr } = await run(repository, ['test', '--path', 'v1.2.0']);

        expect(code).toBe(1);
        expect(stdout).toBe('');
        expect(stderr).toMatch(/^migrations\/20260518-1000-order-status\.migql\.yaml:32:5: error: The part "link-status" of the released snippet /m);
    });

    // M7.2-AC-01, M7.2-AC-02
    test('ends with exit code 2 for a revision that git does not know, before any step', async () => {
        const repository = history();

        expect(await run(repository, ['test', '--path', 'v1.2.0,9.9.9'])).toEqual({ code: 2, stdout: '', stderr: 'mig test: git knows no revision "9.9.9". A revision is a tag, a branch or a commit id.\n' });
        expect((await run(repository, ['test', '--path', ''])).stderr).toBe('mig test: --path takes one release or several with commas between them: --path 1.2.0,1.3.0.\n');
        expect((await run(repository, ['test', '--path', 'v1.2.0,,v1.3.0'])).code).toBe(2);
    });

    // M7.2-AC-04
    test('ends with exit code 2 for a revision at which the project file does not exist', async () => {
        const repository = new TestRepository();
        repository.write({ 'README.md': 'no project yet\n' });
        repository.commit('Before the project', 'empty');
        fs.cpSync(BOOKSHOP, repository.folder, { recursive: true });
        repository.commit('The bookshop', '1.3.0');

        const { code, stderr } = await run(repository, ['test', '--path', 'empty']);

        expect(code).toBe(2);
        expect(stderr).toBe('mig test: the revision empty has no migace.yaml in the project folder: the project did not exist then.\n');
    });

    // M7.2-AC-04
    test('reads a project at a revision with the project file and the folders of that revision', async () => {
        const repository = new TestRepository();
        fs.cpSync(BOOKSHOP, repository.folder, { recursive: true });
        repository.remove(EMAIL);
        fs.renameSync(path.join(repository.folder, 'migrations'), path.join(repository.folder, 'changes'));
        repository.write({ 'migace.yaml': 'dialects: [postgresql]\nmigrations: changes\n', [TABLES]: bookshop(TABLES).replace('  email         varchar(255),', '  mail          varchar(255),') });
        repository.commit('The snippets are in changes/', 'old-layout');
        fs.renameSync(path.join(repository.folder, 'changes'), path.join(repository.folder, 'migrations'));
        repository.write({ 'migace.yaml': bookshop('migace.yaml'), [EMAIL]: bookshop(EMAIL), [TABLES]: bookshop(TABLES) });
        repository.commit('The bookshop', '1.3.0');

        const { code, stdout } = await run(repository, ['test', '--path', 'old-layout']);

        expect(code).toBe(0);
        expect(stdout).toContain('old-layout migrated: 9 snippets, 21 parts                   ok\n');
    });

    // M7.2-AC-08
    test('needs --from when the project has more than one baseline, and lists them', async () => {
        const repository = history(each => fs.cpSync(path.join(each.folder, 'baselines/1.0.0'), path.join(each.folder, 'baselines/copy'), { recursive: true }));

        const without = await run(repository, ['test', '--path', 'v1.2.0']);
        const withFrom = await run(repository, ['test', '--path', 'v1.3.0', '--from', 'copy']);

        expect(without).toEqual({ code: 2, stdout: '', stderr: 'mig test: the project has several baselines: 1.0.0, copy. Name the one to start from: --from <baseline>.\n' });
        expect(withFrom.code).toBe(0);
        expect(steps(withFrom.stdout)[0]).toBe(row('copy', 'loaded from baselines/copy/'));
    });

    // M7.2-AC-07
    test('takes the baseline of the working tree, never one of a revision', async () => {
        const repository = history();
        repository.git('checkout', '--quiet', '-b', 'no-baseline', '1.2.1');
        repository.remove('baselines');
        repository.commit('No baseline here');
        repository.git('checkout', '--quiet', 'main');

        expect((await run(repository, ['test', '--path', 'no-baseline'])).code).toBe(0);
    });
});

describe('mig baseline --at', () => {
    const LEDGER = "select name from public.mig_snippet order by name";

    // M7.2-AC-08, M7.2-AC-09, M7.2-AC-11, M7.2-AC-12, M7.2-AC-16
    test('moves the baseline: migrates the old one with the script of the revision, proves it, writes the dump and removes the old baseline', async () => {
        const repository = history();

        const { code, stdout, stderr } = await run(repository, ['baseline', '1.2.1', '--at', '1.2.1']);

        expect(stderr).not.toContain(': error: ');
        expect(code).toBe(0);
        expect(stdout.split('\n').slice(0, 8)).toEqual([
            row('1.0.0', 'loaded from baselines/1.0.0/'),
            row('1.2.1', `step 1 of 1: 1.2.1 at ${short(repository, '1.2.1')}`),
            row('1.2.1', 'migrated: 9 snippets, 21 parts'),
            row('1.2.1', 'test data: customer, order_status, orders, revi…'),
            '  test data: customer, order_status, orders, review',
            row('1.2.1', 'compared: A = B'),
            row('1.2.1', 'run again: nothing left to do'),
            '',
        ]);
        expect(stdout.split('\n').slice(8)).toEqual([
            'wrote baselines/1.2.1/1.2.1.sql',
            `  the baseline 1.0.0, migrated to 1.2.1 at ${short(repository, '1.2.1')}, which is the release 1.2.1`,
            expect.stringMatching(/^ {2}9 snippets ran: 20260302-0900-customer-loyalty, .*, 20260622-0900-repair-order-status$/),
            expect.stringMatching(/^ {2}6 tables, \d+ rows: book \d+, customer \d+, order_item \d+, order_status \d+, orders \d+, review \d+$/),
            'removed baselines/1.0.0/',
            '',
        ]);
        expect(fs.readdirSync(path.join(repository.folder, 'baselines'))).toEqual(['1.2.1']);
        expect((await inDump(path.join(repository.folder, 'baselines/1.2.1/1.2.1.sql'), LEDGER)).map(row => row.name)).toHaveLength(9);
    });

    // M7.5-AC-07, M7.5-AC-04
    test('stops for the bookshop at 1.2.0, between the mistake of order-status and its repair, and writes nothing', async () => {
        const repository = history();

        const { code, stdout, stderr } = await run(repository, ['baseline', '1.2.0', '--at', '1.2.0']);

        expect(code).toBe(1);
        expect(stderr.split('\n').filter(line => !line.includes(': warning: '))).toEqual([
            '',
            'The baseline 1.2.0 is not at a settled state:',
            '  20260622-0900-repair-order-status: it comes after the baseline and asks whether 20260518-1000-order-status, part link-status ran, which the baseline has run. A repair is still to come.',
            '  20260518-1000-order-status: the baseline has run it, and release 1.2.1, which the baseline has not reached, changes it.',
            'A baseline should be a settled state, with its corrections behind it. Choose an older or a later revision for it, or confirm with --accept-unsettled.',
            '',
        ]);
        expect(stdout).toContain(row('1.2.0', 'run again: nothing left to do'));
        expect(stdout.endsWith('\nNot written: the baseline 1.0.0 stays as it is.\n')).toBe(true);
        expect(fs.readdirSync(path.join(repository.folder, 'baselines'))).toEqual(['1.0.0']);
        expect(repository.git('status', '--porcelain')).toBe('');
    });

    // M7.5-AC-04
    test('goes on at 1.2.0 with --accept-unsettled, and prints the signs as a note', async () => {
        const repository = history();

        const { code, stdout } = await run(repository, ['baseline', '1.2.0', '--at', '1.2.0', '--accept-unsettled']);

        expect(code).toBe(0);
        const written = stdout.split('\n');
        const note = written.indexOf('note: the baseline 1.2.0 is not at a settled state:');
        expect(written.slice(note + 1, note + 5)).toEqual([
            expect.stringMatching(/^ {2}20260622-0900-repair-order-status: /), expect.stringMatching(/^ {2}20260518-1000-order-status: /), '', 'wrote baselines/1.2.0/1.2.0.sql']);
        expect(fs.readdirSync(path.join(repository.folder, 'baselines'))).toEqual(['1.2.0']);
    });

    // M7.5-AC-07
    test('has no sign for the bookshop at 1.2.1, where the repair is in', async () => {
        const repository = history();

        const { code, stdout, stderr } = await run(repository, ['baseline', '1.2.1', '--at', '1.2.1']);

        expect(code).toBe(0);
        expect(stdout + stderr).not.toContain('settled');
    });

    // M7.7-AC-15
    test('stops for a revision that is not at a release, names the snippets that no release of the revision lists, and --accept-unsettled does not pass it', async () => {
        const repository = history();
        const STOP = [
            'mig baseline: the revision 1.3.0 is not at a release. No release file of the revision lists:',
            '  20260907-1000-customer-email',
            'A baseline stands at a released state. Give the revision of a release.',
            '',
        ].join('\n');

        const plain = await run(repository, ['baseline', '1.3.0', '--at', '1.3.0']);
        const accepted = await run(repository, ['baseline', '1.3.0', '--at', '1.3.0', '--accept-unsettled']);

        expect(plain).toMatchObject({ code: 1, stdout: '', stderr: STOP });
        expect(accepted).toMatchObject({ code: 1, stdout: '', stderr: STOP });
        expect(fs.readdirSync(path.join(repository.folder, 'baselines'))).toEqual(['1.0.0']);
    });

    // M7.7-AC-15
    test('stops for a revision whose project has no release file yet', async () => {
        const repository = new TestRepository();
        fs.cpSync(BOOKSHOP, repository.folder, { recursive: true });
        const releases = Object.fromEntries(fs.readdirSync(path.join(BOOKSHOP, 'releases')).map(file => [`releases/${file}`, bookshop(`releases/${file}`)]));
        repository.remove('releases').write({ '.gitignore': 'build/\n' });
        repository.commit('Before the first release', 'early');
        repository.write(releases);

        const { code, stderr } = await run(repository, ['baseline', 'early', '--at', 'early']);

        expect(code).toBe(1);
        expect(stderr).toBe('mig baseline: the revision early is not at a release: the project had no release file then.\nA baseline stands at a released state. Give the revision of a release.\n');
    });

    // M7.7-AC-16
    test('takes the release files of the revision as the releases that the baseline has reached: a release that only changes a snippet is no sign at its own revision', async () => {
        const status = (...head: string[]) => ['migration: 20260518-1000-order-status', 'uid: 01JG0000000000000000000002', ...head, 'parts:', '  - add-status:', '      do: alter table orders add column status_id bigint', ''].join('\n');
        const repository = new TestRepository().write({
            'migace.yaml': '', '.gitignore': 'build/\n', 'schema/10-tables.sql': 'create table orders (id bigint primary key, status_id bigint);\n',
            'migrations/20260518-1000-order-status.migql.yaml': status(),
        });
        expect((await run(repository, ['baseline', 'first'])).code).toBe(0);
        expect((await run(repository, ['release', '1.0.0'])).code).toBe(0);
        repository.commit('Release 1.0.0', '1.0.0');
        // Release 1.1.0 has no new snippet: it only records that the snippet got another time stamp, with the reason.
        repository.remove('migrations/20260518-1000-order-status.migql.yaml');
        repository.write({ 'migrations/20260401-0900-order-status.migql.yaml': status('changed: It must run before the import').replace('20260518-1000', '20260401-0900') });
        expect((await run(repository, ['release', '1.1.0'])).code).toBe(0);
        repository.commit('Release 1.1.0', '1.1.0');

        const { code, stdout, stderr } = await run(repository, ['baseline', 'second', '--at', '1.1.0']);

        expect(stdout + stderr).not.toContain('settled');
        expect(code).toBe(0);
        expect(stdout).toContain(', which is the release 1.1.0\n');
    });

    // M7.7-AC-17
    test('makes no such check in a project without release files', async () => {
        const repository = history(each => each.remove('releases'));

        const { code, stdout } = await run(repository, ['baseline', '1.3.0', '--at', '1.3.0']);

        expect(code).toBe(0);
        expect(stdout).toContain('wrote baselines/1.3.0/1.3.0.sql');
        expect(stdout).not.toContain('release');
    });

    // M7.2-AC-16
    test('names the snippets that ran in this move only, when the old baseline has run others before', async () => {
        const repository = history();
        await run(repository, ['baseline', '1.2.0', '--at', '1.2.0', '--accept-unsettled']);

        const { code, stdout } = await run(repository, ['baseline', '1.2.1', '--at', '1.2.1']);

        expect(code).toBe(0);
        expect(stdout).toContain('  the baseline 1.2.0, migrated to 1.2.1 at ');
        expect(stdout).toContain('\n  1 snippet ran: 20260622-0900-repair-order-status\n');
        expect(stdout).toContain('\nremoved baselines/1.2.0/\n');
    });

    test('gives the same file, byte for byte, every time', async () => {
        const repository = history();
        await run(repository, ['baseline', 'one', '--at', '1.2.1', '--keep']);
        await run(repository, ['baseline', 'two', '--at', '1.2.1', '--keep', '--from', '1.0.0']);

        expect(fs.readFileSync(path.join(repository.folder, 'baselines/two/two.sql'), 'utf8')).toBe(fs.readFileSync(path.join(repository.folder, 'baselines/one/one.sql'), 'utf8'));
    });

    // M7.2-AC-15
    test('leaves a baseline from which mig test passes in the working tree, with exactly the snippets that came after the revision', async () => {
        const repository = history();
        await run(repository, ['baseline', '1.2.1', '--at', '1.2.1']);
        const dumps = temporaryFolder();

        const { code, stdout } = await run(repository, ['test', '--dump', dumps]);

        expect(code).toBe(0);
        expect(steps(stdout).slice(1, 3)).toEqual([
            row('1.2.1', 'loaded from baselines/1.2.1/'),
            row('1.2.1', 'migrated: 1 snippet, 1 part'),
        ]);
        expect(await inDump(path.join(dumps, '1.2.1.sql'), "select distinct snippet_name from public.mig_part_run where run_id = (select max(run_id) from public.mig_part_run where state = 'done' and part = 'rename-mail')"))
            .toEqual([{ snippet_name: '20260907-1000-customer-email' }]);
    });

    // M7.2-AC-13
    test('records every part with the checksum of its text at the revision, also a part that was changed afterwards with "changed:"', async () => {
        const repository = history();

        await run(repository, ['baseline', '1.2.0', '--at', '1.2.0', '--accept-unsettled']);

        const [{ checksum }] = await inDump(path.join(repository.folder, 'baselines/1.2.0/1.2.0.sql'), "select checksum from public.mig_part_run where part = 'link-status' and state = 'done'");
        expect(fs.readFileSync(path.join(repository.folder, 'releases/1.2.0.yaml'), 'utf8')).toContain(`link-status: ${(checksum as string).slice(0, 15)},`);
        expect(fs.readFileSync(path.join(repository.folder, 'releases/1.2.1.yaml'), 'utf8')).not.toContain(`link-status: ${(checksum as string).slice(0, 15)},`);
        // The repair part of the working tree finds the orders that the old version left as UNKNOWN.
        expect((await run(repository, ['test'])).code).toBe(0);
    });

    // M7.2-AC-14
    test('has the views, functions and triggers of the revision in the dump', async () => {
        const repository = history();
        repository.git('checkout', '--quiet', '-b', 'old-view', '1.2.1');
        repository.write({ 'schema/110-views.sql': `${fs.readFileSync(path.join(repository.folder, 'schema/110-views.sql'), 'utf8')}\ncreate view v_of_then as select id from customer;\n` });
        repository.commit('A view of then');
        repository.git('checkout', '--quiet', 'main');

        expect((await run(repository, ['baseline', 'then', '--at', 'old-view'])).code).toBe(0);

        const views = await inDump(path.join(repository.folder, 'baselines/then/then.sql'), "select viewname from pg_views where schemaname = 'public' order by 1");
        expect(views.map(row => row.viewname)).toContain('v_of_then');
    });

    // M7.2-AC-12
    test('keeps the old baseline with --keep, and refuses a name that exists unless --replace is given', async () => {
        const repository = history();

        const kept = await run(repository, ['baseline', '1.2.1', '--at', '1.2.1', '--keep']);
        const again = await run(repository, ['baseline', '1.2.1', '--at', '1.2.1', '--from', '1.0.0']);
        const replaced = await run(repository, ['baseline', '1.2.1', '--at', '1.2.1', '--from', '1.0.0', '--replace', '--keep']);

        expect(kept.code).toBe(0);
        expect(kept.stdout).not.toContain('removed');
        expect(fs.readdirSync(path.join(repository.folder, 'baselines')).sort()).toEqual(['1.0.0', '1.2.1']);
        expect(again).toEqual({ code: 2, stdout: '', stderr: 'mig baseline: the baseline 1.2.1 exists already in baselines/1.2.1/. Give another name, or --replace to make it again.\n' });
        expect(replaced.code).toBe(0);
    });

    // M7.2-AC-08
    test('needs --from with more than one baseline', async () => {
        const repository = history(each => fs.cpSync(path.join(each.folder, 'baselines/1.0.0'), path.join(each.folder, 'baselines/copy'), { recursive: true }));

        const { code, stderr } = await run(repository, ['baseline', '1.2.1', '--at', '1.2.1']);

        expect(code).toBe(2);
        expect(stderr).toBe('mig baseline: the project has several baselines: 1.0.0, copy. Name the one to start from: --from <baseline>.\n');
    });

    test('needs a baseline to move', async () => {
        const repository = history(each => each.remove('baselines'));

        expect(await run(repository, ['baseline', '1.2.1', '--at', '1.2.1'])).toEqual({ code: 2, stdout: '', stderr: 'mig baseline: there is no baseline to move. Without --release and --at, mig baseline makes one of the schema of now.\n' });
    });

    // M7.2-AC-10
    test('ends with exit code 1 when the baseline is newer than the revision, and names the snippet', async () => {
        const repository = history();
        await run(repository, ['baseline', '1.2.1', '--at', '1.2.1']);
        const before = repository.state();

        const { code, stdout } = await run(repository, ['baseline', '1.2.0', '--at', '1.2.0']);

        expect(code).toBe(1);
        expect(stdout).toContain('  ✗ the database has run the snippet 20260622-0900-repair-order-status, which the project at 1.2.0 does not have.\n');
        expect(stdout).toMatch(/\nNot written: the baseline 1\.2\.1 could not be migrated to 1\.2\.0\. It stays as it is\.\n$/);
        expect(repository.state()).toEqual(before);
    });

    // M7.2-AC-11
    test('writes nothing and keeps the old baseline when the result differs from the schema of the revision', async () => {
        const repository = history();
        repository.git('checkout', '--quiet', '-b', 'differs', '1.2.1');
        repository.write({ [TABLES]: bookshop(TABLES) });
        repository.commit('The schema is ahead of the snippets');
        repository.git('checkout', '--quiet', 'main');
        const before = repository.state();

        const { code, stdout } = await run(repository, ['baseline', 'ahead', '--at', 'differs']);

        expect(code).toBe(1);
        expect(stdout).toContain('differs    compared: 2 differences                          FAILED\n');
        expect(repository.state()).toEqual(before);
    });

    // M7.3-AC-13
    test('reads the project of a revision with the archive of that revision', async () => {
        const repository = new TestRepository();
        fs.cpSync(BOOKSHOP, repository.folder, { recursive: true });
        // Without release files: a baseline may then stand at any commit, also at one with snippets that are not released.
        repository.remove('releases').write({ '.gitignore': 'build/\n' });
        // A baseline of now, and every snippet that it records in the archive.
        expect((await run(repository, ['baseline', 'now'])).code).toBe(0);
        repository.remove('baselines/1.0.0');
        expect((await run(repository, ['archive'])).stdout).toContain('moved 10 snippets, which the baseline now records as run\n');
        repository.write({
            'migrations/20261001-0900-order-note.migql.yaml': ['migration: 20261001-0900-order-note', 'uid: 01JK0000000000000000000001', 'parts:', '  - add-note:', '      do: alter table orders add column note varchar(200)',
                'testdata:', '  - table: orders', '    fill: all', "    row: { note: 'a note' }", ''].join('\n'),
            [TABLES]: bookshop(TABLES).replace('  status_id   bigint        not null,', '  status_id   bigint        not null,\n  note        varchar(200),'),
        });
        expect(fs.readFileSync(path.join(repository.folder, TABLES), 'utf8')).toContain('note        varchar(200)');
        repository.commit('Archived, and one more snippet', 'archived');
        // The working tree goes on: the archive is emptied again there.
        repository.remove('archive');
        repository.commit('The archive is gone here');

        const { code, stdout } = await run(repository, ['baseline', 'later', '--at', 'archived']);

        expect(stdout).toContain(row('archived', 'migrated: 1 snippet, 1 part'));
        expect(stdout).toContain('  1 snippet ran: 20261001-0900-order-note\n');
        expect(code).toBe(0);
    });

    // M7.2 choice 5
    test('asks no LLM, also when one is configured', async () => {
        const repository = history();

        const { code, stdout, stderr } = await mig(['baseline', '1.2.1', '--at', '1.2.1'], { cwd: repository.folder, env: { ...repository.env, MIGACE_LLM_ENDPOINT: 'http://127.0.0.1:9/v1', MIGACE_LLM_MODEL: 'none' } });

        expect(code).toBe(0);
        expect(stdout + stderr).not.toMatch(/LLM/);
    });

    test('takes --keep, --from only together with --at', async () => {
        const repository = history();

        expect((await run(repository, ['baseline', '1.4.0', '--keep'])).stderr).toBe('mig baseline: --keep, --from and --accept-unsettled belong to --release <release> or --at <revision>, which move the baseline.\n');
        expect((await run(repository, ['baseline', '1.4.0', '--from', '1.0.0'])).code).toBe(2);
    });

    // M7.2-AC-17
    test('is not asked for: mig baseline without --at makes a baseline of the schema of now, as before', async () => {
        const repository = history();

        const { code, stdout } = await run(repository, ['baseline', '1.3.0']);

        expect(code).toBe(0);
        expect(stdout).toMatch(/^wrote baselines\/1\.3\.0\/1\.3\.0\.sql\n {2}6 tables, 9 rows: book, customer, order_item, order_status, orders, review\n/);
        expect(fs.readdirSync(path.join(repository.folder, 'baselines')).sort()).toEqual(['1.0.0', '1.3.0']);
    });

    // M7.9-AC-05
    test('stops when it would move the baseline of the dumps behind the HA baseline, and moves it up to there', async () => {
        const repository = history(each => {
            for (const release of ['1.1.0', '1.1.1', '1.2.0', '1.2.1']) {
                each.write({ [`releases/${release}.yaml`]: bookshop(`releases/${release}.yaml`).replace('based-on:', 'ha-relevant: true\nbased-on:') });
            }
            each.write({ 'migace.yaml': `${bookshop('migace.yaml')}ha:\n  enabled: true\n  baseline: 1.2.0\n` });
        });
        const before = repository.state();

        const { code, stdout, stderr } = await run(repository, ['baseline', '1.2.1', '--at', '1.2.1']);

        expect(code).toBe(2);
        expect(stdout).toBe('');
        expect(stderr).toBe('mig baseline: the baseline would be newer than the HA baseline 1.2.0: it has run 20260622-0900-repair-order-status, which the release 1.2.0 does not have. '
            + 'The proof starts every walk at the baseline of the dumps. Move the HA baseline first: mig ha-baseline <release>.\n');
        expect(repository.state()).toEqual(before);

        // The release 1.2.0 itself has the mistake that 1.2.1 repairs, so the baseline there is not at a settled state.
        const upTo = await run(repository, ['baseline', '1.2.0', '--at', '1.2.0', '--accept-unsettled']);
        expect(upTo.stderr).not.toContain('HA baseline');
        expect(upTo.code).toBe(0);
    });

});
