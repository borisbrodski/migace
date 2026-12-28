import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { folderWith, mig, type RunOptions } from './support.js';
import { temporaryFolder } from '../../tools/testing/temporary-folder.js';

/** A snippet with its parts, and a full and a minimal row for the table of the orders. */
const snippet = (name: string, uid: string, ...parts: string[]) => [
    `migration: ${name}`, `uid: ${uid}`, 'parts:', ...parts, 'testdata:', '  - table: orders', '    fill: all', '  - table: orders', '    fill: required',
].join('\n') + '\n';
const part = (name: string, sql: string) => [`  - ${name}:`, `      do: ${sql}`];
const native = (name: string, sql: string) => [`  - ${name}:`, '      native:', `        postgresql: ${sql}`];
const file = (name: string) => `migrations/${name}.migql.yaml`;
const TABLES = 'schema/10-tables.sql';
const orders = (...columns: string[]) => `create table orders (\n  id bigint primary key,\n  total integer not null${columns.map(each => `,\n  ${each}`).join('')}\n);\n`;
const NOTE = snippet('20260302-0900-order-note', '01JG0000000000000000000001', ...part('add-note', 'alter table orders add column note varchar(200)'));
const SHIP_BY = snippet('20260518-1000-order-ship-by', '01JG0000000000000000000002', ...part('add-ship-by', 'alter table orders add column ship_by date'));
const GIFT = snippet('20260601-0900-order-gift', '01JG0000000000000000000003', ...part('add-gift', 'alter table orders add column gift boolean'));
const MANUAL = 'https://migace.openbrod.org/docs/switching-rolling-upgrades/';

const write = (folder: string, name: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
};
const read = (folder: string, name: string) => fs.readFileSync(path.join(folder, name), 'utf8');
const run = (args: string[], folder: string, options: RunOptions = {}) => mig(args, { cwd: folder, ...options });
const statusOf = (folder: string, release: string) => /^ha-relevant: (\w+)$/m.exec(read(folder, `releases/${release}.yaml`))?.[1];
/** Every file of the project that the command may write, with its text. */
const written = (folder: string) => Object.fromEntries(['migace.yaml', ...fs.readdirSync(path.join(folder, 'releases')).map(name => `releases/${name}`)].map(name => [name, read(folder, name)]));

const templates = new Map<string, Promise<string>>();

/** A copy of a project that is built once for the tests of this file: the commands that build it take seconds. */
async function copyOf(name: string, build: () => Promise<string>): Promise<string> {
    if (!templates.has(name)) {
        templates.set(name, build().then(built => {
            const kept = temporaryFolder('migace-ha-enable-');
            fs.cpSync(built, kept, { recursive: true });
            return kept;
        }));
    }
    const folder = folderWith({});
    fs.cpSync(await templates.get(name)!, folder, { recursive: true });
    return folder;
}

afterAll(async () => {
    for (const template of templates.values()) {
        fs.rmSync(await template, { recursive: true, force: true });
    }
});

async function done(args: string[], folder: string): Promise<void> {
    const result = await run(args, folder);
    expect(result.stderr, args.join(' ')).toBe('');
    expect(result.code, args.join(' ')).toBe(0);
}

/**
 * A project without rolling upgrades: the baseline 1.0.0 of the dumps, the releases 1.0.0 and 1.1.0, and one snippet
 * that no release has. `second` is the snippet of 1.1.0, with the schema that it leads to.
 */
function shop(second = { text: SHIP_BY, schema: orders('note varchar(200)', 'ship_by date', 'gift boolean') }, more: Record<string, string> = {}): Promise<string> {
    return copyOf(JSON.stringify([second, more]), async () => {
        const folder = folderWith({ 'migace.yaml': 'dialects: [postgresql]\n', [TABLES]: orders('note varchar(200)'), [file('20260302-0900-order-note')]: NOTE, ...more });
        await done(['baseline', '1.0.0', '--no-llm'], folder);
        await done(['release', '1.0.0'], folder);
        write(folder, file('20260518-1000-order-ship-by'), second.text);
        write(folder, TABLES, second.schema.replace(',\n  gift boolean', ''));
        await done(['release', '1.1.0'], folder);
        write(folder, file('20260601-0900-order-gift'), GIFT);
        write(folder, TABLES, second.schema);
        return folder;
    });
}

