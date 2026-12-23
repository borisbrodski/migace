import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { folderWith, mig } from './support.js';

/**
 * The commands that read what a release shipped from its release file: no git is there. Every command of this file
 * runs in a folder that is no repository, with a PATH on which no git is found: a command that asked git would stop.
 */
const NO_GIT = { PATH: path.join(os.tmpdir(), 'migace-no-such-folder') };
const run = (args: string[], folder: string) => mig(args, { cwd: folder, env: NO_GIT });

const snippet = (name: string, uid: string, ...parts: string[]) => [
    `migration: ${name}`, `uid: ${uid}`, 'parts:', ...parts, 'testdata:', '  - table: orders', '    fill: all', '  - table: orders', '    fill: required',
].join('\n') + '\n';
const part = (name: string, sql: string) => [`  - ${name}:`, `      do: ${sql}`];
const file = (name: string) => `migrations/${name}.migql.yaml`;
const NOTE = '20260302-0900-order-note';
const SHIP_BY = '20260518-1000-order-ship-by';
const GIFT = '20260601-0900-order-gift';
const SHIP_BY_UID = '01JG0000000000000000000002';
const shipBy = (mark: string, ...more: string[]) => snippet(SHIP_BY, [SHIP_BY_UID, ...more].join('\n'), ...part('add-ship-by', 'alter table orders add column ship_by date'), ...part('mark', `update orders set note = '${mark}'`));
const TABLES = 'schema/10-tables.sql';
const VIEWS = 'schema/20-views.sql';
const orders = (...more: string[]) => `create table orders (\n  id bigint primary key,\n  total integer not null,\n  note varchar(200)${more.map(each => `,\n  ${each}`).join('')}\n);\n`;
const view = (columns: string) => `create view v_orders as select ${columns} from orders;\n`;

const write = (folder: string, name: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
};
const read = (folder: string, name: string) => fs.readFileSync(path.join(folder, name), 'utf8');
const steps = (stdout: string) => stdout.split('\n').filter(line => /^\S/.test(line));
const ok = (label: string, text: string) => `${label.padEnd(10)} ${text.padEnd(48)} ok`;
const failed = (label: string, text: string) => `${label.padEnd(10)} ${text.padEnd(48)} FAILED`;
/** A release file in the form before the releases kept what they shipped: with the checksums only. */
const inTheFormBefore = (text: string) => text.replace('format: 2\n', '').replace('\nchecksums:', '\nsnippets:').replace(/\nobjects:[^]*$/, '\n');

let template: Promise<string> | undefined;

/**
 * A project with three releases and its baseline at the first:
 * - 1.0.0: the note of an order, and a view of the ids. The baseline 1.0.0 is a dump of this state.
 * - 1.1.0: the day to ship by; the snippet marks every order, and the view shows the day.
 * - 1.2.0: the snippet of 1.1.0 was changed on purpose and marks the orders with another text; the view shows the total.
 * After it comes a snippet that is not released, and the view of today.
 */
async function project(): Promise<string> {
    template ??= (async () => {
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-released-'));
        const done = async (...args: string[]) => expect(await run(args, folder), args.join(' ')).toMatchObject({ code: 0, stderr: '' });
        write(folder, 'migace.yaml', '');
        write(folder, TABLES, orders());
        write(folder, VIEWS, view('id'));
        write(folder, file(NOTE), snippet(NOTE, '01JG0000000000000000000001', ...part('add-note', 'alter table orders add column note varchar(200)')));
        await done('baseline', '1.0.0', '--no-llm');
        await done('release', '1.0.0');
        write(folder, TABLES, orders('ship_by date'));
        write(folder, VIEWS, view('id, ship_by'));
        write(folder, file(SHIP_BY), shipBy('as 1.1.0 shipped it'));
        await done('release', '1.1.0');
        write(folder, VIEWS, view('id, ship_by, total'));
        write(folder, file(SHIP_BY), shipBy('as 1.2.0 shipped it', 'changed: Another text'));
        await done('release', '1.2.0');
        write(folder, TABLES, orders('ship_by date', 'gift boolean'));
        write(folder, VIEWS, view('id, gift'));
        write(folder, file(GIFT), snippet(GIFT, '01JG0000000000000000000003', ...part('add-gift', 'alter table orders add column gift boolean')));
        return folder;
    })();
    const folder = folderWith({});
    fs.cpSync(await template, folder, { recursive: true });
    return folder;
}

