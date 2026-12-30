import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { haOf } from '../src/ha.js';
import type { Project } from '../src/project.js';
import { folderWith, mig } from './support.js';

const snippet = (name: string, uid: string, ...parts: string[]) => [`migration: ${name}`, `uid: ${uid}`, 'parts:', ...parts].join('\n') + '\n';
const NOTE = snippet('20260302-0900-order-note', '01JG0000000000000000000001', '  - add-note:', '      do: alter table orders add column note varchar(200)');
const SHIP_BY = snippet('20260518-1000-order-ship-by', '01JG0000000000000000000002', '  - add-ship-by:', '      do: alter table orders add column ship_by date');
const GIFT = snippet('20260601-0900-order-gift', '01JG0000000000000000000003', '  - add-gift:', '      do: alter table orders add column gift boolean');
const SCRIPT = 'build/migace/migration-script-pg.sql';

const HA = 'ha:\n  enabled: true\n';
const withBaseline = (release: string, more = '') => `ha:\n  enabled: true\n  baseline: ${release}\n${more}`;

/** A small project with rolling upgrades: the table of the orders, and one snippet. */
function project(files: Record<string, string> = {}): string {
    return folderWith({
        'migace.yaml': HA,
        'schema/10-tables.sql': 'create table orders (id bigint primary key, total integer not null, note varchar(200), ship_by date, gift boolean);\n',
        'migrations/20260302-0900-order-note.migql.yaml': NOTE,
        ...files,
    });
}

const write = (folder: string, file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.writeFileSync(path.join(folder, file), text);
};
const read = (folder: string, file: string) => fs.readFileSync(path.join(folder, file), 'utf8');
const run = (args: string[], folder: string) => mig(args, { cwd: folder });
const fingerprintOf = (folder: string, release: string) => /^fingerprint: (\S+)$/m.exec(read(folder, `releases/${release}.yaml`))![1];
/** The fingerprint file of the script, with the fingerprints of its compatible list; `named` has the releases behind them. */
const fingerprintFile = (folder: string) => {
    const file = JSON.parse(read(folder, 'build/migace/migration-script-pg.json')) as { fingerprint: string, release?: string, compatible?: Array<{ release?: string, fingerprint: string }> };
    return { ...file, ...(file.compatible ? { compatible: file.compatible.map(each => each.fingerprint), named: file.compatible } : {}) };
};

/** Releases 1.0.0 with the first snippet and 1.1.0 with the second, both relevant, and names 1.0.0 as the HA baseline. */
async function released(): Promise<string> {
    const folder = project();
    expect((await run(['release', '1.0.0', '--ha-relevant'], folder)).code).toBe(0);
    write(folder, 'migace.yaml', withBaseline('1.0.0'));
    write(folder, 'migrations/20260518-1000-order-ship-by.migql.yaml', SHIP_BY);
    const second = await run(['release', '1.1.0', '--ha-relevant'], folder);
    expect(second.stderr).toBe('');
    expect(second.code).toBe(0);
    return folder;
}