const lines = (text: string) => text.split('\n').map(line => line.replace(/ in \d+\.\d s/, ' in 0.0 s'));

// M7.17-AC-09
describe('mig ha enable in a project that has rolling upgrades already', () => {
    test('changes nothing and says how to set the status of a release and the HA baseline', async () => {
        const folder = folderWith({ 'migace.yaml': 'ha:\n  enabled: true\n', [TABLES]: orders(), 'migrations/.keep': '' });

        const { code, stdout, stderr } = await run(['ha', 'enable', '--name', 'bookshop', '--yes'], folder);

        expect(stderr).toBe('');
        expect(stdout).toBe([
            'Rolling upgrades are on already: ha.enabled is true in migace.yaml. Nothing was changed.',
            '  The status of a release: mig release <version> --ha-relevant, or: mig release <version> --not-ha-relevant',
            '  The HA baseline: mig ha-baseline <release>; without a release it shows the HA baseline and the releases with a walk',
            '',
        ].join('\n'));
        expect(code).toBe(0);
        expect(read(folder, 'migace.yaml')).toBe('ha:\n  enabled: true\n');
    });
});

describe('mig ha', () => {
    test('has the one command enable: without it, and with disable, it says what there is', async () => {
        const folder = folderWith({ 'migace.yaml': '', [TABLES]: orders(), 'migrations/.keep': '' });

        const none = await run(['ha'], folder);
        const off = await run(['ha', 'disable'], folder);

        expect(none.stderr).toBe('mig ha: give what to do: mig ha enable.\n');
        expect(none.code).toBe(2);
        expect(off.stderr).toBe(`mig ha: there is no mig ha disable: switching rolling upgrades off is a few steps by hand, and the manual has them. See ${MANUAL}#switching-off\n`);
        expect(off.code).toBe(2);
    });
});