afterAll(async () => {
    if (template) {
        fs.rmSync(await template, { recursive: true, force: true });
    }
});

// M7.11-AC-07, M7.11-AC-10
describe('mig test --path with releases', () => {
    test('replays the path from the release files: each step runs the snippets as its release shipped them, with their test data, then the working tree', async () => {
        const folder = await project();

        const { code, stdout, stderr } = await run(['test', '--path', '1.1.0,1.2.0', '--dump', 'dumps'], folder);

        expect(stderr).toBe('');
        expect(steps(stdout)).toEqual([
            ok('1.0.0', 'loaded from baselines/1.0.0/'),
            ok('1.1.0', 'step 1 of 3: the release 1.1.0'),
            ok('1.1.0', 'migrated: 1 snippet, 2 parts'),
            ok('1.1.0', 'test data: orders'),
            ok('1.2.0', 'step 2 of 3: the release 1.2.0'),
            ok('1.2.0', 'migrated: 0 snippets, 0 parts'),
            // The rows of the snippet that the baseline holds as included: the proof inserts them in every run.
            ok('1.2.0', 'test data: orders'),
            ok('tree', 'step 3 of 3: the working tree'),
            ok('tree', 'migrated: 1 snippet, 1 part'),
            ok('tree', 'test data: orders'),
            ok('tree', 'compared: A = B'),
            ok('tree', 'run again: nothing left to do'),
            'Proven on the path 1.0.0, 1.1.0, 1.2.0, working tree.',
        ]);
        expect(code).toBe(0);
        expect(read(folder, 'dumps/1-1.1.0.sql')).toContain("'as 1.1.0 shipped it'");
        expect(read(folder, 'dumps/1-1.1.0.sql')).not.toContain("'as 1.2.0 shipped it'");
    });

    test('brings the views, functions, procedures and triggers to those of each release', async () => {
        const folder = await project();

        await run(['test', '--path', '1.1.0,1.2.0', '--dump', 'dumps'], folder);

        const viewOf = (dump: string) => /CREATE VIEW public\.v_orders AS\s+SELECT ([^;]*?)\s+FROM/.exec(read(folder, `dumps/${dump}.sql`))![1].replace(/\s+/g, ' ');
        expect(['1-1.1.0', '2-1.2.0', '3-tree'].map(viewOf)).toEqual(['id, ship_by', 'id, ship_by, total', 'id, gift']);
    });

    test('goes to one release as well, and starts at the baseline that --from names', async () => {
        const folder = await project();

        const { code, stdout } = await run(['test', '--path', '1.2.0', '--from', '1.0.0'], folder);

        expect(steps(stdout).slice(0, 3)).toEqual([ok('1.0.0', 'loaded from baselines/1.0.0/'), ok('1.2.0', 'step 1 of 2: the release 1.2.0'), ok('1.2.0', 'migrated: 1 snippet, 2 parts')]);
        expect(steps(stdout).at(-1)).toBe('Proven on the path 1.0.0, 1.2.0, working tree.');
        expect(code).toBe(0);
    });

    test('goes forward: a release that does not have what the database has run stops the path', async () => {
        const folder = await project();

        const { code, stdout } = await run(['test', '--path', '1.1.0,1.0.0'], folder);

        expect(code).toBe(1);
        expect(stdout).toContain([
            failed('1.0.0', 'migrated: stopped'),
            '  ✗ the database has run the snippet 20260518-1000-order-ship-by, which the release 1.0.0 does not have.',
            '    The database is newer than this release: a path goes forward in history.',
            '',
        ].join('\n'));
        expect(steps(stdout).at(-1)).toBe('Not proven: the path failed at step 2 of 3, 1.0.0.');
    });

    test('fails at a step whose test data does not cover what its snippets change', async () => {
        const folder = await project();
        const release = path.join(folder, 'releases/1.1.0.yaml');
        const uncovered = read(folder, 'releases/1.1.0.yaml').replace(/\n {4}testdata:\n {6}- table: orders\n {8}fill: all\n {6}- table: orders\n {8}fill: required\n/, '\n');
        expect(uncovered).not.toContain('testdata');
        fs.writeFileSync(release, uncovered);

        const { code, stdout } = await run(['test', '--path', '1.1.0'], folder);

        expect(code).toBe(1);
        expect(steps(stdout).filter(line => line.startsWith('1.1.0'))).toEqual([
            ok('1.1.0', 'step 1 of 2: the release 1.1.0'), ok('1.1.0', 'migrated: 1 snippet, 2 parts'), failed('1.1.0', 'test data: orders'),
        ]);
        expect(stdout).toContain('  ✗ orders has no row with a value in every column');
        expect(steps(stdout).at(-1)).toBe('Not proven: the path failed at step 1 of 2, 1.1.0.');
    });

    // M7.11-AC-09
    test('stops at a release whose file is of the form before and names the way to add what it lacks', async () => {
        const folder = await project();
        write(folder, 'releases/1.1.0.yaml', inTheFormBefore(read(folder, 'releases/1.1.0.yaml')));

        const { code, stdout } = await run(['test', '--path', '1.1.0'], folder);

        expect(code).toBe(1);
        expect(stdout).toContain([
            failed('1.1.0', 'step 1 of 2: the release 1.1.0'),
            '  ✗ releases/1.1.0.yaml is of the form before, which does not keep the snippets of the release. Add them from the revision of the release: mig release 1.1.0 --at <revision>',
            '  ✗ releases/1.1.0.yaml is of the form before, which does not keep the views, functions, procedures and triggers of the release. Add them from the revision of the release: mig release 1.1.0 --at <revision>',
            '',
        ].join('\n'));
    });

    test('takes a name that is no release for a revision of git, as before', async () => {
        const folder = await project();

        const { code, stderr } = await run(['test', '--path', '1.1.0,1.1.5'], folder);

        expect(code).toBe(2);
        expect(stderr).toBe('mig test: git is not found on this computer. A revision is read with git from the history of the project.\n');
    });
});