describe('The script of a project with rolling upgrades', () => {
    // M7.9-AC-14
    test('names the releases of the range as compatible: their fingerprints, from their release files, in the script and in its JSON file', async () => {
        const folder = await released();
        write(folder, 'migrations/20260601-0900-order-gift.migql.yaml', GIFT);

        const { code, stderr } = await run(['compile'], folder);

        expect(stderr).toBe('');
        expect(code).toBe(0);
        const [first, second] = [fingerprintOf(folder, '1.0.0'), fingerprintOf(folder, '1.1.0')];
        expect(fingerprintFile(folder).compatible).toEqual([first, second]);
        expect(read(folder, SCRIPT)).toContain(`array['${first}', '${second}']`);
    });

    // M7.9-AC-14
    test('leaves out a release before the HA baseline and a release that is not relevant', async () => {
        const folder = await released();
        write(folder, 'migrations/20260601-0900-order-gift.migql.yaml', GIFT);
        write(folder, 'migace.yaml', withBaseline('1.1.0'));
        await run(['compile'], folder);
        expect(fingerprintFile(folder).compatible).toEqual([fingerprintOf(folder, '1.1.0')]);

        write(folder, 'migace.yaml', withBaseline('1.0.0'));
        expect((await run(['release', '1.1.0', '--not-ha-relevant'], folder)).code).toBe(0);
        await run(['compile'], folder);
        expect(fingerprintFile(folder).compatible).toEqual([fingerprintOf(folder, '1.0.0')]);
    });

    // M7.9-AC-14: the release file holds the fingerprint of the script that the release ships.
    test('at a release it is the script whose fingerprint the release file holds: a release is not compatible with itself', async () => {
        const folder = await released();

        await run(['compile'], folder);

        expect(fingerprintFile(folder).fingerprint).toBe(fingerprintOf(folder, '1.1.0'));
        expect(fingerprintFile(folder).compatible).toEqual([fingerprintOf(folder, '1.0.0')]);
    });

    // M7.17-AC-01
    test('names the release behind every fingerprint of the list in its JSON file, and its own release where it is at one', async () => {
        const folder = await released();

        await run(['compile'], folder);

        expect(fingerprintFile(folder).named).toEqual([{ release: '1.0.0', fingerprint: fingerprintOf(folder, '1.0.0') }]);
        expect(fingerprintFile(folder).release).toBe('1.1.0');
        expect(Object.keys(JSON.parse(read(folder, 'build/migace/migration-script-pg.json')) as object)).toEqual(['$schema', 'fingerprint', 'release', 'script', 'ledger-prefix', 'compatible', 'built', 'format']);
    });

    // M7.17-AC-01
    test('names no release of its own between two releases: the build knows none', async () => {
        const folder = await released();
        write(folder, 'migrations/20260601-0900-order-gift.migql.yaml', GIFT);

        await run(['compile'], folder);

        expect(fingerprintFile(folder)).not.toHaveProperty('release');
        expect(fingerprintFile(folder).named).toEqual([
            { release: '1.0.0', fingerprint: fingerprintOf(folder, '1.0.0') }, { release: '1.1.0', fingerprint: fingerprintOf(folder, '1.1.0') },
        ]);
    });

    // M7.17-AC-01
    test('names the newest release behind a fingerprint that two releases share, for the list and for itself', async () => {
        const folder = await released();
        expect((await run(['release', '1.1.1', '--ha-relevant'], folder)).code).toBe(0);

        await run(['compile'], folder);
        expect(fingerprintFile(folder).release).toBe('1.1.1');

        write(folder, 'migrations/20260601-0900-order-gift.migql.yaml', GIFT);
        await run(['compile'], folder);
        expect(fingerprintFile(folder).named!.map(each => each.release)).toEqual(['1.0.0', '1.1.1']);
    });

    test('names a fingerprint once: a release without a change has the script of the release before', async () => {
        const folder = await released();
        expect((await run(['release', '1.1.1', '--ha-relevant'], folder)).code).toBe(0);
        write(folder, 'migrations/20260601-0900-order-gift.migql.yaml', GIFT);

        await run(['compile'], folder);

        expect(fingerprintOf(folder, '1.1.1')).toBe(fingerprintOf(folder, '1.1.0'));
        expect(fingerprintFile(folder).compatible).toEqual([fingerprintOf(folder, '1.0.0'), fingerprintOf(folder, '1.1.0')]);
    });

    test('has an empty list while no release is relevant: no instance of an older release can be running', async () => {
        const folder = project();

        expect((await run(['compile'], folder)).code).toBe(0);
        expect(fingerprintFile(folder).compatible).toEqual([]);

        expect((await run(['release', '1.0.0', '--not-ha-relevant'], folder)).code).toBe(0);
        expect((await run(['compile'], folder)).code).toBe(0);
        expect(fingerprintFile(folder).compatible).toEqual([]);
    });

    test('takes no list from the command line', async () => {
        const { code, stderr } = await run(['compile', '--compatible', `s1:${'ab12'.repeat(16)}`], project());

        expect(code).toBe(2);
        expect(stderr).toContain('--compatible');
    });
});

