import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { TestRepository } from './git-support.js';
import { mig } from './support.js';

const snippet = (name: string, uid: string, ...parts: string[]) => [
    `migration: ${name}`, `uid: ${uid}`, 'parts:', ...parts, 'testdata:', '  - table: orders', '    fill: all', '  - table: orders', '    fill: required',
].join('\n') + '\n';
const part = (name: string, sql: string) => [`  - ${name}:`, `      do: ${sql}`];
const NOTE = 'migrations/20260302-0900-order-note.migql.yaml';
const SHIP_BY = 'migrations/20260518-1000-order-ship-by.migql.yaml';
const SHIP_BY_UID = '01JG0000000000000000000002';
const shipBy = (mark: string) => snippet('20260518-1000-order-ship-by', SHIP_BY_UID, ...part('add-ship-by', 'alter table orders add column ship_by date'), ...part('mark', `update orders set note = '${mark}'`));
const TABLES = 'schema/10-tables.sql';
const VIEWS = 'schema/20-views.sql';
const orders = (...more: string[]) => `create table orders (\n  id bigint primary key,\n  total integer not null,\n  note varchar(200)${more.map(each => `,\n  ${each}`).join('')}\n);\n`;
const view = (columns: string) => `-- What the shop shows of an order.\ncreate view v_orders as select ${columns} from orders;\ncomment on view v_orders is 'For the shop';\n`;
/** A release file in the form before the releases kept what they shipped: with the checksums only. */
const inTheFormBefore = (text: string) => text.replace('format: 2\n', '').replace('\nchecksums:', '\nsnippets:').replace(/\n(?:digests|objects):[^]*$/, '\n');

const run = (repository: TestRepository, args: string[]) => mig(args, { cwd: repository.folder, env: repository.env });
const read = (repository: TestRepository, name: string) => fs.readFileSync(path.join(repository.folder, name), 'utf8');
const short = (repository: TestRepository, revision: string) => repository.git('rev-parse', revision).trim().slice(0, 7);

/**
 * A project from before the releases kept what they shipped, with its history in git: the releases 1.0.0 and 1.1.0,
 * each with a tag and a release file of the form before. `written` has the files as `mig release` writes them now.
 * After 1.1.0 the snippet of 1.1.0 and the view were edited and committed as `later`.
 */
async function history(ha = false): Promise<{ repository: TestRepository, written: Record<string, string> }> {
    const repository = new TestRepository();
    const written: Record<string, string> = {};
    const release = async (version: string) => {
        const done = await run(repository, ['release', version, ...(ha ? ['--ha-relevant'] : [])]);
        expect(done).toMatchObject({ code: 0, stderr: '' });
        written[version] = read(repository, `releases/${version}.yaml`);
        repository.write({ [`releases/${version}.yaml`]: inTheFormBefore(written[version]) });
        repository.commit(`Release ${version}`, `v${version}`);
    };
    repository.write({ 'migace.yaml': ha ? 'ha:\n  enabled: true\n' : '', '.gitignore': 'build/\n', [TABLES]: orders(), [VIEWS]: view('id'),
        [NOTE]: snippet('20260302-0900-order-note', '01JG0000000000000000000001', ...part('add-note', 'alter table orders add column note varchar(200)')) });
    await release('1.0.0');
    repository.write({ [TABLES]: orders('ship_by date'), [VIEWS]: view('id, ship_by'), [SHIP_BY]: shipBy('as 1.1.0 shipped it'), ...(ha ? { 'migace.yaml': 'ha:\n  enabled: true\n  baseline: 1.0.0\n' } : {}) });
    await release('1.1.0');
    repository.write({ [VIEWS]: view('id, ship_by, total'), [SHIP_BY]: shipBy('as it is later') });
    repository.commit('Later', 'later');
    return { repository, written };
}

