import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { loadProject, type Problem } from '../../src/project.js';
import { toRelease } from '../../src/releases/guard.js';
import { CHANGED_WITHOUT_EFFECT, guardSnippets, RELEASED_PART, RELEASED_SNIPPET_GONE } from '../../src/releases/project-guard.js';
import { writeReleaseFile } from '../../src/releases/release-file.js';
import { readReleases } from '../../src/releases/releases.js';
import { lines } from '../support.js';
import { temporaryFolder } from '../../../tools/testing/temporary-folder.js';

const folders: string[] = [];

afterEach(() => {
    for (const folder of folders.splice(0)) {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});

/** A project folder with `migrations/` and `releases/`. */
function projectWith(files: Record<string, string>): string {
    const folder = temporaryFolder('migql-guard-');
    folders.push(folder);
    fs.mkdirSync(path.join(folder, 'migrations'));
    write(folder, files);
    return folder;
}

function write(folder: string, files: Record<string, string>): void {
    for (const [file, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
        fs.writeFileSync(path.join(folder, file), text);
    }
}

const load = (folder: string) => loadProject(path.join(folder, 'migrations'), { releases: path.join(folder, 'releases') });

/** Writes the release file of a version, as `mig release` does. */
async function release(folder: string, version: string): Promise<void> {
    const project = await load(folder);
    expect(project.problems.filter(problem => problem.severity === 'error')).toEqual([]);
    const listed = toRelease(guardSnippets(project.snippets), readReleases(path.join(folder, 'releases')).set);
    write(folder, { [`releases/${version}.yaml`]: writeReleaseFile({ release: version, date: '2026-03-20', ...listed }) });
}

const ORDERS = 'migrations/20260518-1000-order-status.migql.yaml';
const orders = (...parts: string[]) => lines('migration: 20260518-1000-order-status', 'uid: 01JG1D5R8Y3B6F9J2L4N7Q0T3W', ...parts);
const ADD = ['  - add-column:', '      do: alter table orders add column status_id bigint'];
const LINK = ['  - link-status:', '      do: update orders set status_id = 1 where status_id is null'];
const PARTS = ['parts:', ...ADD, ...LINK];

const shown = (problems: Problem[]) => problems.map(each => `${each.file}:${each.line}:${each.column}: ${each.severity}: ${each.message}`);

async function released(...parts: string[]): Promise<string> {
    const folder = projectWith({ [ORDERS]: orders(...parts) });
    await release(folder, '1.2.0');
    return folder;
}

describe('The guard of released snippets in a project', () => {
    // M7.1-AC-10
    test('has no finding for a snippet that is as it was released', async () => {
        const folder = await released(...PARTS);

        expect((await load(folder)).problems).toEqual([]);
    });

    // M7.1-AC-10
    test('reports an edited part of a released snippet as a warning at the part, with the code of the guard', async () => {
        const folder = await released(...PARTS);
        write(folder, { [ORDERS]: orders('parts:', ...ADD, LINK[0], '      do: update orders set status_id = 2 where status_id is null') });

        const { problems } = await load(folder);

        expect(shown(problems)).toEqual(['20260518-1000-order-status.migql.yaml:6:5: warning: The part "link-status" of the released snippet 20260518-1000-order-status (01JG1D5R8Y3B6F9J2L4N7Q0T3W) '
            + 'differs from what release 1.2.0 shipped. Undo the edit, or if the change is intended add "changed: <reason>" to the snippet.\n'
            + '  release 1.2.0 (-) and the file (+):\n'
            + '    -     do: update orders set status_id = 1 where status_id is null\n'
            + '    +     do: update orders set status_id = 2 where status_id is null']);
        expect(problems.map(each => each.code)).toEqual([RELEASED_PART]);
    });

    // M7.11-AC-05
    test('compares an edited part that got another name with the part of its former name, and one of a block of several lines line by line', async () => {
        const block = (value: number) => ['      do: |', '        update orders', `        set status_id = ${value}`, '        where status_id is null'];
        const folder = await released('parts:', ...ADD, LINK[0], ...block(1));
        write(folder, { [ORDERS]: orders('parts:', ...ADD, '  - set-status:', '      former-names: [link-status]', ...block(2)) });

        const { problems } = await load(folder);

        expect(problems.map(each => each.message.split('\n').slice(1))).toEqual([[
            '  release 1.2.0 (-) and the file (+):', '    - - link-status:', '    + - set-status:', '    +     former-names: [link-status]', '    -       set status_id = 1', '    +       set status_id = 2',
        ]]);
    });

    // M7.11-AC-05
    test('shows no comparison where the release file is of the form before, which does not have the snippet', async () => {
        const folder = await released(...PARTS);
        const file = path.join(folder, 'releases/1.2.0.yaml');
        const checksums = /^ {2}01JG1D5R8Y3B6F9J2L4N7Q0T3W: .*$/m.exec(fs.readFileSync(file, 'utf8'))![0];
        fs.writeFileSync(file, lines('release: 1.2.0', 'date: 2026-03-20', 'based-on: []', 'snippets:', checksums));
        write(folder, { [ORDERS]: orders('parts:', ...ADD, LINK[0], '      do: update orders set status_id = 2 where status_id is null') });

        const { problems } = await load(folder);

        expect(problems.map(each => each.message)).toEqual([expect.stringMatching(/^The part "link-status" .* to the snippet\.$/)]);
    });

    // M7.1-AC-11
    test('reports a part that was added to a released snippet at the part, and a missing one at the name of the snippet', async () => {
        const folder = await released(...PARTS);
        write(folder, { [ORDERS]: orders('parts:', ...ADD, '  - more:', '      do: delete from orders') });

        const { problems } = await load(folder);

        expect(shown(problems)).toEqual([
            expect.stringMatching(/^20260518-1000-order-status\.migql\.yaml:1:12: warning: The part "link-status" is missing from the released snippet 20260518-1000-order-status \(01JG1D5R8Y3B6F9J2L4N7Q0T3W\): release 1\.2\.0 shipped it\. /),
            expect.stringMatching(/^20260518-1000-order-status\.migql\.yaml:6:5: warning: The part "more" was added to the released snippet 20260518-1000-order-status \(01JG1D5R8Y3B6F9J2L4N7Q0T3W\): release 1\.2\.0 shipped the snippet without it\. /),
        ]);
        expect(problems.map(each => each.code)).toEqual([RELEASED_PART, RELEASED_PART]);
    });

    // M7.1-AC-11
    test('takes a part that was renamed with former-names as the same part', async () => {
        const folder = await released(...PARTS);
        write(folder, { [ORDERS]: orders('parts:', ...ADD, '  - link:', '      former-names: link-status', LINK[1]) });

        expect((await load(folder)).problems).toEqual([]);
    });

    // M7.1-AC-12
    test.each([
        ['white space and comments', ['parts:', '', '  # the column first', ...ADD, '', '  - link-status:', '      # then the rows', '      do:   update   orders  SET status_id=1   WHERE status_id is null   ']],
        ['a doc', ['doc: Orders get their status from a table', 'parts:', ADD[0], '      doc: Adds the column', ADD[1], ...LINK]],
        ['retired', ['retired: The status moved again', 'parts:', ...ADD, LINK[0], '      retired: No longer needed', LINK[1]]],
        ['batch', ['parts:', ...ADD, ...LINK, '      batch: 1000']],
        ['expect-rows', ['parts:', ...ADD, ...LINK, '      expect-rows: { at-most: 50 }']],
        ['verify-before and verify-after', ['parts:', ...ADD, ...LINK, '      verify-before:', '        - exists: select 1 from orders', '      verify-after:', '        - none: select 1 from orders where status_id is null']],
        ['test data', ['parts:', ...ADD, ...LINK, 'testdata:', '  - table: orders', '    row: { id: 1 }']],
    ])('lets %s of a released snippet change freely', async (_, changed) => {
        const folder = await released(...PARTS);
        write(folder, { [ORDERS]: orders(...changed) });

        expect((await load(folder)).problems.filter(each => each.code === RELEASED_PART)).toEqual([]);
    });

    // M7.1-AC-13
    test('reports a released snippet whose file is gone at the release file', async () => {
        const folder = await released(...PARTS);
        fs.rmSync(path.join(folder, ORDERS));

        const { problems } = await load(folder);

        expect(shown(problems)).toEqual(['../releases/1.2.0.yaml:7:3: error: The snippet 20260518-1000-order-status (01JG1D5R8Y3B6F9J2L4N7Q0T3W) is gone: release 1.2.0 shipped it, '
            + 'and no snippet file has this uid. A released snippet is never deleted. Put the file back, and give it "retired: <reason>" if it must not run any more.']);
        expect(problems[0].code).toBe(RELEASED_SNIPPET_GONE);
    });

    // M7.1-AC-14
    test('lets a snippet that no release lists be edited, renamed and deleted freely', async () => {
        const folder = await released(...PARTS);
        const other = (name: string, statement: string) => lines(`migration: ${name}`, 'uid: 01JH0000000000000000000000', 'parts:', '  - p:', `      do: ${statement}`);
        write(folder, { 'migrations/20260601-0900-more.migql.yaml': other('20260601-0900-more', 'delete from orders') });
        expect((await load(folder)).problems).toEqual([]);

        write(folder, { 'migrations/20260601-0900-more.migql.yaml': other('20260601-0900-more', 'delete from orders where id = 1') });
        expect((await load(folder)).problems).toEqual([]);

        fs.rmSync(path.join(folder, 'migrations/20260601-0900-more.migql.yaml'));
        write(folder, { 'migrations/20260602-0900-other.migql.yaml': other('20260602-0900-other', 'delete from orders') });
        expect((await load(folder)).problems).toEqual([]);

        fs.rmSync(path.join(folder, 'migrations/20260602-0900-other.migql.yaml'));
        expect((await load(folder)).problems).toEqual([]);
    });

    // M7.1-AC-15
    test('reports a release file that cannot be read as an error with its place, and guards with the other files', async () => {
        const folder = await released(...PARTS);
        write(folder, { 'releases/1.3.0.yaml': lines('release: 1.3.0', 'date: 2026-04-01', 'based-on: [1.2.0, 1.1.0]', 'snippets: {}'), 'releases/broken.yaml': 'release: [' });

        const { problems } = await load(folder);

        expect(shown(problems)).toEqual([
            '../releases/1.3.0.yaml:3:19: error: The release 1.3.0 builds on the release 1.1.0, and there is no file 1.1.0.yaml.',
            expect.stringMatching(/^\.\.\/releases\/broken\.yaml:\d+:\d+: error: /),
        ]);
    });

    // M7.1-AC-17
    test('passes the edited parts of a snippet that says why it changed', async () => {
        const folder = await released(...PARTS);
        write(folder, { [ORDERS]: orders('changed: Status 1 was wrong for old orders', 'parts:', ...ADD, LINK[0], '      do: update orders set status_id = 2 where status_id is null') });

        expect((await load(folder)).problems).toEqual([]);
    });

    // M7.11 choice 1
    test('gives the next release the text of such a snippet without the line of its reason: the copy is the file as it is after the release', async () => {
        const folder = await released(...PARTS);
        const changed = orders('changed: Status 1 was wrong for old orders', 'parts:', ...ADD, LINK[0], '      do: update orders set status_id = 2 where status_id is null');
        write(folder, { [ORDERS]: changed });
        const project = await load(folder);

        const listed = toRelease(guardSnippets(project.snippets), readReleases(path.join(folder, 'releases')).set);

        expect([...listed.texts]).toEqual([['01JG1D5R8Y3B6F9J2L4N7Q0T3W', changed.replace('changed: Status 1 was wrong for old orders\n', '')]]);
    });

    // M7.11-AC-05
    test('compares the lines of the edited part only: of two edited parts, each message has its own lines', async () => {
        const folder = await released(...PARTS);
        write(folder, { [ORDERS]: orders('parts:', '  - add-column:', '      do: alter table orders add column status_id integer', LINK[0], '      do: update orders set status_id = 2 where status_id is null') });

        const { problems } = await load(folder);

        expect(problems.map(each => each.message.split('\n').slice(1))).toEqual([
            ['  release 1.2.0 (-) and the file (+):', '    -     do: alter table orders add column status_id bigint', '    +     do: alter table orders add column status_id integer'],
            ['  release 1.2.0 (-) and the file (+):', '    -     do: update orders set status_id = 1 where status_id is null', '    +     do: update orders set status_id = 2 where status_id is null'],
        ]);
    });

    // M7.1-AC-17
    test.each([['changed:'], ['changed:   '], ['changed: |', '  ']])('does not pass a "changed" without a text: %s', async (...changed) => {
        const folder = await released(...PARTS);
        write(folder, { [ORDERS]: orders(...changed, 'parts:', ...ADD, LINK[0], '      do: update orders set status_id = 2 where status_id is null') });

        const { problems } = await load(folder);

        expect(problems.map(each => `${each.severity} ${each.code}: ${each.message.split('\n')[0]}`)).toEqual([`warning ${RELEASED_PART}: The part "link-status" of the released snippet 20260518-1000-order-status (01JG1D5R8Y3B6F9J2L4N7Q0T3W) `
            + 'differs from what release 1.2.0 shipped. The reason is missing: write it behind "changed:", or undo the edit.']);
    });

    // M7.1-AC-20
    test('warns about a "changed" on a snippet that is not released, or that has no edited part', async () => {
        const folder = await released(...PARTS);
        write(folder, {
            [ORDERS]: orders('changed: A reason', ...PARTS),
            'migrations/20260601-0900-more.migql.yaml': lines('migration: 20260601-0900-more', 'uid: 01JH0000000000000000000000', 'changed: Another reason', 'parts:', '  - p:', '      do: delete from orders'),
        });

        const { problems } = await load(folder);

        expect(shown(problems)).toEqual([
            '20260518-1000-order-status.migql.yaml:3:1: warning: "changed" has no effect: neither a part nor the name of the snippet 20260518-1000-order-status (01JG1D5R8Y3B6F9J2L4N7Q0T3W) differs from what was released. Remove the line.',
            '20260601-0900-more.migql.yaml:3:1: warning: "changed" has no effect: no release lists the snippet 20260601-0900-more (01JH0000000000000000000000), so it can be edited freely. Remove the line.',
        ]);
        expect(problems.map(each => each.code)).toEqual([CHANGED_WITHOUT_EFFECT, CHANGED_WITHOUT_EFFECT]);
    });

    // M7.1-AC-22
    test('knows a released snippet by its uid: with another time stamp it is the same snippet, and the move is a finding at its first line', async () => {
        const first = lines('migration: 20260401-0830-orders-index', 'uid: 01JFM8W1Y3A5C7E9G1J3L5N7Q9', 'parts:', '  - index:', '      do: create index ix_orders on orders (customer_id)');
        const folder = projectWith({ [ORDERS]: orders(...PARTS), 'migrations/20260401-0830-orders-index.migql.yaml': first });
        await release(folder, '1.2.0');

        fs.rmSync(path.join(folder, ORDERS));
        write(folder, { 'migrations/20260301-0900-order-status.migql.yaml': orders(...PARTS).replace('20260518-1000', '20260301-0900') });
        const project = await load(folder);

        // M7.7-AC-02, M7.7-AC-07: the snippet is not gone and not new, and its other name is noticed like an edit.
        expect(shown(project.problems)).toEqual(['20260301-0900-order-status.migql.yaml:1:12: warning: The released snippet 20260301-0900-order-status (01JG1D5R8Y3B6F9J2L4N7Q0T3W) '
            + 'has another name than the one that release 1.2.0 shipped: 20260518-1000-order-status. The time stamp in the name decides the order in which a database runs the snippets. '
            + 'Give the file its released name back, or if the change is intended add "changed: <reason>" to the snippet.']);
        expect(project.problems[0].code).toBe(RELEASED_PART);
        expect(project.files).toEqual(['20260301-0900-order-status.migql.yaml', '20260401-0830-orders-index.migql.yaml']);
    });

    // M7.7-AC-03, M7.7-AC-07
    test('passes a released snippet with another time stamp that says why', async () => {
        const folder = await released(...PARTS);
        fs.rmSync(path.join(folder, ORDERS));
        write(folder, { 'migrations/20260301-0900-order-status.migql.yaml': orders('changed: It must run before the import of the orders', ...PARTS).replace('20260518-1000', '20260301-0900') });

        expect((await load(folder)).problems).toEqual([]);
    });

    // M7.7-AC-09
    test('takes a change from a main name of a function to an alias in a released part as an edit, like any other', async () => {
        const fill = (call: string) => ['parts:', '  - fill:', `      do: update orders set status_id = ${call} where status_id is null`];
        const folder = await released(...fill('coalesce(status_id, 1)'));
        write(folder, { [ORDERS]: orders(...fill('nvl(status_id, 1)')) });

        const { problems } = await load(folder);

        expect(problems.map(each => `${each.severity} ${each.code}: ${each.message.slice(0, 44)}`)).toEqual([`warning ${RELEASED_PART}: The part "fill" of the released snippet 2026`]);
    });

    // M7.7-AC-04
    test('compares a snippet in the archive by its name in the same way: the folder does not count', async () => {
        const folder = await released(...PARTS);
        const text = fs.readFileSync(path.join(folder, ORDERS), 'utf8');
        fs.rmSync(path.join(folder, ORDERS));
        write(folder, { 'archive/2026/20260518-1000-order-status.migql.yaml': text });
        const archive = path.join(folder, 'archive');

        expect((await loadProject(path.join(folder, 'migrations'), { releases: path.join(folder, 'releases'), archive })).problems).toEqual([]);

        fs.renameSync(path.join(archive, '2026/20260518-1000-order-status.migql.yaml'), path.join(archive, '2026/20260301-0900-order-status.migql.yaml'));
        fs.writeFileSync(path.join(archive, '2026/20260301-0900-order-status.migql.yaml'), text.replace('20260518-1000', '20260301-0900'));
        const moved = await loadProject(path.join(folder, 'migrations'), { releases: path.join(folder, 'releases'), archive });

        expect(moved.problems.map(each => `${each.severity} ${each.code}: ${each.message.slice(0, 62)}`)).toEqual([`warning ${RELEASED_PART}: The released snippet 20260301-0900-order-status (01JG1D5R8Y3B6`]);
    });

    // M7.1-AC-23
    test('leaves a snippet without a uid, and two snippets with one uid, to the errors that exist for them', async () => {
        const folder = await released(...PARTS);
        write(folder, {
            'migrations/20260601-0900-none.migql.yaml': lines('migration: 20260601-0900-none', 'parts:', '  - p:', '      do: delete from orders'),
            'migrations/20260602-0900-twin.migql.yaml': orders(...PARTS).replace('20260518-1000-order-status', '20260602-0900-twin'),
        });

        const { problems } = await load(folder);

        expect(problems.map(each => `${each.file}: ${each.severity}: ${each.message.slice(0, 37)}`)).toEqual([
            '20260518-1000-order-status.migql.yaml: error: The uid "01JG1D5R8Y3B6F9J2L4N7Q0T3W" ',
            '20260602-0900-twin.migql.yaml: error: The uid "01JG1D5R8Y3B6F9J2L4N7Q0T3W" ',
        ]);
    });

    // A language server and a command that loads twice read the release files again with every build.
    test('reads the release files again when the project is read again', async () => {
        const folder = await released(...PARTS);
        const project = await load(folder);
        expect(project.problems).toEqual([]);

        fs.rmSync(path.join(folder, 'releases/1.2.0.yaml'));
        write(folder, { [ORDERS]: orders('parts:', ...ADD) });
        await project.refresh();
        expect(project.problems).toEqual([]);

        write(folder, { [ORDERS]: orders(...PARTS) });
        await project.refresh();
        await release(folder, '1.2.0');
        write(folder, { [ORDERS]: orders('parts:', ...ADD) });
        await project.refresh();
        expect(project.problems.map(each => each.code)).toEqual([RELEASED_PART]);
    });

    // M7.1-AC-16
    test('says that MIG-Ace itself may be wrong when released parts of many snippets differ at once', async () => {
        const name = (index: number) => `2026060${index}-0900-s${index}`;
        const one = (index: number, statement: string) => lines(`migration: ${name(index)}`, `uid: 01JH000000000000000000000${index}`, 'parts:', '  - p:', `      do: ${statement}`);
        const all = [1, 2, 3, 4, 5];
        const folder = projectWith(Object.fromEntries(all.map(index => [`migrations/${name(index)}.migql.yaml`, one(index, 'delete from orders')])));
        await release(folder, '1.0.0');
        write(folder, Object.fromEntries(all.map(index => [`migrations/${name(index)}.migql.yaml`, one(index, 'delete from orders where id > 0')])));

        const { problems } = await load(folder);

        expect(problems).toHaveLength(5);
        for (const problem of problems) {
            expect(problem.message.split('\n')).toEqual([
                expect.stringMatching(/Released parts of 5 snippets differ at once\. If nobody edited them, this may be a defect of MIG-Ace in the rule v1 of the checksums: please report it\.$/),
                '  release 1.0.0 (-) and the file (+):', '    -     do: delete from orders', '    +     do: delete from orders where id > 0',
            ]);
        }
    });
});

describe('The folder of the releases', () => {
    // M7.1-AC-02: the language server has no settings of a command, so it reads the project file
    test('is releases/ beside the project file above a snippet, when nobody names it', async () => {
        const folder = await released(...PARTS);
        write(folder, { 'migace.yaml': 'dialects: [postgresql]\n', [ORDERS]: orders('parts:', ...ADD) });

        const { problems } = await loadProject(path.join(folder, 'migrations'));

        expect(problems.map(each => each.code)).toEqual([RELEASED_PART]);
    });

    // M7.1-AC-02
    test('is the folder of the setting "releases" of the project file', async () => {
        const folder = await released(...PARTS);
        fs.renameSync(path.join(folder, 'releases'), path.join(folder, 'shipped'));
        write(folder, { 'migace.yaml': 'releases: shipped/\n', [ORDERS]: orders('parts:', ...ADD) });

        const { problems } = await loadProject(path.join(folder, 'migrations'));

        expect(problems.map(each => each.code)).toEqual([RELEASED_PART]);
    });

    test('is releases/ when the project file cannot be read or gives no folder: its errors are the matter of the commands', async () => {
        for (const content of ['releases: [', 'releases: 7\n', 'releases: "  "\n', '']) {
            const folder = await released(...PARTS);
            write(folder, { 'migace.yaml': content, [ORDERS]: orders('parts:', ...ADD) });

            expect((await loadProject(path.join(folder, 'migrations'))).problems.map(each => each.code), content).toEqual([RELEASED_PART]);
        }
    });

    test('is not looked for where no project file is: then nothing is guarded', async () => {
        const folder = await released(...PARTS);
        write(folder, { [ORDERS]: orders('parts:', ...ADD) });

        expect((await loadProject(path.join(folder, 'migrations'))).problems).toEqual([]);
    });
});