// M7.11-AC-08, M7.11-AC-10
describe('mig baseline --release', () => {
    const exists = (folder: string, name: string) => fs.existsSync(path.join(folder, name));

    test('moves the baseline to a release from the release files: the snippets as released with their test data, and the objects of the release', async () => {
        const folder = await project();

        const { code, stdout, stderr } = await run(['baseline', '1.2.0', '--release', '1.2.0'], folder);

        expect(stderr).toBe('');
        expect(code).toBe(0);
        expect(steps(stdout).slice(0, 5)).toEqual([
            ok('1.0.0', 'loaded from baselines/1.0.0/'),
            ok('1.2.0', 'step 1 of 1: the release 1.2.0'),
            ok('1.2.0', 'migrated: 1 snippet, 2 parts'),
            ok('1.2.0', 'test data: orders'),
            ok('1.2.0', 'run again: nothing left to do'),
        ]);
        expect(stdout.slice(stdout.indexOf('wrote ')).replace(/\d+ rows?/, 'N rows').replace(/orders \d+/, 'orders N')).toBe([
            'wrote baselines/1.2.0/1.2.0.sql',
            '  the baseline 1.0.0, migrated to the release 1.2.0 as the release files have it',
            '  1 snippet ran: 20260518-1000-order-ship-by',
            '  1 table, N rows: orders N',
            'removed baselines/1.0.0/',
            '',
        ].join('\n'));
        const dump = read(folder, 'baselines/1.2.0/1.2.0.sql');
        expect(dump).toContain("'as 1.2.0 shipped it'");
        expect(dump.replace(/\s+/g, ' ')).toContain('CREATE VIEW public.v_orders AS SELECT id, ship_by, total FROM');
        expect(dump).not.toContain('gift');
        expect(exists(folder, 'baselines/1.0.0')).toBe(false);
        // The new baseline is one that the proof starts from.
        expect(await run(['test'], folder)).toMatchObject({ code: 0, stderr: '' });
    });

    test('writes the same dump every time', async () => {
        const [one, other] = [await project(), await project()];

        await run(['baseline', '1.2.0', '--release', '1.2.0'], one);
        await run(['baseline', '1.2.0', '--release', '1.2.0'], other);

        expect(read(one, 'baselines/1.2.0/1.2.0.sql')).toBe(read(other, 'baselines/1.2.0/1.2.0.sql'));
    });

    // M7.5: the checks for a settled state hold
    test('stops at a release whose snippet a later release changed: the baseline would not be at a settled state; --accept-unsettled goes on with a note', async () => {
        const folder = await project();

        const stopped = await run(['baseline', '1.1.0', '--release', '1.1.0'], folder);

        expect(stopped.code).toBe(1);
        expect(stopped.stderr).toBe([
            '',
            'The baseline 1.1.0 is not at a settled state:',
            '  20260518-1000-order-ship-by: the baseline has run it, and release 1.2.0, which the baseline has not reached, changes it.',
            'A baseline should be a settled state, with its corrections behind it. Choose an older or a later release for it, or confirm with --accept-unsettled.',
            '',
        ].join('\n'));
        expect(stopped.stdout).toContain('\nNot written: the baseline 1.0.0 stays as it is.\n');
        expect([exists(folder, 'baselines/1.1.0'), exists(folder, 'baselines/1.0.0')]).toEqual([false, true]);

        const accepted = await run(['baseline', '1.1.0', '--release', '1.1.0', '--accept-unsettled'], folder);

        expect(accepted.code).toBe(0);
        expect(accepted.stdout).toContain('\nnote: the baseline 1.1.0 is not at a settled state:\n  20260518-1000-order-ship-by: the baseline has run it, and release 1.2.0');
        expect(read(folder, 'baselines/1.1.0/1.1.0.sql')).toContain("'as 1.1.0 shipped it'");
    });

    test('keeps the old baseline with --keep, and starts from the one that --from names', async () => {
        const folder = await project();

        const kept = await run(['baseline', '1.2.0', '--release', '1.2.0', '--keep'], folder);
        const from = await run(['baseline', 'later', '--release', '1.2.0', '--from', '1.2.0', '--keep'], folder);

        expect(kept.stdout).not.toContain('removed');
        expect(from.stdout).toContain('  the baseline 1.2.0, migrated to the release 1.2.0 as the release files have it\n  0 snippets ran\n');
        expect(fs.readdirSync(path.join(folder, 'baselines')).sort()).toEqual(['1.0.0', '1.2.0', 'later']);
    });

    test('is a wrong call for a release that has no file, together with --at, and for --keep without either', async () => {
        const folder = await project();
        const stderr = async (...args: string[]) => {
            const result = await run(['baseline', 'new', ...args], folder);
            expect(result.code).toBe(2);
            return result.stderr;
        };

        expect(await stderr('--release', '1.5.0')).toBe('mig baseline: there is no release 1.5.0: releases/1.5.0.yaml does not exist. The releases: 1.0.0, 1.1.0, 1.2.0.\n');
        expect(await stderr('--release', '1.2.0', '--at', 'main')).toBe('mig baseline: give one of --release and --at, not both: --release reads the release files, --at reads a revision of git.\n');
        expect(await stderr('--keep')).toBe('mig baseline: --keep, --from and --accept-unsettled belong to --release <release> or --at <revision>, which move the baseline.\n');
        expect(exists(folder, 'baselines/new')).toBe(false);
    });

    // M7.11-AC-09
    test('writes nothing where a release file of the form before lacks what the release shipped, and names the way to add it', async () => {
        const folder = await project();
        write(folder, 'releases/1.1.0.yaml', inTheFormBefore(read(folder, 'releases/1.1.0.yaml')));

        const { code, stdout } = await run(['baseline', '1.1.0', '--release', '1.1.0'], folder);

        expect(code).toBe(1);
        expect(stdout).toContain('  ✗ releases/1.1.0.yaml is of the form before, which does not keep the snippets of the release. Add them from the revision of the release: mig release 1.1.0 --at <revision>\n');
        expect(stdout).toContain('\nNot written: the baseline 1.0.0 could not be migrated to the release 1.1.0. It stays as it is.\n');
        expect(exists(folder, 'baselines/1.1.0')).toBe(false);
        // The release after it has the snippet again, as it changed it, and its own objects: nothing is missing there.
        expect((await run(['baseline', '1.2.0', '--release', '1.2.0'], folder)).code).toBe(0);
    });

    // M7.9: every walk of the proof starts at the baseline of the dumps
    test('stops in a project with rolling upgrades when the baseline would be newer than the HA baseline', async () => {
        const folder = await project();
        write(folder, 'migace.yaml', 'ha:\n  enabled: true\n  baseline: 1.0.0\n');
        for (const release of ['1.0.0', '1.1.0', '1.2.0']) {
            expect((await run(['release', release, '--ha-relevant'], folder)).code).toBe(0);
        }

        const { code, stderr } = await run(['baseline', '1.2.0', '--release', '1.2.0'], folder);

        expect(code).toBe(2);
        expect(stderr).toContain('mig baseline: the baseline would be newer than the HA baseline 1.0.0: it has run 20260518-1000-order-ship-by, which the release 1.0.0 does not have.');
        expect(exists(folder, 'baselines/1.2.0')).toBe(false);
    });
});