describe('The HA baseline', () => {
    // M7.9-AC-01
    test.each(['compile', 'test', 'release'])('is needed once a release is relevant: mig %s stops and names mig ha-baseline', async command => {
        const folder = project();
        await run(['release', '1.0.0', '--ha-relevant'], folder);
        write(folder, 'releases/1.0.1.yaml', read(folder, 'releases/1.0.0.yaml').replace('release: 1.0.0', 'release: 1.0.1').replace('based-on: []', 'based-on: [ 1.0.0 ]').replace(/checksums:[^]*?\n(?=definitions:|digests:|objects:)/, 'checksums: {}\n').replace(/^ {2}[0-9A-Z]{26}: t1:.*\n/gm, '').replace(/digests:\n(?=objects:)/, '').replace(/snippets:[^]*$/, 'snippets: []\n'));

        const { code, stderr } = await run(command === 'release' ? ['release', '1.1.0', '--ha-relevant'] : [command], folder);

        expect(code).toBe(2);
        expect(stderr).toBe(`mig ${command}: ha.enabled is true, and ha.baseline is not set: the oldest release from which a rolling upgrade is proven. `
            + 'Set it with: mig ha-baseline <release>. The releases with ha-relevant: true: 1.0.0, 1.0.1.\n');
    });

    // M7.9-AC-01
    test('must name a release that has its file and is relevant', async () => {
        const folder = await released();

        write(folder, 'migace.yaml', withBaseline('2.0.0'));
        const missing = await run(['compile'], folder);
        expect(missing.code).toBe(2);
        expect(missing.stderr).toBe('mig compile: migace.yaml:3: ha.baseline names the release 2.0.0, and there is no file releases/2.0.0.yaml. Set it with: mig ha-baseline <release>.\n');

        await run(['release', '1.0.0', '--not-ha-relevant'], folder);
        write(folder, 'migace.yaml', withBaseline('1.0.0'));
        const not = await run(['compile'], folder);
        expect(not.code).toBe(2);
        expect(not.stderr).toBe('mig compile: migace.yaml:3: ha.baseline names the release 1.0.0, which has ha-relevant: false: no instance of it runs when an upgrade starts. '
            + 'Set it with: mig ha-baseline <release>.\n');
    });

    // M7.12-AC-10, question 111: nothing is assumed about a release, wherever it stands
    test.each(['test', 'release', 'compile'])('a release file without the status stops mig %s also when it is older than the HA baseline, and when no HA baseline is set', async command => {
        const withStatus = async (folder: string) => run(command === 'release' ? ['release', '1.2.0', '--ha-relevant'] : [command], folder);
        const SAYS = (release: string) => `releases/${release}.yaml does not say whether instances of the release can be running when the next upgrade starts. `
            + `Set it with: mig release ${release} --ha-relevant, or: mig release ${release} --not-ha-relevant.`;
        // Older than the HA baseline.
        const older = await released();
        write(older, 'migace.yaml', withBaseline('1.1.0'));
        write(older, 'releases/1.0.0.yaml', read(older, 'releases/1.0.0.yaml').replace('ha-relevant: true\n', ''));
        write(older, 'migrations/20260601-0900-order-gift.migql.yaml', GIFT);
        // No HA baseline, and no release that is relevant: two files without the status.
        const none = project();
        await run(['release', '1.0.0', '--not-ha-relevant'], none);
        write(none, 'releases/1.0.0.yaml', read(none, 'releases/1.0.0.yaml').replace('ha-relevant: false\n', ''));
        write(none, 'releases/1.0.1.yaml', read(none, 'releases/1.0.0.yaml').replace('release: 1.0.0', 'release: 1.0.1').replace('based-on: []', 'based-on: [ 1.0.0 ]').replace(/checksums:[^]*?\n(?=definitions:|digests:|objects:)/, 'checksums: {}\n').replace(/^ {2}[0-9A-Z]{26}: t1:.*\n/gm, '').replace(/digests:\n(?=objects:)/, '').replace(/snippets:[^]*$/, 'snippets: []\n'));

        expect(await withStatus(older)).toMatchObject({ code: 2, stderr: `mig ${command}: ${SAYS('1.0.0')}\n` });
        expect(await withStatus(none)).toMatchObject({ code: 2, stderr: `mig ${command}: ${SAYS('1.0.0')}\n${SAYS('1.0.1')}\n` });
    });

    // M7.12-AC-10
    test.each(['test', 'compile'])('a project without a release, or with none that is relevant, goes on in mig %s without an HA baseline', async command => {
        const without = project();
        const notRelevant = project();
        expect((await run(['release', '1.0.0', '--not-ha-relevant'], notRelevant)).code).toBe(0);
        // The proof needs a baseline of the dumps; these projects have none, so their one snippet is taken out for mig test.
        for (const folder of command === 'test' ? [without, notRelevant] : []) {
            fs.rmSync(path.join(folder, 'migrations/20260302-0900-order-note.migql.yaml'));
            fs.rmSync(path.join(folder, 'releases'), { recursive: true, force: true });
        }

        expect((await run([command], without)).code).toBe(0);
        expect((await run([command], notRelevant)).code).toBe(0);
    });

    // M7.9-AC-03
    test.each(['test', 'release', 'compile'])('a release file from it on that does not say whether the release is relevant stops mig %s, with the file and the command that sets the key', async command => {
        const folder = await released();
        write(folder, 'releases/1.1.0.yaml', read(folder, 'releases/1.1.0.yaml').replace('ha-relevant: true\n', ''));
        write(folder, 'migrations/20260601-0900-order-gift.migql.yaml', GIFT);

        const { code, stderr } = await run(command === 'release' ? ['release', '1.2.0', '--ha-relevant'] : [command], folder);

        expect(code).toBe(2);
        expect(stderr).toBe(`mig ${command}: releases/1.1.0.yaml does not say whether instances of the release can be running when the next upgrade starts. `
            + 'Set it with: mig release 1.1.0 --ha-relevant, or: mig release 1.1.0 --not-ha-relevant.\n');
        // The command that the message names repairs it.
        expect((await run(['release', '1.1.0', '--ha-relevant'], folder)).code).toBe(0);
        // The key gets its place in the file, as mig release writes it.
        expect(read(folder, 'releases/1.1.0.yaml')).toContain('\nha-relevant: true\nbased-on: [ 1.0.0 ]\n');
        expect((await run(['compile'], folder)).code).toBe(0);
    });

    test('a release of the range needs its fingerprint: the script names it', async () => {
        const folder = await released();
        write(folder, 'releases/1.0.0.yaml', read(folder, 'releases/1.0.0.yaml').replace(/^fingerprint: .*\n/m, ''));

        const { code, stderr } = await run(['compile'], folder);

        expect(code).toBe(2);
        expect(stderr).toBe('mig compile: releases/1.0.0.yaml has no fingerprint, so the script cannot name the release as one from which a rolling upgrade may start. '
            + 'Move the HA baseline behind it: mig ha-baseline <release>.\n');
    });

    // M7.9-AC-18
    test('and the release files are not looked at without ha.enabled', async () => {
        const folder = await released();
        write(folder, 'migace.yaml', 'ha:\n  baseline: 2.0.0\n');
        write(folder, 'migrations/20260601-0900-order-gift.migql.yaml', GIFT);

        const { code, stderr } = await run(['compile'], folder);

        expect(stderr).toBe('');
        expect(code).toBe(0);
        expect(fingerprintFile(folder)).not.toHaveProperty('compatible');
    });
});