// M7.17-AC-05
describe('mig ha enable without a terminal', () => {
    test('stops without --relevant while a release file has no status, and names the releases', async () => {
        const folder = await shop();
        const before = written(folder);

        const { code, stderr } = await run(['ha', 'enable', '--name', 'bookshop', '--yes'], folder);

        expect(stderr).toBe('mig ha enable: the release files of 1.0.0 and 1.1.0 do not say whether instances of the release can still be running. '
            + 'Name those that can: --relevant <release>,<release>; every other release gets ha-relevant: false. With --relevant none, none can.\n');
        expect(code).toBe(2);
        expect(written(folder)).toEqual(before);
    });

    test('refuses a release of --relevant that has no file', async () => {
        const folder = await shop();

        const { code, stderr } = await run(['ha', 'enable', '--relevant', '1.1.0,1.5.0', '--yes'], folder);

        expect(stderr).toBe('mig ha enable: --relevant names the release 1.5.0, and there is no file releases/1.5.0.yaml. The releases: 1.0.0, 1.1.0.\n');
        expect(code).toBe(2);
    });

    // M7.17-AC-07
    test('prints the whole plan and writes nothing without --yes; with --dry-run it ends there without an error', async () => {
        const folder = await shop();
        const before = written(folder);
        const plan = [
            'The plan:',
            '  migace.yaml',
            '    name: bookshop',
            '    ha.enabled: true',
            '    ha.baseline: 1.1.0',
            '  releases/1.0.0.yaml',
            '    ha-relevant: false',
            '  releases/1.1.0.yaml',
            '    ha-relevant: true',
            '  The HA baseline is 1.1.0: mig test makes a walk of a rolling upgrade from 1.1.0.',
            '  Tried in a copy of the project: the proof passes, with 1 walk of a rolling upgrade.',
        ];

        const dry = await run(['ha', 'enable', '--name', 'bookshop', '--relevant', '1.1.0', '--dry-run'], folder);
        const unsure = await run(['ha', 'enable', '--name', 'bookshop', '--relevant', '1.1.0'], folder);

        expect(dry.stderr).toBe('');
        expect(lines(dry.stdout)).toEqual([...plan, 'Nothing was written.', '']);
        expect(dry.code).toBe(0);
        expect(lines(unsure.stdout)).toEqual([...plan, '']);
        expect(unsure.stderr).toBe('mig ha enable: nothing was written. Without a terminal, --yes writes the plan, and --dry-run only shows it.\n');
        expect(unsure.code).toBe(2);
        expect(written(folder)).toEqual(before);
    });

    // M7.17-AC-07, M7.17-AC-08
    test('with --yes it writes the settings and the status of every release, runs the proof, and ends with what no command can do', async () => {
        const folder = await shop();

        const { code, stdout, stderr } = await run(['ha', 'enable', '--name', 'bookshop', '--relevant', '1.1.0', '--yes'], folder);

        expect(stderr).toBe('');
        const printed = lines(stdout);
        expect(printed.slice(printed.indexOf('wrote migace.yaml'))).toEqual([
            'wrote migace.yaml',
            'wrote releases/1.0.0.yaml',
            'wrote releases/1.1.0.yaml',
            '',
            'mig test',
            'schema A   built from schema/                               ok',
            '1.0.0      loaded from baselines/1.0.0/                     ok',
            '1.0.0      migrated: 2 snippets, 2 parts                    ok',
            '1.0.0      test data: orders                                ok',
            '1.0.0      compared: A = B                                  ok',
            '1.0.0      run again: nothing left to do                    ok',
            'ha 1.1.0   at 1.1.0: baseline 1.0.0, 1 snippet, 1 part      ok',
            'ha 1.1.0   test data up to 1.1.0: orders                    ok',
            'ha 1.1.0   start: 1 snippet, 1 part; 1.1.0 still works      ok',
            'ha 1.1.0   start: the new version works; test data: orders  ok',
            'ha 1.1.0   finish: 0 snippets, 0 parts; A = finished        ok',
            'ha 1.1.0   proven from 1.1.0 in 0.0 s                       ok',
            'install    installed on an empty database                   ok',
            'install    compared: A = installed                          ok',
            'install    run again: nothing left to do                    ok',
            '',
            'Proven with 1 baseline and 1 walk of a rolling upgrade.',
            '',
            'What no command can do for you:',
            '  Check that every database holds the fingerprint of a release with a walk: 1.1.0. mig has no connection to your databases.',
            '  The phase start of an upgrade says so when a database holds another fingerprint, and names the way out: one upgrade with the application stopped.',
            `  The manual: ${MANUAL}`,
            '',
        ]);
        expect(code).toBe(0);
        expect(read(folder, 'migace.yaml')).toBe('dialects: [ postgresql ]\nname: bookshop\nha:\n  enabled: true\n  baseline: 1.1.0\n');
        expect([statusOf(folder, '1.0.0'), statusOf(folder, '1.1.0')]).toEqual(['false', 'true']);
        // The project is one with rolling upgrades from now on.
        expect((await run(['ha-baseline'], folder)).stdout).toContain('HA baseline: 1.1.0');
        expect((await run(['ha', 'enable'], folder)).stdout).toContain('Rolling upgrades are on already');
    });

    test('leaves nothing behind in the folder for temporary files: the copy in which it tried is removed, also after a proof that failed', async () => {
        const folder = await shop();
        const temporary = folderWith({});

        await run(['ha', 'enable', '--relevant', '1.1.0', '--dry-run'], folder, { temporary });
        expect(fs.readdirSync(temporary)).toEqual([]);

        await run(['ha', 'enable', '--relevant', '1.5.0', '--dry-run'], folder, { temporary });
        expect(fs.readdirSync(temporary)).toEqual([]);
    });

    test('with --relevant none no release can be running: no HA baseline, and no walk until a release is relevant', async () => {
        const folder = await shop();

        const { code, stdout, stderr } = await run(['ha', 'enable', '--relevant', 'none', '--dry-run'], folder);

        expect(stderr).toBe('');
        expect(lines(stdout)).toEqual([
            'The plan:',
            '  migace.yaml',
            '    ha.enabled: true',
            '  releases/1.0.0.yaml',
            '    ha-relevant: false',
            '  releases/1.1.0.yaml',
            '    ha-relevant: false',
            '  No release can be running, so there is no HA baseline and no walk yet. The first release with --ha-relevant becomes the HA baseline: mig ha-baseline <release>.',
            '  Tried in a copy of the project: the proof passes, with no walk of a rolling upgrade.',
            'Nothing was written.',
            '',
        ]);
        expect(code).toBe(0);
    });

    test('a release that --relevant names is relevant, also where its file said that it is not', async () => {
        const folder = await shop();
        write(folder, 'releases/1.1.0.yaml', read(folder, 'releases/1.1.0.yaml').replace(/^based-on:/m, 'ha-relevant: false\nbased-on:'));

        const { stdout } = await run(['ha', 'enable', '--relevant', '1.1.0', '--dry-run'], folder);

        expect(lines(stdout).slice(3, 8)).toEqual(['    ha.baseline: 1.1.0', '  releases/1.0.0.yaml', '    ha-relevant: false', '  releases/1.1.0.yaml', '    ha-relevant: true']);
    });

    test('keeps the status that a release file has, and takes the name of the setup that the project has', async () => {
        const folder = await shop();
        write(folder, 'migace.yaml', 'name: bookshop\n');
        write(folder, 'releases/1.0.0.yaml', read(folder, 'releases/1.0.0.yaml').replace(/^based-on:/m, 'ha-relevant: true\nbased-on:'));

        const { stdout, stderr } = await run(['ha', 'enable', '--relevant', '1.1.0', '--dry-run'], folder);

        expect(stderr).toBe('');
        expect(lines(stdout).slice(0, 6)).toEqual([
            'The plan:',
            '  migace.yaml',
            '    ha.enabled: true',
            '    ha.baseline: 1.0.0',
            '  releases/1.1.0.yaml',
            '    ha-relevant: true',
        ]);
    });
});