// M7.11-AC-10
describe('The commands that read what a release shipped', () => {
    test('all work in a folder that is no repository, on a computer without git: the walks of the proof, a path, a moved baseline, a new release', async () => {
        const folder = await project();
        // Rolling upgrades from 1.2.0 on: the view is the one of that release again, since a view of a running release is not changed.
        write(folder, 'migace.yaml', 'ha:\n  enabled: true\n  baseline: 1.2.0\n  triggers:\n    track: false\n');
        write(folder, VIEWS, view('id, ship_by, total'));
        const commands = [
            ['release', '1.0.0', '--not-ha-relevant'],
            ['release', '1.1.0', '--not-ha-relevant'],
            ['release', '1.2.0', '--ha-relevant'],
            ['compile'],
            ['test'],
            ['test', '--path', '1.1.0,1.2.0'],
            ['baseline', 'moved', '--release', '1.2.0', '--keep'],
            ['release', '1.3.0', '--ha-relevant'],
            ['test', '--from', 'moved'],
        ];

        const results = [];
        for (const command of commands) {
            results.push({ command: command.join(' '), ...await run(command, folder) });
        }

        expect(results.map(({ command, code, stderr }) => ({ command, code, stderr }))).toEqual(commands.map(command => ({ command: command.join(' '), code: 0, stderr: '' })));
        expect(steps(results[4].stdout).filter(line => line.startsWith('ha '))).toEqual([
            ok('ha 1.2.0', 'at 1.2.0: baseline 1.0.0, 1 snippet, 2 parts'),
            ok('ha 1.2.0', 'test data up to 1.2.0: orders'),
            ok('ha 1.2.0', 'start: 1 snippet, 1 part; 1.2.0 still works'),
            ok('ha 1.2.0', 'start: the new version works; test data: orders'),
            expect.stringMatching(/^ha 1\.2\.0 +finish: 0 snippets, 0 parts; A = finished +ok$/),
            expect.stringMatching(/^ha 1\.2\.0 +proven from 1\.2\.0 in \d+\.\d s +ok$/),
        ]);
        expect(read(folder, 'releases/1.3.0.yaml')).toContain('\n  - migration: 20260601-0900-order-gift\n');
        expect(fs.existsSync(path.join(folder, '.git'))).toBe(false);
    });
});