// M7.9-AC-04
describe('mig ha-baseline', () => {
    test('with a release writes ha.baseline into the project file, keeps what the file has, and names the range', async () => {
        const folder = await released();
        write(folder, 'migace.yaml', '# The bookshop\nha:\n  enabled: true # rolling upgrades\n  baseline: 1.0.0\nledger:\n  prefix: shop_\n');

        const { code, stdout, stderr } = await run(['ha-baseline', '1.1.0'], folder);

        expect(stderr).toBe('');
        expect(code).toBe(0);
        // M7.13-AC-04, finding 4 of the trial: the command proves nothing, so it does not say "is proven"
        expect(stdout).toBe('wrote migace.yaml\n  ha.baseline: 1.1.0\n  mig test makes a walk of a rolling upgrade from: 1.1.0\n'
            + '  no walk from 1.0.0: it has ha-relevant: true and is older than the HA baseline, or on another release line. If no instance of it runs any more: mig release 1.0.0 --not-ha-relevant\n'
            + '  note: the project has no baseline of the dumps, and every walk starts at one. mig baseline <name> makes it.\n');
        expect(read(folder, 'migace.yaml')).toBe('# The bookshop\nha:\n  enabled: true # rolling upgrades\n  baseline: 1.1.0\nledger:\n  prefix: shop_\n');
    });

    test('sets it for the first time, and writes a release that looks like a number as a text', async () => {
        const folder = project();
        await run(['release', '1.10', '--ha-relevant'], folder);

        const { code, stdout } = await run(['ha-baseline', '1.10'], folder);

        expect(code).toBe(0);
        // M7.13-AC-04, finding 3 of the trial: without a baseline of the dumps there is no walk, and now a line says so
        expect(stdout).toBe('wrote migace.yaml\n  ha.baseline: 1.10\n  mig test makes a walk of a rolling upgrade from: 1.10\n'
            + '  note: the project has no baseline of the dumps, and every walk starts at one. mig baseline <name> makes it.\n');
        expect(read(folder, 'migace.yaml')).toBe('ha:\n  enabled: true\n  baseline: "1.10"\n');
        expect((await run(['compile'], folder)).code).toBe(0);
    });

    test('stops when the release has no file, or is not relevant', async () => {
        const folder = await released();
        await run(['release', '1.1.0', '--not-ha-relevant'], folder);
        const before = read(folder, 'migace.yaml');

        const missing = await run(['ha-baseline', '2.0.0'], folder);
        const not = await run(['ha-baseline', '1.1.0'], folder);

        expect(missing.code).toBe(2);
        expect(missing.stderr).toBe('mig ha-baseline: there is no release 2.0.0: no file releases/2.0.0.yaml. The releases with ha-relevant: true: 1.0.0.\n');
        expect(not.code).toBe(2);
        expect(not.stderr).toBe('mig ha-baseline: the release 1.1.0 has ha-relevant: false: no instance of it runs when an upgrade starts. '
            + 'The HA baseline is a release with ha-relevant: true. mig release 1.1.0 --ha-relevant changes the key.\n');
        expect(read(folder, 'migace.yaml')).toBe(before);
    });

    test('stops when the release is older than the baseline of the dumps: every walk of the proof starts there', async () => {
        const folder = await released();
        write(folder, 'migace.yaml', withBaseline('1.1.0'));
        expect((await run(['baseline', 'now', '--no-llm'], folder)).code).toBe(0);
        const before = read(folder, 'migace.yaml');

        const { code, stderr } = await run(['ha-baseline', '1.0.0'], folder);

        expect(code).toBe(2);
        expect(stderr).toBe('mig ha-baseline: the release 1.0.0 is older than the baseline now of the dumps, which has run 20260518-1000-order-ship-by. '
            + 'The proof starts every walk at the baseline of the dumps, so the HA baseline cannot be older.\n');
        expect(read(folder, 'migace.yaml')).toBe(before);
        expect((await run(['ha-baseline', '1.1.0'], folder)).code).toBe(0);
    });

    test('stops when a baseline of the dumps cannot be loaded, and names it', async () => {
        const folder = await released();
        write(folder, 'baselines/broken/broken.sql', 'create table orders (id bigint primary key);\ncreate tabel book;\n');

        const { code, stderr } = await run(['ha-baseline', '1.1.0'], folder);

        expect(code).toBe(2);
        expect(stderr).toMatch(/^mig ha-baseline: the baseline broken of the dumps cannot be loaded: .*syntax error at or near "tabel".*\. mig test shows where\.\n$/);
        expect(read(folder, 'migace.yaml')).toBe(withBaseline('1.0.0'));
    });

    test('without a release prints the HA baseline and the releases of the range', async () => {
        const folder = await released();
        write(folder, 'releases/1.2.0.yaml', read(folder, 'releases/1.1.0.yaml').replace('release: 1.1.0', 'release: 1.2.0').replace('based-on: [ 1.0.0 ]', 'based-on: [ 1.1.0 ]')
            .replace('ha-relevant: true\n', '').replace(/checksums:[^]*?\n(?=definitions:|digests:|objects:)/, 'checksums: {}\n').replace(/^ {2}[0-9A-Z]{26}: t1:.*\n/gm, '').replace(/digests:\n(?=objects:)/, '').replace(/snippets:[^]*$/, 'snippets: []\n'));

        const { code, stdout } = await run(['ha-baseline'], folder);

        expect(code).toBe(0);
        expect(stdout).toBe([
            'HA baseline: 1.0.0',
            'mig test makes a walk of a rolling upgrade from each of these releases:',
            '  1.0.0',
            '  1.1.0',
            'note: the project has no baseline of the dumps, and every walk starts at one. mig baseline <name> makes it.',
            'releases/1.2.0.yaml does not say ha-relevant. Set it with: mig release 1.2.0 --ha-relevant, or: mig release 1.2.0 --not-ha-relevant.',
            '',
        ].join('\n'));
    });

    test('without a release and without an HA baseline says so, and names the releases that can be it', async () => {
        const folder = project();
        const none = await run(['ha-baseline'], folder);
        await run(['release', '1.0.0', '--ha-relevant'], folder);
        const one = await run(['ha-baseline'], folder);

        expect(none.stdout).toBe('HA baseline: none\nNo release has ha-relevant: true yet. mig release <version> --ha-relevant writes one.\n');
        expect(one.code).toBe(0);
        expect(one.stdout).toBe('HA baseline: none\nSet it with: mig ha-baseline <release>. The releases with ha-relevant: true: 1.0.0.\n');
    });

    test('is for a project with ha.enabled, and takes one release', async () => {
        const without = await run(['ha-baseline', '1.0.0'], project({ 'migace.yaml': '' }));
        const two = await run(['ha-baseline', '1.0.0', '1.1.0'], project());

        expect(without.code).toBe(2);
        expect(without.stderr).toBe('mig ha-baseline: the HA baseline is for a project with ha.enabled: true in migace.yaml.\n');
        expect(two.code).toBe(2);
        expect(two.stderr).toContain('give one release: mig ha-baseline <release>.');
    });
});