// M7.17-AC-05, M7.17-AC-07
describe('mig ha enable in a terminal', () => {
    test('asks for the name of the setup and for every release without a status, shows the plan, and writes after a yes', async () => {
        const folder = await shop();

        const { code, stdout } = await run(['ha', 'enable'], folder, { answers: ['bookshop', 'no', 'maybe', 'yes', 'yes'] });

        const printed = lines(stdout);
        expect(printed.slice(0, 5)).toEqual([
            'The name of the setup, which a cluster needs to tell the pods of this schema from others (enter for none): bookshop',
            'Can instances of the release 1.0.0 still be running? (yes/no) no',
            'Can instances of the release 1.1.0 still be running? (yes/no) maybe',
            'Answer yes or no. yes',
            'The plan:',
        ]);
        expect(printed).toContain('Write this? (yes/no) yes');
        expect(printed).toContain('wrote migace.yaml');
        expect(code).toBe(0);
        expect(read(folder, 'migace.yaml')).toContain('name: bookshop\nha:\n  enabled: true\n  baseline: 1.1.0\n');
        expect([statusOf(folder, '1.0.0'), statusOf(folder, '1.1.0')]).toEqual(['false', 'true']);
    });

    test('writes nothing after a no, and asks no name where an empty one is given', async () => {
        const folder = await shop();
        const before = written(folder);

        const { code, stdout } = await run(['ha', 'enable'], folder, { answers: ['', 'no', 'yes', 'no'] });

        expect(lines(stdout).slice(-3)).toEqual(['Write this? (yes/no) no', 'Nothing was written.', '']);
        expect(stdout).not.toContain('    name:');
        expect(code).toBe(0);
        expect(written(folder)).toEqual(before);
    });

    test('asks for no name in a project that has one', async () => {
        const folder = await shop();
        write(folder, 'migace.yaml', 'name: bookshop\n');

        const { stdout } = await run(['ha', 'enable', '--dry-run'], folder, { answers: ['no', 'yes'] });

        expect(lines(stdout).slice(0, 3)).toEqual([
            'Can instances of the release 1.0.0 still be running? (yes/no) no', 'Can instances of the release 1.1.0 still be running? (yes/no) yes', 'The plan:',
        ]);
    });

    test('asks nothing that an option answers', async () => {
        const folder = await shop();

        const { stdout } = await run(['ha', 'enable', '--name', 'bookshop', '--relevant', '1.1.0', '--dry-run'], folder, { answers: [] });

        expect(lines(stdout)[0]).toBe('The plan:');
    });
});