// M7.11-AC-04
describe('A release file that was edited', () => {
    const EDITED = 'releases/1.1.0.yaml:15:5: error: The release file was edited: its copy of the snippet 20260518-1000-order-ship-by (01JG0000000000000000000002) '
        + 'does not give the recorded checksum of the part "mark". A release file is written by "mig release" and never edited.\n';

    test.each([
        [['compile']], [['test']], [['test', '--path', '1.2.0']], [['release', '1.3.0']], [['make']], [['baseline', 'new', '--no-llm']], [['baseline', 'new', '--release', '1.2.0']],
        [['archive']], [['ha-baseline', '1.2.0']],
    ])('stops mig %s, with the file, the snippet and the part', async command => {
        const folder = await project();
        if (command[0] === 'ha-baseline') {
            write(folder, 'migace.yaml', 'ha:\n  enabled: true\n');
        }
        write(folder, 'releases/1.1.0.yaml', read(folder, 'releases/1.1.0.yaml').replace("'as 1.1.0 shipped it'", "'as somebody wrote it later'"));
        const before = fs.readdirSync(folder, { recursive: true }).sort();

        const { code, stderr } = await run(command, folder);

        expect(stderr).toContain(EDITED);
        expect(code).not.toBe(0);
        expect(fs.readdirSync(folder, { recursive: true }).sort()).toEqual(before);
    });
});