// M7.9-AC-06
describe('More releases in the range than ha.max-releases', () => {
    const WARNING = 'warning: 2 releases can be running when an upgrade starts, more than ha.max-releases, which is 1: 1.0.0, 1.1.0. '
        + 'The proof makes a walk for each of them. Move the HA baseline: mig ha-baseline <release>.\n';

    test.each(['ha-baseline', 'release', 'test'])('are a warning of mig %s, with the number, the limit and the releases', async command => {
        const folder = await released();
        write(folder, 'migace.yaml', withBaseline('1.0.0', '  max-releases: 1\n'));
        write(folder, 'migrations/20260601-0900-order-gift.migql.yaml', GIFT);

        const { stderr } = await run(command === 'release' ? ['release', '1.2.0', '--ha-relevant', '--dry-run'] : [command], folder);

        expect(stderr.split('\n').filter(line => line.startsWith('warning: ')).map(line => `${line}\n`)).toEqual([WARNING]);
    });

    test('are none at the limit', async () => {
        const folder = await released();
        write(folder, 'migace.yaml', withBaseline('1.0.0', '  max-releases: 2\n'));

        expect((await run(['ha-baseline'], folder)).stderr).toBe('');
        expect((await run(['ha-baseline', '1.0.0'], folder)).stderr).toBe('');
    });
});