// M7.17-AC-06
describe('mig ha enable with a release from which no rolling upgrade can be proven', () => {
    /** The snippet of 1.1.0 drops a column in the phase start, in the SQL of PostgreSQL: an instance of 1.0.0 would miss it. */
    const breaking = {
        text: snippet('20260518-1000-order-ship-by', '01JG0000000000000000000002', ...native('drop-note', 'alter table orders drop column note')),
        schema: orders('gift boolean'),
    };

    test('proposes the next relevant release with which the proof passes, and names the snippet and the reason for the release that it leaves behind', async () => {
        const folder = await shop(breaking);

        const { code, stdout, stderr } = await run(['ha', 'enable', '--relevant', '1.0.0,1.1.0', '--dry-run'], folder);

        expect(stderr).toBe('');
        expect(lines(stdout)).toEqual([
            'The plan:',
            '  migace.yaml',
            '    ha.enabled: true',
            '    ha.baseline: 1.1.0',
            '  releases/1.0.0.yaml',
            '    ha-relevant: true',
            '  releases/1.1.0.yaml',
            '    ha-relevant: true',
            '  The HA baseline is 1.1.0: mig test makes a walk of a rolling upgrade from 1.1.0.',
            '  Left behind: 1.0.0. It has ha-relevant: true and gets no walk, because the proof fails with it as the HA baseline:',
            '    ha 1.0.0   start: 1.0.0 no longer works                     FAILED',
            '      ✗ 20260518-1000-order-ship-by, part drop-note: an application of the release 1.0.0 no longer works after this part',
            '          column-gone: The column orders.note is gone.',
            '        Instances of the release 1.0.0 run during the phase start. A part that takes from them what they use belongs in the phase finish: add "phase: finish" to it.',
            '    A database at 1.0.0 is upgraded with the application stopped. If no instance of it runs any more: mig release 1.0.0 --not-ha-relevant',
            '  Tried in a copy of the project: the proof passes, with 1 walk of a rolling upgrade.',
            'Nothing was written.',
            '',
        ]);
        expect(code).toBe(0);
    });

    test('stops and writes nothing when the proof passes with no relevant release, with the reason for each', async () => {
        const folder = await shop(breaking);
        const before = written(folder);

        const { code, stdout, stderr } = await run(['ha', 'enable', '--relevant', '1.0.0', '--yes'], folder);

        expect(lines(stdout)).toEqual([
            'With no relevant release as the HA baseline the proof passes:',
            '  1.0.0:',
            '    ha 1.0.0   start: 1.0.0 no longer works                     FAILED',
            '      ✗ 20260518-1000-order-ship-by, part drop-note: an application of the release 1.0.0 no longer works after this part',
            '          column-gone: The column orders.note is gone.',
            '        Instances of the release 1.0.0 run during the phase start. A part that takes from them what they use belongs in the phase finish: add "phase: finish" to it.',
            '',
        ]);
        expect(stderr).toBe('mig ha enable: nothing was written. Correct what the proof shows, or name other releases with --relevant.\n');
        expect(code).toBe(1);
        expect(written(folder)).toEqual(before);
    });
});