// M7.11-AC-09
describe('mig release <version> --at <revision>', () => {
    test('completes a release file of the form before from the revision of the release: the file is what mig release writes today', async () => {
        const { repository, written } = await history();
        const before = repository.state();

        const { code, stdout, stderr } = await run(repository, ['release', '1.1.0', '--at', 'v1.1.0']);

        expect(stderr).toBe('');
        expect(code).toBe(0);
        expect(stdout).toBe(`completed releases/1.1.0.yaml from v1.1.0 at ${short(repository, 'v1.1.0')}\n  1 snippet\n    20260518-1000-order-ship-by, 2 parts\n  1 view, function, procedure or trigger\n`);
        expect(read(repository, 'releases/1.1.0.yaml')).toBe(written['1.1.0']);
        expect(read(repository, 'releases/1.1.0.yaml')).toContain("'as 1.1.0 shipped it'");
        const after = repository.state();
        expect(after.head).toBe(before.head);
        expect(Object.keys(after.files).filter(name => after.files[name] !== before.files[name])).toEqual(['releases/1.1.0.yaml']);
    });

    test('lets the guard show what changed in a released snippet, without git, from then on', async () => {
        const { repository } = await history();
        const noGit = { PATH: path.join(os.tmpdir(), 'migace-no-such-folder') };
        const compile = () => mig(['compile'], { cwd: repository.folder, env: noGit });
        const comparison = '  release 1.1.0 (-) and the file (+):\n';
        expect((await compile()).stderr).not.toContain(comparison);

        expect((await run(repository, ['release', '1.1.0', '--at', 'v1.1.0'])).code).toBe(0);

        expect((await compile()).stderr).toContain(`${comparison}    -     do: update orders set note = 'as 1.1.0 shipped it'\n    +     do: update orders set note = 'as it is later'\n`);
    });

    test('changes nothing and names the snippet when the revision gives another checksum than the release file records, or does not have the snippet', async () => {
        const { repository } = await history();
        const before = repository.state();

        const later = await run(repository, ['release', '1.1.0', '--at', 'later']);
        const earlier = await run(repository, ['release', '1.1.0', '--at', 'v1.0.0']);

        expect(later.code).toBe(1);
        expect(later.stdout).toBe('');
        expect(later.stderr).toBe([
            'mig release: the revision later is not the release 1.1.0:',
            `  the snippet 20260518-1000-order-ship-by (${SHIP_BY_UID}) gives another checksum for the part "mark" than releases/1.1.0.yaml records`,
            'Nothing was changed. Give the revision at which the release was made, such as its tag.',
            '',
        ].join('\n'));
        expect(earlier.code).toBe(1);
        expect(earlier.stderr).toContain(`\n  the revision has no snippet 20260518-1000-order-ship-by (${SHIP_BY_UID}), which releases/1.1.0.yaml records\n`);
        expect(repository.state()).toEqual(before);
    });

    test('names a snippet that has another name or one part more at the revision', async () => {
        const { repository } = await history();
        const moved = 'migrations/20260519-1000-order-ship-by.migql.yaml';
        repository.write({ [moved]: shipBy('as 1.1.0 shipped it').replace('20260518-1000', '20260519-1000') }).remove(SHIP_BY).commit('Another name', 'renamed');
        repository.remove(moved).write({ [SHIP_BY]: shipBy('as 1.1.0 shipped it').replace('testdata:', `${part('more', 'delete from orders where id < 0').join('\n')}\ntestdata:`) }).commit('A part more', 'more');

        const renamed = await run(repository, ['release', '1.1.0', '--at', 'renamed']);
        const more = await run(repository, ['release', '1.1.0', '--at', 'more']);

        expect(renamed.stderr).toContain(`\n  the snippet 20260518-1000-order-ship-by (${SHIP_BY_UID}) has the name 20260519-1000-order-ship-by at the revision\n`);
        expect(more.stderr).toContain(`\n  the snippet 20260518-1000-order-ship-by (${SHIP_BY_UID}) gives another checksum for the part "more" than releases/1.1.0.yaml records\n`);
        expect([renamed.code, more.code]).toEqual([1, 1]);
    });

    test('checks the views and functions of the revision against the digests of a release file that has them', async () => {
        const { repository, written } = await history(true);
        expect(read(repository, 'releases/1.1.0.yaml')).toMatch(/\ndefinitions:\n {2}view v_orders: v1:[0-9a-f]{12}\n$/);

        const later = await run(repository, ['release', '1.1.0', '--at', 'later']);
        const right = await run(repository, ['release', '1.1.0', '--at', 'v1.1.0']);

        expect(later.stderr).toContain('\n  the view v_orders has another definition than releases/1.1.0.yaml records\n');
        expect(right).toMatchObject({ code: 0, stderr: '' });
        expect(read(repository, 'releases/1.1.0.yaml')).toBe(written['1.1.0']);
    });

    test('with --dry-run does every check and writes nothing', async () => {
        const { repository } = await history();
        const before = repository.state();

        const { code, stdout } = await run(repository, ['release', '1.1.0', '--at', 'v1.1.0', '--dry-run']);

        expect(code).toBe(0);
        expect(stdout).toMatch(/^would complete releases\/1\.1\.0\.yaml from v1\.1\.0 at [0-9a-f]{7}\n[^]*\nNothing was written\.\n$/);
        expect(repository.state()).toEqual(before);
    });

    test('is for a release file that exists and is of the form before', async () => {
        const { repository } = await history();
        await run(repository, ['release', '1.1.0', '--at', 'v1.1.0']);
        const before = repository.state();

        const again = await run(repository, ['release', '1.1.0', '--at', 'v1.1.0']);
        const none = await run(repository, ['release', '1.5.0', '--at', 'v1.1.0']);

        expect(again).toMatchObject({ code: 0, stdout: 'releases/1.1.0.yaml keeps its snippets and its views, functions, procedures and triggers already.\n' });
        expect(none.code).toBe(2);
        expect(none.stderr).toBe('mig release: --at completes the file of a release that exists, and there is no releases/1.5.0.yaml. Without --at, mig release writes the release of the working tree.\n');
        expect(repository.state()).toEqual(before);
    });
});