// M7.9-AC-05
describe('mig baseline in a project with rolling upgrades', () => {
    test('stops when the baseline of the dumps would be newer than the HA baseline', async () => {
        const folder = await released();

        const { code, stderr } = await run(['baseline', 'now', '--no-llm'], folder);

        expect(code).toBe(2);
        expect(stderr).toBe('mig baseline: the baseline would be newer than the HA baseline 1.0.0: it has run 20260518-1000-order-ship-by, which the release 1.0.0 does not have. '
            + 'The proof starts every walk at the baseline of the dumps. Move the HA baseline first: mig ha-baseline <release>.\n');
        expect(fs.existsSync(path.join(folder, 'baselines'))).toBe(false);
    });

    test('makes a baseline that is not newer than the HA baseline, and any baseline while there is no HA baseline', async () => {
        const folder = await released();
        write(folder, 'migace.yaml', withBaseline('1.1.0'));
        const first = project();

        expect((await run(['baseline', 'now', '--no-llm'], folder)).code).toBe(0);
        expect((await run(['baseline', 'now', '--no-llm'], first)).code).toBe(0);
    });

    // M7.9-AC-18
    test('is not held back by an HA baseline in a project without ha.enabled', async () => {
        const folder = await released();
        write(folder, 'migace.yaml', 'ha:\n  baseline: 1.0.0\n');

        expect((await run(['baseline', 'now', '--no-llm'], folder)).code).toBe(0);
    });
});