// M7.11-AC-11: a view and a column, from question 123. The same case runs on a real PostgreSQL in the server stage.
describe('mig test and a view of the baseline on a column that a snippet changes', () => {
    const CHANGE = '20260309-0900-change';

    test('meets the case because the baseline has the views: the upgrade runs, and the proof names the views that do not come back', async () => {
        const folder = folderWith({
            'migace.yaml': '',
            [TABLES]: 'create table orders (id bigint primary key, total integer not null, handled boolean, note varchar(200));\n',
            [VIEWS]: 'create view v_totals as select sum(total) as total from orders;\ncreate view v_handled as select id from orders where handled;\n',
            [file(NOTE)]: snippet(NOTE, '01JG0000000000000000000001', ...part('add-note', 'alter table orders add column note varchar(200)')),
        });
        expect(await run(['baseline', '1.0.0', '--no-llm'], folder)).toMatchObject({ code: 0, stderr: '' });
        write(folder, TABLES, 'create table orders (id bigint primary key, total bigint not null, note varchar(200));\n');
        // The view of the totals in a new form; the view on the column that goes is gone.
        write(folder, VIEWS, 'create view v_totals as select sum(total) as total, count(*) as orders from orders;\n');
        write(folder, file(CHANGE), snippet(CHANGE, '01JG0000000000000000000004', ...part('widen', 'alter table orders alter column total type bigint'), ...part('drop', 'alter table orders drop column handled')));

        const { code, stdout } = await run(['test'], folder);

        expect(steps(stdout).slice(0, 6)).toEqual([
            ok('schema A', 'built from schema/'),
            ok('1.0.0', 'loaded from baselines/1.0.0/'),
            ok('1.0.0', 'migrated: 1 snippet, 2 parts'),
            ok('1.0.0', 'test data: orders'),
            ok('1.0.0', 'compared: A = B'),
            ok('1.0.0', 'run again: nothing left to do'),
        ]);
        expect(stdout).toContain(`  note: ${CHANGE}, part drop: the view v_handled uses a column that this part changes. It is not in schema/ and does not come back; its definition is in the log.\n`);
        expect(code).toBe(0);
    });
});