// M7.17-AC-05, M7.17-AC-07
describe('mig ha enable says what stands in the way, before it asks', () => {
    test('a project without a baseline of the dumps: no walk can be made, and the plan says that nothing is proven', async () => {
        const folder = await shop();
        fs.rmSync(path.join(folder, 'baselines'), { recursive: true });

        const { stdout } = await run(['ha', 'enable', '--relevant', '1.1.0', '--dry-run'], folder);

        const printed = lines(stdout);
        expect(printed.slice(0, 2)).toEqual([
            'In the way: the project has no baseline of the dumps, and every walk of a rolling upgrade starts at one. Nothing will be proven until it has one: mig baseline <name>.',
            'The plan:',
        ]);
        expect(printed).toContain('  Tried in a copy of the project: the build passes. No rolling upgrade is proven: there is no baseline of the dumps.');
    });

    // M7.17-AC-08: the proof after writing says what is not proven, and the command ends as the proof does
    test('a project without a baseline of the dumps is switched on all the same, and the command ends with the error of the proof', async () => {
        const folder = await shop();
        fs.rmSync(path.join(folder, 'baselines'), { recursive: true });

        const { code, stdout, stderr } = await run(['ha', 'enable', '--relevant', '1.1.0', '--yes'], folder);

        expect(read(folder, 'migace.yaml')).toContain('ha:\n  enabled: true\n  baseline: 1.1.0\n');
        expect(stderr).toMatch(/^mig test: the migrations are not proven: there is no baseline\./);
        expect(stdout).toContain(`  The manual: ${MANUAL}`);
        expect(code).toBe(1);
    });

    test('a release file of the form before, which does not keep what the release shipped: no walk can start at it', async () => {
        const folder = await shop();
        write(folder, 'releases/1.1.0.yaml', read(folder, 'releases/1.1.0.yaml').replace('format: 2\n', '').replace('\nchecksums:', '\nsnippets:').replace(/\n(?:digests|objects):[^]*$/, '\n'));

        const { stdout } = await run(['ha', 'enable', '--relevant', '1.1.0', '--dry-run'], folder);

        expect(lines(stdout)[0]).toBe('In the way: releases/1.1.0.yaml is of the form before, which does not keep the snippets and objects of the release, so no walk can start at it. '
            + 'Add them from the revision of the release: mig release 1.1.0 --at <revision>');
    });

    test('the triggers of schema/ are in the plan: a person has to read each of them', async () => {
        const folder = await shop(undefined, {
            'schema/20-triggers.sql': 'create function touch() returns trigger language plpgsql as $$ begin return new; end $$;\n\n'
                + 'create trigger orders_touch before update on orders for each row execute function touch();\n',
        });

        const { stdout } = await run(['ha', 'enable', '--relevant', '1.1.0', '--dry-run'], folder);

        expect(lines(stdout)).toContain('  Triggers of schema/ that a person has to read, because a trigger fires for the old and the new version alike: orders_touch on orders (schema/20-triggers.sql:3). '
            + 'When it is right for both, list it: ha.triggers.allowed. See https://migace.openbrod.org/docs/zero-downtime#triggers');
        // A trigger that the project has accepted already is not listed again.
        write(folder, 'migace.yaml', 'ha:\n  triggers:\n    allowed: [orders_touch]\n');
        expect((await run(['ha', 'enable', '--relevant', '1.1.0', '--dry-run'], folder)).stdout).not.toContain('Triggers of schema/');
    });
});

// M7.17-AC-07
describe('mig ha enable writes every file or none', () => {
    // The test takes the right to write from a folder. Windows has no such right of a folder, and the user root
    // writes everywhere whatever the rights say: for both the command would write, so the test is left out.
    const writesEverywhere = process.platform === 'win32' || process.getuid?.() === 0;

    test.skipIf(writesEverywhere)('a release file that cannot be written leaves the project file as it was', async () => {
        const folder = await shop();
        const before = written(folder);
        fs.chmodSync(path.join(folder, 'releases'), 0o555);
        try {
            const { code, stderr } = await run(['ha', 'enable', '--relevant', '1.1.0', '--yes'], folder);

            expect(stderr).toMatch(/^mig ha enable: nothing was written: .*releases/);
            expect(code).toBe(2);
        } finally {
            fs.chmodSync(path.join(folder, 'releases'), 0o755);
        }
        expect(written(folder)).toEqual(before);
        expect(fs.readdirSync(folder).filter(name => name.includes('.new'))).toEqual([]);
    });
});

describe('mig ha enable in a project that it cannot try in a copy', () => {
    test('stops for a folder of a setting that lies outside the project folder', async () => {
        const folder = await shop();
        const outside = `${folder}-schema`;
        fs.cpSync(path.join(folder, 'schema'), outside, { recursive: true });
        try {
            write(folder, 'migace.yaml', `schema: ../${path.basename(outside)}\n`);

            const { code, stderr } = await run(['ha', 'enable', '--relevant', '1.1.0', '--yes'], folder);

            expect(stderr).toBe(`mig ha enable: the setting schema names a folder outside the project folder, ../${path.basename(outside)}. `
                + `The command tries its changes in a copy of the project folder first, and that folder is not in it. Follow the manual by hand: ${MANUAL}\n`);
            expect(code).toBe(2);
        } finally {
            fs.rmSync(outside, { recursive: true, force: true });
        }
    });
});