// M7.9-AC-15, M7.9-AC-16
describe('A trigger of schema/ in a project with rolling upgrades', () => {
    const CODE = 'create function note_order() returns trigger language plpgsql as $$ begin return new; end $$;\n'
        + 'create trigger trg_note before insert on orders for each row execute function note_order();\n';
    const withTriggers = (settings = '') => project({ 'migace.yaml': `${HA}${settings}`, 'schema/20-code.sql': CODE });
    const ABOUT = 'the trigger trg_note on orders is not on the list ha.triggers.allowed. A trigger exists once and fires for the writes of the old and of the new instances alike, '
        + 'so no proof shows that it is right for both during a rolling upgrade. See https://migace.openbrod.org/docs/zero-downtime#triggers\n';

    test.each(['compile', 'test'])('is a warning of mig %s, with its place', async command => {
        const { stderr } = await run([command], withTriggers());

        expect(stderr.split('\n').filter(line => line.includes('trg_note')).join('\n') + '\n').toBe(`schema/20-code.sql:2:1: warning: ${ABOUT}`);
    });

    test.each(['compile', 'test'])('fails mig %s with ha.triggers.unknown: error', async command => {
        const { code, stderr } = await run([command], withTriggers('  triggers:\n    unknown: error\n'));

        expect(code).toBe(1);
        expect(stderr).toBe(`schema/20-code.sql:2:1: error: ${ABOUT}`);
    });

    test('is not reported when it is on the list, with ha.triggers.unknown: ignore, without tracking, and without ha.enabled', async () => {
        for (const settings of ['  triggers:\n    allowed: [trg_note]\n', '  triggers:\n    unknown: ignore\n', '  triggers:\n    track: false\n    unknown: error\n']) {
            expect(await run(['compile'], withTriggers(settings))).toMatchObject({ code: 0, stderr: '' });
        }
        expect(await run(['compile'], project({ 'migace.yaml': 'ha:\n  triggers:\n    unknown: error\n    allowed: [trg_gone]\n', 'schema/20-code.sql': CODE }))).toMatchObject({ code: 0, stderr: '' });
    });

    test('that the list names and schema/ does not have is a warning, with the place of the list', async () => {
        const { code, stderr } = await run(['compile'], withTriggers('  triggers:\n    allowed: [trg_note, trg_gone, trg_other]\n'));

        expect(code).toBe(0);
        expect(stderr).toBe('migace.yaml:4: warning: ha.triggers.allowed names the triggers trg_gone, trg_other, and schema/ has no trigger of these names.\n');
        expect((await run(['compile'], withTriggers('  triggers:\n    allowed: [trg_gone]\n    track: false\n'))).stderr)
            .toBe('migace.yaml:4: warning: ha.triggers.allowed names the trigger trg_gone, and schema/ has no trigger of this name.\n');
    });
});

// A project at a git revision is history: its release files and its settings are what they were then.
describe('The releases of a rolling upgrade, for a project at a revision', () => {
    const at = (folder: string, settings: Record<string, unknown>): Project => ({
        settings: { folder, all: [], get: <T>(name: string) => settings[name] as T, where: () => 'migace.yaml:3' },
        releases: path.join(folder, 'releases'),
    } as unknown as Project);

    test('stop nothing: what is not known is left out', async () => {
        const folder = await released();
        write(folder, 'releases/1.2.0.yaml', read(folder, 'releases/1.1.0.yaml').replace('release: 1.1.0', 'release: 1.2.0').replace('based-on: [ 1.0.0 ]', 'based-on: [ 1.1.0 ]')
            .replace('ha-relevant: true\n', '').replace(/checksums:[^]*?\n(?=definitions:|digests:|objects:)/, 'checksums: {}\n').replace(/^ {2}[0-9A-Z]{26}: t1:.*\n/gm, '').replace(/digests:\n(?=objects:)/, '').replace(/snippets:[^]*$/, 'snippets: []\n'));
        write(folder, 'releases/1.0.0.yaml', read(folder, 'releases/1.0.0.yaml').replace(/^fingerprint: .*\n/m, ''));
        const names = (settings: Record<string, unknown>, history: boolean) => haOf(at(folder, { 'ha.enabled': true, ...settings }), history)?.range.map(file => file.release);

        // A release without a fingerprint cannot be named by the script, and one that does not say whether it is relevant is not assumed to be.
        expect(names({ 'ha.baseline': '1.0.0' }, true)).toEqual(['1.1.0']);
        expect(names({ 'ha.baseline': '2.0.0' }, true)).toEqual([]);
        expect(names({}, true)).toEqual([]);
        expect(() => names({ 'ha.baseline': '1.0.0' }, false)).toThrow('releases/1.2.0.yaml does not say whether');
        // Without an HA baseline the release without the status stops first: nothing is assumed about it.
        expect(() => names({}, false)).toThrow('releases/1.2.0.yaml does not say whether');
        expect(haOf(at(folder, { 'ha.enabled': false, 'ha.baseline': '1.0.0' }), true)).toBeUndefined();
    });
});
