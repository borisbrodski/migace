import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { readReleaseFile, writeReleaseFile } from '@openbrod/migace-migql';
import { folderWith, mig } from './support.js';
import { temporaryFolder } from '../../tools/testing/temporary-folder.js';

/** A snippet with its parts, and a full and a minimal row for the table of the orders: the proof wants both after a snippet that changes the table. */
const snippet = (name: string, uid: string, ...parts: string[]) => [
    `migration: ${name}`, `uid: ${uid}`, 'parts:', ...parts, 'testdata:', '  - table: orders', '    fill: all', '  - table: orders', '    fill: required',
].join('\n') + '\n';
const part = (name: string, sql: string, phase?: 'finish') => [`  - ${name}:`, `      do: ${sql}`, ...(phase ? [`      phase: ${phase}`] : [])];
/**
 * A part in the SQL of PostgreSQL, for what MigQL has no statement. A drop of a column is written so here where a test
 * needs a part of the phase start that breaks the release before: MigQL's own drop carries both phases and breaks nothing.
 */
const native = (name: string, sql: string, phase?: 'finish') => [`  - ${name}:`, '      native:', `        postgresql: ${sql}`, ...(phase ? [`      phase: ${phase}`] : [])];
const NOTE = snippet('20260302-0900-order-note', '01JG0000000000000000000001', ...part('add-note', 'alter table orders add column note varchar(200)'));
const SHIP_BY = '20260518-1000-order-ship-by';
const GIFT = '20260601-0900-order-gift';
const file = (name: string) => `migrations/${name}.migql.yaml`;
const TABLES = 'schema/10-tables.sql';
const orders = (...more: string[]) => `create table orders (\n  id bigint primary key,\n  total integer not null,\n  note varchar(200)${more.map(each => `,\n  ${each}`).join('')}\n);\n`;

const write = (folder: string, name: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
};
const run = (args: string[], folder: string) => mig(args, { cwd: folder });
/** The lines of the report, without the details below a failed step, and with every time as 0.0 s. */
const steps = (stdout: string) => stdout.split('\n').filter(line => /^\S/.test(line)).map(line => line.replace(/ in \d+\.\d s/, ' in 0.0 s'));
const ok = (label: string, text: string) => `${label.padEnd(10)} ${text.padEnd(48)} ok`;
const failed = (label: string, text: string) => `${label.padEnd(10)} ${text.padEnd(48)} FAILED`;

const templates = new Map<string, Promise<string>>();

/** A copy of a project that is built once for the tests of this file: the commands that build it take seconds. */
async function copyOf(name: string, build: () => Promise<string>): Promise<string> {
    if (!templates.has(name)) {
        templates.set(name, build().then(built => {
            const kept = temporaryFolder('migace-ha-');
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

const FIRST_RELEASE = [['baseline', '1.0.0', '--no-llm'], ['release', '1.0.0', '--ha-relevant'], ['ha-baseline', '1.0.0']];

/** A project with rolling upgrades at its release 1.0.0, which is the HA baseline and the baseline of the dumps. `more` names and gives further files of its schema. */
function atFirstRelease(more: Record<string, string> = {}): Promise<string> {
    return copyOf(`first ${JSON.stringify(more)}`, async () => {
        const folder = folderWith({ 'migace.yaml': 'ha:\n  enabled: true\n', [TABLES]: orders(), [file('20260302-0900-order-note')]: NOTE, ...more });
        for (const command of FIRST_RELEASE) {
            const done = await run(command, folder);
            expect(done.stderr).toBe('');
            expect(done.code).toBe(0);
        }
        return folder;
    });
}

/** The project after its first release, with one more snippet and the schema that the snippet leads to. */
async function withSnippet(name: string, parts: string[], schema: string, folder?: string): Promise<string> {
    const project = folder ?? await atFirstRelease();
    write(project, file(name), snippet(name, `01JG00000000000000000000${name.slice(4, 6)}`, ...parts));
    write(project, TABLES, schema);
    return project;
}

const MAIN = [
    ok('schema A', 'built from schema/'),
    ok('1.0.0', 'loaded from baselines/1.0.0/'),
];

// M7.9-AC-07, M7.9-AC-10, M7.9-AC-11
// M7.40-AC-15: the walk of a rolling upgrade holds a new sequence against the keys that the release had, as the upgrade of a baseline does.
describe('A walk whose upgrade creates a sequence for the key of a table with rows', () => {
    const SEQUENCE = 'create sequence orders_seq increment by 50';
    const BEHIND = "select setval('orders_seq', max(id)::bigint) from orders having max(id) >= 1";

    test('fails at its end where the sequence would give a number at or below a key of the release, and names the part to write', async () => {
        const folder = await withSnippet(GIFT, native('create-sequence', SEQUENCE), `${orders()}${SEQUENCE};\n`);

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(steps(stdout)).toContain(failed('ha 1.0.0', 'finish: 1 sequence below the rows'));
        expect(stdout).toContain('the sequence orders_seq would give 1 next, and orders.id has the key 9223372036854775807 from before the upgrade');
    });

    test('is proven where a part sets the sequence behind the rows', async () => {
        const folder = await withSnippet(GIFT, [...native('create-sequence', SEQUENCE), ...native('start-behind-the-rows', BEHIND)], `${orders()}${SEQUENCE};\n`);

        const { code, stdout } = await run(['test'], folder);

        expect(steps(stdout)).toContain(ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'));
        expect(code).toBe(0);
    });
});

describe('mig test in a project with rolling upgrades', () => {
    test('makes a walk for the release of the range, after the proof without phases: to the release, the phase start, the phase finish, and its time', async () => {
        const folder = await withSnippet(SHIP_BY, part('add-ship-by', 'alter table orders add column ship_by date'), orders('ship_by date'));

        const { code, stdout, stderr } = await run(['test'], folder);

        expect(stderr).toBe('');
        expect(steps(stdout)).toEqual([
            ...MAIN,
            ok('1.0.0', 'migrated: 1 snippet, 1 part'),
            ok('1.0.0', 'test data: orders'),
            ok('1.0.0', 'compared: A = B'),
            ok('1.0.0', 'run again: nothing left to do'),
            ok('ha 1.0.0', 'at 1.0.0: baseline 1.0.0, 0 snippets, 0 parts'),
            ok('ha 1.0.0', 'test data up to 1.0.0: orders'),
            ok('ha 1.0.0', 'start: 1 snippet, 1 part; 1.0.0 still works'),
            ok('ha 1.0.0', 'start: the new version works; test data: orders'),
            ok('ha 1.0.0', 'finish: 0 snippets, 0 parts; A = finished'),
            ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'),
            ok('install', 'installed on an empty database'),
            ok('install', 'compared: A = installed'),
            ok('install', 'run again: nothing left to do'),
            'Proven with 1 baseline and 1 walk of a rolling upgrade.',
        ]);
        expect(code).toBe(0);
    });

    // M7.13-AC-04, findings 3 and 5 of the trial
    test('with a baseline of the dumps, mig ha-baseline has no note about one; and the script names the release from which its phase start may run', async () => {
        const folder = await withSnippet(SHIP_BY, part('add-ship-by', 'alter table orders add column ship_by date'), orders('ship_by date'));

        expect((await run(['ha-baseline'], folder)).stdout).toBe(['HA baseline: 1.0.0', 'mig test makes a walk of a rolling upgrade from each of these releases:', '  1.0.0', ''].join('\n'));
        expect((await run(['compile'], folder)).code).toBe(0);
        // M7.17-AC-01: the release with its fingerprint, never alone.
        expect(fs.readFileSync(path.join(folder, 'build/migace/migration-script-pg.sql'), 'utf8')).toMatch(/Compatible is the release 1\.0\.0 \(s1:[0-9a-f]{64}\); this database does not hold its fingerprint\./);
    });

    // M7.13-AC-04, finding 3 of the trial: a project that starts with its schema alone
    test('says that it made no walk when the project has no baseline of the dumps: a walk starts at one', async () => {
        const folder = folderWith({ 'migace.yaml': 'ha:\n  enabled: true\n', [TABLES]: orders(), 'migrations/.keep': '' });
        for (const command of [['release', '1.0.0', '--ha-relevant'], ['ha-baseline', '1.0.0']]) {
            expect(await run(command, folder)).toMatchObject({ code: 0 });
        }

        const { code, stdout } = await run(['test'], folder);

        expect(steps(stdout).slice(-2)).toEqual([
            'note: no walk of a rolling upgrade was made: the project has no baseline of the dumps, and every walk starts at one. mig baseline <name> makes it.',
            'Proven with 0 baselines.',
        ]);
        expect(code).toBe(0);
    });

    // M7.15-AC-02: the walk from a release of the range is its upgrade, as the list above shows; another newest release gets the plain one
    test('makes the upgrade from the newest release without phases, when no instance of it runs and so no walk starts there', async () => {
        const folder = await withSnippet(SHIP_BY, part('add-ship-by', 'alter table orders add column ship_by date'), orders('ship_by date'));
        expect((await run(['release', '1.1.0', '--not-ha-relevant'], folder)).code).toBe(0);
        await withSnippet(GIFT, part('add-gift', 'alter table orders add column gift boolean'), orders('ship_by date', 'gift boolean'), folder);

        const { code, stdout } = await run(['test'], folder);

        expect(steps(stdout).filter(line => line.startsWith('at 1.1.0'))).toEqual([
            ok('at 1.1.0', 'the release 1.1.0 on baseline 1.0.0'), ok('at 1.1.0', 'migrated: 1 snippet, 1 part'), ok('at 1.1.0', 'test data: orders'),
            ok('at 1.1.0', 'compared: A = B'), ok('at 1.1.0', 'run again: nothing left to do'),
        ]);
        expect(code).toBe(0);
    });

    // M7.9-AC-07
    test('fails when a part of the phase start takes away what the release uses: it names the release, the snippet and its part, the rule and the object, and the phase finish', async () => {
        const folder = await withSnippet(SHIP_BY, native('drop-note', 'alter table orders drop column note'), orders().replace(',\n  note varchar(200)', ''));

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(stdout).toContain([
            failed('ha 1.0.0', 'start: 1.0.0 no longer works'),
            '  ✗ 20260518-1000-order-ship-by, part drop-note: an application of the release 1.0.0 no longer works after this part',
            '      column-gone: The column orders.note is gone.',
            '    Instances of the release 1.0.0 run during the phase start. A part that takes from them what they use belongs in the phase finish: add "phase: finish" to it.',
            '',
        ].join('\n'));
        // The proof without phases passes: the schema at the end is the one of schema/.
        expect(steps(stdout)).toContain(ok('1.0.0', 'compared: A = B'));
        expect(steps(stdout).filter(line => line.startsWith('ha '))).toEqual([
            ok('ha 1.0.0', 'at 1.0.0: baseline 1.0.0, 0 snippets, 0 parts'), ok('ha 1.0.0', 'test data up to 1.0.0: orders'), failed('ha 1.0.0', 'start: 1.0.0 no longer works'),
        ]);
        expect(steps(stdout).at(-1)).toBe('Not proven: 1 of 1 walk of a rolling upgrade failed.');
    });

    // M7.9-AC-07, M7.9-AC-10
    test('passes when that part is of the phase finish: after the second pass the schema is the one of schema/', async () => {
        const folder = await withSnippet(SHIP_BY, [...part('add-ship-by', 'alter table orders add column ship_by date'), ...part('drop-note', 'alter table orders drop column note', 'finish')],
            orders('ship_by date').replace(',\n  note varchar(200)', ''));

        const { code, stdout } = await run(['test'], folder);

        expect(steps(stdout).filter(line => line.startsWith('ha '))).toEqual([
            ok('ha 1.0.0', 'at 1.0.0: baseline 1.0.0, 0 snippets, 0 parts'),
            ok('ha 1.0.0', 'test data up to 1.0.0: orders'),
            ok('ha 1.0.0', 'start: 1 snippet, 1 part; 1.0.0 still works'),
            ok('ha 1.0.0', 'start: the new version works; test data: orders'),
            ok('ha 1.0.0', 'finish: 1 snippet, 1 part; A = finished'),
            ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'),
        ]);
        expect(code).toBe(0);
    });

    // M7.9-AC-09
    test('fails when a part of the phase start drops a column and a later one adds it again, although the schema at the end of the pass would pass', async () => {
        const folder = await withSnippet(SHIP_BY, native('drop-note', 'alter table orders drop column note'), orders());
        await withSnippet(GIFT, part('add-note-again', 'alter table orders add column note varchar(200)'), orders(), folder);

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(stdout).toContain('  ✗ 20260518-1000-order-ship-by, part drop-note: an application of the release 1.0.0 no longer works after this part\n      column-gone: The column orders.note is gone.\n');
        // Each part is named with what it broke, and nothing twice: the part that brings the column back breaks nothing.
        expect(stdout).not.toContain('part add-note-again');
        expect(steps(stdout)).toContain(ok('1.0.0', 'compared: A = B'));
    });

    test('names every part that breaks something with what it broke, once', async () => {
        const folder = await withSnippet(SHIP_BY, [...native('drop-note', 'alter table orders drop column note'), ...native('drop-total', 'alter table orders drop column total')],
            'create table orders (\n  id bigint primary key\n);\n');

        const { stdout } = await run(['test'], folder);

        expect(stdout).toContain([
            '  ✗ 20260518-1000-order-ship-by, part drop-note: an application of the release 1.0.0 no longer works after this part',
            '      column-gone: The column orders.note is gone.',
            '  ✗ 20260518-1000-order-ship-by, part drop-total: an application of the release 1.0.0 no longer works after this part',
            '      column-gone: The column orders.total is gone.',
            '    Instances of the release 1.0.0 run',
        ].join('\n'));
    });

    // M7.9-AC-07
    test('reports a part that fails in its phase, with the walk: the phase start runs without the parts of the phase finish before it', async () => {
        const folder = await withSnippet(SHIP_BY, part('add-ship-by', 'alter table orders add column ship_by date', 'finish'), orders('ship_by date'));
        await withSnippet(GIFT, part('fill-ship-by', 'update orders set ship_by = current_date'), orders('ship_by date'), folder);

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(steps(stdout)).toContain(ok('1.0.0', 'compared: A = B'));
        expect(stdout).toContain([
            failed('ha 1.0.0', 'start: stopped'),
            '  ✗ 20260601-0900-order-gift, part fill-ship-by failed in the walk from the release 1.0.0',
            '    update orders set ship_by = current_date',
            '    ERROR: column "ship_by" of relation "orders" does not exist',
            '',
        ].join('\n'));
    });
});

// M7.9-AC-07, M7.9-AC-10: the two passes run the parts in another order than a run without phases does.
describe('The phase finish of a walk', () => {
    test('reports a part that fails in it, with the walk: a part of the phase start of a later snippet has run before it', async () => {
        const folder = await withSnippet(SHIP_BY, native('total-not-999', 'alter table orders add constraint ck_total check (total <> 999)', 'finish'),
            orders('constraint ck_total check (total <> 999)'));
        // Without phases the constraint is there first, and this part writes nothing.
        await withSnippet(GIFT, native('write-999', "insert into orders (id, total) select 999, 999 where not exists (select 1 from pg_constraint where conname = 'ck_total')"),
            orders('constraint ck_total check (total <> 999)'), folder);

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(steps(stdout)).toContain(ok('1.0.0', 'compared: A = B'));
        expect(steps(stdout).filter(line => line.startsWith('ha '))).toEqual([
            ok('ha 1.0.0', 'at 1.0.0: baseline 1.0.0, 0 snippets, 0 parts'),
            ok('ha 1.0.0', 'test data up to 1.0.0: orders'),
            ok('ha 1.0.0', 'start: 1 snippet, 1 part; 1.0.0 still works'),
            ok('ha 1.0.0', 'start: the new version works; test data: orders'),
            failed('ha 1.0.0', 'finish: stopped'),
        ]);
        expect(stdout).toContain('  ✗ 20260518-1000-order-ship-by, part total-not-999 failed in the walk from the release 1.0.0\n');
    });

    test('must leave the schema of schema/: a walk fails when its two passes leave another one than the run without phases', async () => {
        const folder = await withSnippet(SHIP_BY, part('add-gift', 'alter table orders add column gift boolean', 'finish'), orders());
        // Without phases this part drops the column that the part before it added. In a walk it runs first, and the column stays.
        await withSnippet(GIFT, native('drop-gift', 'alter table orders drop column if exists gift'), orders(), folder);

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(steps(stdout)).toContain(ok('1.0.0', 'compared: A = B'));
        expect(stdout).toContain([
            failed('ha 1.0.0', 'finish: 1 difference'),
            '  ✗ A and the finished schema differ',
            '    expected: schema/; actual: the baseline 1.0.0 at the release 1.0.0, after the phases start and finish',
            '    unexpected  column orders.gift',
            '',
        ].join('\n'));
    });
});

/** The project with a second release, 1.1.0, that adds the day to ship by. Both releases are in the range. */
function atSecondRelease(more: Record<string, string> = {}): Promise<string> {
    return copyOf(`second ${JSON.stringify(more)}`, async () => {
        const folder = await withSnippet(SHIP_BY, part('add-ship-by', 'alter table orders add column ship_by date'), orders('ship_by date'), await atFirstRelease(more));
        expect((await run(['release', '1.1.0', '--ha-relevant'], folder)).code).toBe(0);
        return folder;
    });
}

const walks = (stdout: string) => steps(stdout).filter(line => line.startsWith('ha '));

// M7.9-AC-07, M7.9-AC-11
describe('The walks of mig test', () => {
    test('are one for each release of the range: each from the baseline to its release, then through the snippets after it', async () => {
        const folder = await atSecondRelease();
        await withSnippet(GIFT, part('add-gift', 'alter table orders add column gift boolean'), orders('ship_by date', 'gift boolean'), folder);

        const { code, stdout, stderr } = await run(['test'], folder);

        expect(stderr).toBe('');
        expect(walks(stdout)).toEqual([
            ok('ha 1.0.0', 'at 1.0.0: baseline 1.0.0, 0 snippets, 0 parts'),
            ok('ha 1.0.0', 'test data up to 1.0.0: orders'),
            ok('ha 1.0.0', 'start: 2 snippets, 2 parts; 1.0.0 still works'),
            ok('ha 1.0.0', 'start: the new version works; test data: orders'),
            ok('ha 1.0.0', 'finish: 0 snippets, 0 parts; A = finished'),
            ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'),
            ok('ha 1.1.0', 'at 1.1.0: baseline 1.0.0, 1 snippet, 1 part'),
            ok('ha 1.1.0', 'test data up to 1.1.0: orders'),
            ok('ha 1.1.0', 'start: 1 snippet, 1 part; 1.1.0 still works'),
            ok('ha 1.1.0', 'start: the new version works; test data: orders'),
            ok('ha 1.1.0', 'finish: 0 snippets, 0 parts; A = finished'),
            ok('ha 1.1.0', 'proven from 1.1.0 in 0.0 s'),
        ]);
        expect(steps(stdout).at(-1)).toBe('Proven with 1 baseline and 2 walks of rolling upgrades.');
        expect(code).toBe(0);
    });

    test('name the release that a part breaks: a column of the second release is nothing that the first one uses', async () => {
        const folder = await atSecondRelease();
        await withSnippet(GIFT, native('drop-ship-by', 'alter table orders drop column ship_by'), orders(), folder);

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(walks(stdout).filter(line => !line.includes(' at 1.') && !line.includes('test data up to'))).toEqual([
            ok('ha 1.0.0', 'start: 2 snippets, 2 parts; 1.0.0 still works'),
            ok('ha 1.0.0', 'start: the new version works; test data: orders'),
            ok('ha 1.0.0', 'finish: 0 snippets, 0 parts; A = finished'),
            ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'),
            failed('ha 1.1.0', 'start: 1.1.0 no longer works'),
        ]);
        expect(stdout).toContain('  ✗ 20260601-0900-order-gift, part drop-ship-by: an application of the release 1.1.0 no longer works after this part\n      column-gone: The column orders.ship_by is gone.\n');
        expect(steps(stdout).at(-1)).toBe('Not proven: 1 of 2 walks of rolling upgrades failed.');
    });

    // M7.9-AC-11
    test('are not repeated for a release with the same state and the same snippets after it: it has the result of the other walk', async () => {
        const folder = await atSecondRelease();
        // A release without a snippet of its own: for the proof a database at it is one at the release before.
        expect((await run(['release', '1.1.1', '--ha-relevant'], folder)).code).toBe(0);
        await withSnippet(GIFT, native('drop-ship-by', 'alter table orders drop column ship_by'), orders(), folder);

        const { stdout } = await run(['test', '--dump', 'dumps'], folder);

        expect(walks(stdout).slice(-2)).toEqual([failed('ha 1.1.0', 'start: 1.1.0 no longer works'), failed('ha 1.1.1', 'the walk from 1.1.0')]);
        expect(steps(stdout).at(-1)).toBe('Not proven: 1 of 2 walks of rolling upgrades failed.');
        // A walk that was not made leaves no database.
        expect(fs.readdirSync(path.join(folder, 'dumps')).filter(name => name.startsWith('ha-'))).toEqual(['ha-1.0.0-from-1.0.0.sql', 'ha-1.1.0-from-1.0.0.sql']);
    });

    // M7.11-AC-06
    test('are made for two releases with the same snippets in another text: a release that changed a snippet is another state', async () => {
        const MARK = (text: string) => [...part('add-ship-by', 'alter table orders add column ship_by date'), ...part('mark', `update orders set note = '${text}'`)];
        const folder = await withSnippet(SHIP_BY, MARK('as 1.1.0 shipped it'), orders('ship_by date'));
        expect((await run(['release', '1.1.0', '--ha-relevant'], folder)).code).toBe(0);
        write(folder, file(SHIP_BY), snippet(SHIP_BY, '01JG00000000000000000000' + '05\nchanged: Another text', ...MARK('as 1.2.0 shipped it')));
        expect(await run(['release', '1.2.0', '--ha-relevant'], folder)).toMatchObject({ code: 0, stderr: '' });

        const { code, stdout } = await run(['test', '--dump', 'dumps'], folder);

        expect(walks(stdout).filter(line => line.includes('proven from') || line.includes('the walk from'))).toEqual([
            ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'), ok('ha 1.1.0', 'proven from 1.1.0 in 0.0 s'), ok('ha 1.2.0', 'proven from 1.2.0 in 0.0 s'),
        ]);
        expect(code).toBe(0);
        expect(fs.readFileSync(path.join(folder, 'dumps/ha-1.1.0-from-1.0.0.sql'), 'utf8')).toContain("'as 1.1.0 shipped it'");
        expect(fs.readFileSync(path.join(folder, 'dumps/ha-1.2.0-from-1.0.0.sql'), 'utf8')).toContain("'as 1.2.0 shipped it'");
    });

    test('fail for a baseline of the dumps that is newer than the release', async () => {
        const folder = await atSecondRelease();
        write(folder, 'migace.yaml', 'ha:\n  enabled: true\n  baseline: 1.1.0\n');
        expect((await run(['baseline', '1.1.0', '--no-llm'], folder)).code).toBe(0);
        fs.rmSync(path.join(folder, 'baselines/1.0.0'), { recursive: true });
        write(folder, 'migace.yaml', 'ha:\n  enabled: true\n  baseline: 1.0.0\n');

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(stdout).toContain([
            failed('ha 1.0.0', 'at 1.0.0: the baseline 1.1.0 is newer'),
            '  ✗ the baseline 1.1.0 has run 20260518-1000-order-ship-by, which the release 1.0.0 does not have.',
            '    Every walk starts at the baseline of the dumps. Move the HA baseline: mig ha-baseline <release>.',
        ].join('\n'));
    });

    // M7.9 choice 2
    test('start at every baseline of the dumps: with two baselines each release has two walks', async () => {
        const folder = await atSecondRelease();
        fs.cpSync(path.join(folder, 'baselines/1.0.0'), path.join(folder, 'baselines/copy'), { recursive: true });
        fs.renameSync(path.join(folder, 'baselines/copy/1.0.0.sql'), path.join(folder, 'baselines/copy/copy.sql'));

        const { code, stdout } = await run(['test', '--dump', 'dumps'], folder);

        expect(walks(stdout).filter(line => line.includes(' at 1.'))).toEqual([
            ok('ha 1.0.0', 'at 1.0.0: baseline 1.0.0, 0 snippets, 0 parts'), ok('ha 1.1.0', 'at 1.1.0: baseline 1.0.0, 1 snippet, 1 part'),
            ok('ha 1.0.0', 'at 1.0.0: baseline copy, 0 snippets, 0 parts'), ok('ha 1.1.0', 'at 1.1.0: baseline copy, 1 snippet, 1 part'),
        ]);
        expect(steps(stdout).at(-1)).toBe('Proven with 2 baselines and 4 walks of rolling upgrades.');
        expect(fs.readdirSync(path.join(folder, 'dumps')).filter(name => name.startsWith('ha-'))).toEqual([
            'ha-1.0.0-from-1.0.0.sql', 'ha-1.0.0-from-copy.sql', 'ha-1.1.0-from-1.0.0.sql', 'ha-1.1.0-from-copy.sql',
        ]);
        expect(code).toBe(0);
    });

    test('fail at their start for a baseline that cannot be loaded', async () => {
        const folder = await atFirstRelease();
        const [dump] = fs.readdirSync(path.join(folder, 'baselines/1.0.0')).filter(name => name.endsWith('.sql'));
        fs.appendFileSync(path.join(folder, 'baselines/1.0.0', dump), '\nselect from a table that is not there;\n');

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(walks(stdout)).toEqual([failed('ha 1.0.0', 'loaded from baselines/1.0.0/')]);
        expect(steps(stdout).at(-1)).toBe('Not proven: 1 of 1 baseline failed, and 1 of 1 walk of a rolling upgrade failed.');
    });

    test('leave their databases in the folder of --dump, one per walk', async () => {
        const folder = await atSecondRelease();

        await run(['test', '--dump', 'dumps'], folder);

        expect(fs.readdirSync(path.join(folder, 'dumps')).filter(name => name.startsWith('ha-'))).toEqual(['ha-1.0.0-from-1.0.0.sql', 'ha-1.1.0-from-1.0.0.sql']);
    });
});

const VIEW = 'schema/20-views.sql';
const TOTALS = 'create view v_totals as select count(*) as orders, sum(total) as total from orders;\n';
const BY_NOTE = 'create function f_with_note() returns bigint language sql as $$ select count(*) from orders where note is not null $$;\n';

// M7.9-AC-13
describe('The views and functions of a release', () => {
    test('are checked in the walk of the release: each is still as the release file records it', async () => {
        const folder = await atSecondRelease({ [VIEW]: TOTALS + BY_NOTE });
        await withSnippet(GIFT, part('add-gift', 'alter table orders add column gift boolean'), orders('ship_by date', 'gift boolean'), folder);
        // White space and a comment are no change.
        write(folder, VIEW, `-- The totals of the shop\n${TOTALS.replace('select count(*)', 'select   count(*)')}${BY_NOTE}`);

        const { code, stdout } = await run(['test'], folder);

        expect(walks(stdout).filter(line => line.includes('views and functions'))).toEqual([
            ok('ha 1.0.0', 'views and functions of 1.0.0: as they were'), ok('ha 1.1.0', 'views and functions of 1.1.0: as they were'),
        ]);
        expect(code).toBe(0);
    });

    test('fail the proof when one has another definition: the message says that it is not changed in a project with rolling upgrades, and that the change needs a new name', async () => {
        const folder = await atSecondRelease({ [VIEW]: TOTALS + BY_NOTE });
        write(folder, VIEW, TOTALS.replace('sum(total)', 'sum(total) * 100') + BY_NOTE.replace('is not null', "<> ''"));

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(stdout).toContain([
            failed('ha 1.1.0', 'views and functions of 1.1.0: 2 changed'),
            '  ✗ view v_totals has another definition than in the release 1.1.0',
            '  ✗ function f_with_note() has another definition than in the release 1.1.0',
            '    In a project with rolling upgrades an existing view or function is not changed: instances of the release 1.1.0 use it while the upgrade runs.',
            '    The change needs a new name: a new view or function next to the old one, which goes when no release uses it any more.',
            '',
        ].join('\n'));
        expect(steps(stdout).at(-1)).toBe('Not proven: 2 of 2 walks of rolling upgrades failed.');
    });

    test('may be gone from schema/, and there may be new ones: the old one stays until the phase finish, the new one comes in the phase start', async () => {
        const folder = await atSecondRelease({ [VIEW]: TOTALS + BY_NOTE });
        write(folder, VIEW, TOTALS + TOTALS.replace('v_totals', 'v_totals_2').replace('sum(total)', 'sum(total) * 100'));

        const { code, stdout } = await run(['test'], folder);

        expect(walks(stdout).filter(line => line.includes('views and functions'))).toEqual([
            ok('ha 1.0.0', 'views and functions of 1.0.0: as they were'), ok('ha 1.1.0', 'views and functions of 1.1.0: as they were'),
        ]);
        expect(code).toBe(0);
    });

    // M7.9 choice 2: the state of a release has the views that the release has, and no others.
    test('are in the state of a release that has them: a part that needs a view fails from the release without it and passes from the release with it', async () => {
        const folder = await atSecondRelease();
        // The view comes with a third release. The first two do not have it, and the baseline of the dumps does not.
        write(folder, VIEW, TOTALS);
        expect((await run(['release', '1.2.0', '--ha-relevant'], folder)).code).toBe(0);
        const there = "do $$ begin if not exists (select 1 from pg_views where viewname = 'v_totals') then raise exception 'the view is not there'; end if; end $$";
        await withSnippet(GIFT, native('needs-the-view', there), orders('ship_by date'), folder);

        const { stdout } = await run(['test'], folder);

        expect(walks(stdout).filter(line => !line.includes(' at 1.') && !line.includes('test data up to') && !line.includes('views and functions'))).toEqual([
            failed('ha 1.0.0', 'start: stopped'),
            failed('ha 1.1.0', 'start: stopped'),
            ok('ha 1.2.0', 'start: 1 snippet, 1 part; 1.2.0 still works'),
            ok('ha 1.2.0', 'start: the new version works; test data: orders'),
            ok('ha 1.2.0', 'finish: 0 snippets, 0 parts; A = finished'),
            ok('ha 1.2.0', 'proven from 1.2.0 in 0.0 s'),
        ]);
        expect(stdout).toContain('  ✗ 20260601-0900-order-gift, part needs-the-view failed in the walk from the release 1.1.0\n');
    });

    // M7.9 choice 5, M7.15-AC-05: only a file of the form before has neither digests nor the objects that they follow from
    test('are not checked for a release file of the form before that records none, and mig test says so once', async () => {
        const folder = await atSecondRelease({ [VIEW]: TOTALS });
        for (const release of ['1.0.0', '1.1.0']) {
            write(folder, `releases/${release}.yaml`, inTheFormBefore(fs.readFileSync(path.join(folder, `releases/${release}.yaml`), 'utf8').replace(/definitions:[^]*?\n(?=digests:)/, '')));
        }
        write(folder, VIEW, TOTALS.replace('sum(total)', 'sum(total) * 100'));

        const { stdout } = await run(['test'], folder);

        expect(stdout).not.toContain('views and functions of');
        expect(stdout.split('\n').filter(line => line.startsWith('note: the release file'))).toEqual([
            'note: the release files of 1.0.0, 1.1.0 record no views and functions. Whether those of these releases are still as they were is not checked.',
        ]);
    });

    // M7.15-AC-05
    test('are checked for a release that was made without rolling upgrades too: the digests follow from the objects that its file keeps', async () => {
        const folder = await atSecondRelease({ [VIEW]: TOTALS });
        for (const release of ['1.0.0', '1.1.0']) {
            write(folder, `releases/${release}.yaml`, fs.readFileSync(path.join(folder, `releases/${release}.yaml`), 'utf8').replace(/definitions:[^]*?\n(?=digests:)/, ''));
        }
        write(folder, VIEW, TOTALS.replace('sum(total)', 'sum(total) * 100'));

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(walks(stdout).filter(line => line.includes('views and functions of'))).toEqual([
            failed('ha 1.0.0', 'views and functions of 1.0.0: 1 changed'), failed('ha 1.1.0', 'views and functions of 1.1.0: 1 changed'),
        ]);
        expect(stdout).not.toContain('note: the release file');
    });
});

// M7.11-AC-06: the way to the release runs the snippets as the release shipped them. M7.18-AC-10: what the report says then.
describe('A release that shipped a part which fails on the rows of the baseline', () => {
    const BAD = '20260518-1000-order-total';
    const bad = (divisor: number, ...more: string[]) => snippet(BAD, ['01JG0000000000000000000018', ...more].join('\n'), ...part('halve', `update orders set total = total / ${divisor}`));

    test('gets no walk when the working tree changed that part: no database is at the release with such rows, the report says so, and the upgrade of a broken database stands in', async () => {
        const folder = await atFirstRelease();
        write(folder, file(BAD), bad(0));
        expect((await run(['release', '1.1.0', '--ha-relevant'], folder)).code).toBe(0);
        write(folder, file(BAD), bad(1, 'changed: A division by zero'));

        const { code, stdout } = await run(['test'], folder);

        expect(walks(stdout).filter(line => line.startsWith('ha 1.1.0'))).toEqual([]);
        expect(stdout).toContain(`note: the walk from the release 1.1.0 is not made: the state of the release cannot be built on the baseline 1.0.0, as the release files have it. ${BAD}, part halve failed: division by zero. `
            + 'The working tree changed or retired this part, so its upgrade failed wherever the rows are like these, and no such database is at the release. '
            + `The upgrade of a database that is broken at this part stands in for the walk: the steps "broken at ${BAD}, part halve" of this report.\n`);
        expect(steps(stdout).filter(line => line.startsWith('broken ')).at(-1)).toBe(ok('broken', 'run again: nothing left to do'));
        expect(walks(stdout).filter(line => line.startsWith('ha 1.0.0')).at(-1)).toBe(ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'));
        expect(steps(stdout).at(-1)).toBe('Proven with 1 baseline and 1 walk of a rolling upgrade.');
        expect(code).toBe(0);
    });

    test('fails its walk when the working tree has that part as it was shipped: the message says that the state cannot be built, where rows that show a mistake belong, and the way out', async () => {
        const ZERO = '20260517-1000-order-total-zero';
        const zero = (total: number, ...more: string[]) => snippet(ZERO, ['01JG0000000000000000000017', ...more].join('\n'), ...part('reset', `update orders set total = ${total}`));
        const folder = await atFirstRelease();
        write(folder, file(ZERO), zero(0));
        write(folder, file(BAD), snippet(BAD, '01JG0000000000000000000018', ...part('share', 'update orders set total = 100 / total')));
        expect((await run(['release', '1.1.0', '--ha-relevant'], folder)).code).toBe(0);
        // The part that divides is as it was; another part gives it other rows now.
        write(folder, file(ZERO), zero(1, 'changed: The total of an order is never 0'));

        const { code, stdout } = await run(['test'], folder);

        expect(walks(stdout).filter(line => line.startsWith('ha 1.1.0'))).toEqual([failed('ha 1.1.0', 'at 1.1.0: stopped')]);
        expect(stdout).toContain(`  ✗ ${BAD}, part share failed on the way from the baseline 1.0.0 to the release 1.1.0\n`);
        expect(stdout).toContain('  The state of the release 1.1.0 cannot be built on the baseline 1.0.0: a part that the release shipped fails there, and the working tree has that part as it was shipped. '
            + 'Rows that show a mistake of a release belong to its repair: to the test data of the part that is changed for it, or of a new snippet that repairs the rows. '
            + 'They do not belong to the baseline or to an older snippet. If no instance of 1.1.0 runs any more: mig release 1.1.0 --not-ha-relevant\n');
        expect(walks(stdout).filter(line => line.startsWith('ha 1.0.0')).at(-1)).toBe(ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'));
        expect(steps(stdout).at(-1)).toBe('Not proven: 1 of 2 walks of rolling upgrades failed.');
        expect(code).toBe(1);
    });
});

// M7.15-AC-03
describe('A part that takes a view or a function of the release away', () => {
    const ZERO = 'create procedure zero_totals() begin atomic update orders set total = 0; end;\n';

    test('fails the walk: instances of the release run during the phase and would miss them; the report names the part and the objects', async () => {
        // The release has a view and a procedure on the total. schema/ has them no longer, so the build of the script sees nothing: only the run does.
        const folder = await atFirstRelease({ [VIEW]: TOTALS + ZERO });
        write(folder, VIEW, '');
        await withSnippet(GIFT, part('widen-total', 'alter table orders alter column total type bigint'), orders().replace('total integer', 'total bigint'), folder);

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(walks(stdout).filter(line => line.includes('start: '))).toEqual([
            failed('ha 1.0.0', 'start: views or functions go for a time'),
            failed('ha 1.0.0', 'start: 1.0.0 no longer works'),
        ]);
        expect(stdout).toContain([
            failed('ha 1.0.0', 'start: views or functions go for a time'),
            `  ✗ ${GIFT}, part widen-total: the views v_totals go before this part, in the walk from the release 1.0.0`,
            `  ✗ ${GIFT}, part widen-total: the functions and procedures zero_totals() go before this part, in the walk from the release 1.0.0`,
            '    The application runs during the phase start and would miss them: a run brings back what schema/ has only at its end.',
            '    Change the column in a way that leaves them, such as a new column next to the old one, or take them out of schema/ a release earlier.',
            '',
        ].join('\n'));
    });

    test('is an error of mig compile for a snippet that a rolling upgrade can run, and a warning for a snippet that the HA baseline has', async () => {
        // A project that released the widening of the total, with a view on it, before it switched rolling upgrades on.
        const folder = folderWith({ 'migace.yaml': '', [TABLES]: orders().replace('total integer', 'total bigint'), [VIEW]: TOTALS, [file('20260302-0900-order-note')]: NOTE,
            [file(SHIP_BY)]: snippet(SHIP_BY, '01JG0000000000000000000018', ...part('widen-total', 'alter table orders alter column total type bigint')) });
        for (const command of [['baseline', '1.0.0', '--no-llm'], ['release', '1.0.0']]) {
            expect(await run(command, folder)).toMatchObject({ code: 0 });
        }
        write(folder, 'migace.yaml', 'ha:\n  enabled: true\n');
        // While no release is relevant there is no HA baseline: a rolling upgrade can only start at a release that is still to come, which has the snippet.
        expect(await run(['release', '1.0.0', '--not-ha-relevant'], folder)).toMatchObject({ code: 0 });
        const before = await run(['compile'], folder);
        expect(before.code).toBe(0);
        expect(before.stderr).toMatch(/order-ship-by\.migql\.yaml:\d+:\d+: warning: the views v_totals go for a time/);
        for (const command of [['release', '1.0.0', '--ha-relevant'], ['ha-baseline', '1.0.0']]) {
            expect(await run(command, folder)).toMatchObject({ code: 0 });
        }

        const released = await run(['compile'], folder);

        // No rolling upgrade runs the snippet: every database of one is at 1.0.0 or later, and has it.
        expect(released.code).toBe(0);
        expect(released.stderr).toMatch(/order-ship-by\.migql\.yaml:\d+:\d+: warning: the views v_totals go for a time: .* An application that reads them meanwhile gets an error\.\n/);

        await withSnippet(GIFT, part('widen-more', 'alter table orders alter column total type numeric(20)'), orders().replace('total integer', 'total numeric(20)'), folder);
        const later = await run(['compile'], folder);

        expect(later.code).toBe(1);
        expect(later.stderr).toMatch(/order-gift\.migql\.yaml:\d+:\d+: error: the views v_totals go for a time: .* In a rolling upgrade the application runs during the run and would miss them\./);
        expect(later.stderr).not.toContain('order-ship-by');
    });

    test('is no finding where nothing goes: the walk of a part that changes a column that nothing uses reports no such step', async () => {
        const folder = await atFirstRelease({ [VIEW]: TOTALS + ZERO });
        await withSnippet(GIFT, part('add-gift', 'alter table orders add column gift boolean'), orders('gift boolean'), folder);

        const { code, stdout } = await run(['test'], folder);

        expect(stdout).not.toContain('go for a time');
        expect(code).toBe(0);
    });
});

/** A release file in the form before the releases kept what they shipped: with the checksums only. */
const inTheFormBefore = (text: string) => text.replace('format: 2\n', '').replace('\nchecksums:', '\nsnippets:').replace(/\n(?:digests|objects):[^]*$/, '\n');
const dumped = (folder: string, name: string) => fs.readFileSync(path.join(folder, 'dumps', `${name}.sql`), 'utf8');

// M7.11-AC-06
describe('The state of a release in a walk', () => {
    const MARK = (text: string) => [...part('add-ship-by', 'alter table orders add column ship_by date'), ...part('mark', `update orders set note = '${text}'`)];

    test('is built from the snippets as the release file has them, not from the files of today', async () => {
        const folder = await withSnippet(SHIP_BY, MARK('as 1.1.0 shipped it'), orders('ship_by date'));
        expect(await run(['release', '1.1.0', '--ha-relevant'], folder)).toMatchObject({ code: 0, stderr: '' });
        write(folder, file(SHIP_BY), snippet(SHIP_BY, '01JG000000000000000000000518\nchanged: Another text'.replace('0518', '05'), ...MARK('as the file is now')));
        await withSnippet(GIFT, part('add-gift', 'alter table orders add column gift boolean'), orders('ship_by date', 'gift boolean'), folder);

        const { code, stdout, stderr } = await run(['test', '--dump', 'dumps'], folder);

        expect(stderr).toBe('');
        expect(walks(stdout).filter(line => line.includes(' at 1.1.0'))).toEqual([ok('ha 1.1.0', 'at 1.1.0: baseline 1.0.0, 1 snippet, 2 parts')]);
        expect(code).toBe(0);
        expect(dumped(folder, 'ha-1.1.0-from-1.0.0')).toContain("'as 1.1.0 shipped it'");
        expect(dumped(folder, 'ha-1.1.0-from-1.0.0')).not.toContain("'as the file is now'");
        // The proof without phases runs the files of today.
        expect(dumped(folder, '1.0.0')).toContain("'as the file is now'");
    });

    test('has the views, functions, procedures and triggers that the release file keeps, also one that schema/ no longer has: it is there while the phase start runs', async () => {
        const folder = await atFirstRelease({ [VIEW]: TOTALS + BY_NOTE });
        // The function stays: a script without any object leaves the objects of a database alone.
        write(folder, VIEW, BY_NOTE);
        const there = "do $$ begin if not exists (select 1 from pg_views where viewname = 'v_totals') then raise exception 'the view is not there'; end if; end $$";
        await withSnippet(GIFT, native('needs-the-view', there), orders(), folder);

        const { code, stdout, stderr } = await run(['test'], folder);

        expect(stderr).toBe('');
        expect(walks(stdout)).toEqual([
            ok('ha 1.0.0', 'at 1.0.0: baseline 1.0.0, 0 snippets, 0 parts'),
            ok('ha 1.0.0', 'test data up to 1.0.0: orders'),
            ok('ha 1.0.0', 'start: 1 snippet, 1 part; 1.0.0 still works'),
            ok('ha 1.0.0', 'start: the new version works; test data: orders'),
            ok('ha 1.0.0', 'views and functions of 1.0.0: as they were'),
            ok('ha 1.0.0', 'finish: 0 snippets, 0 parts; A = finished'),
            ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'),
        ]);
        expect(code).toBe(0);
    });

    test('is reached with every part of a released snippet, also one of the phase finish: the way to the release is an upgrade that ended', async () => {
        const parts = [...part('add-ship-by', 'alter table orders add column ship_by date'), ...part('drop-note', 'alter table orders drop column note', 'finish')];
        const folder = await withSnippet(SHIP_BY, parts, orders('ship_by date').replace(',\n  note varchar(200)', ''));
        expect(await run(['release', '1.1.0', '--ha-relevant'], folder)).toMatchObject({ code: 0, stderr: '' });

        const { code, stdout, stderr } = await run(['test'], folder);

        expect(stderr).toBe('');
        expect(walks(stdout).filter(line => line.startsWith('ha 1.1.0'))).toEqual([
            ok('ha 1.1.0', 'at 1.1.0: baseline 1.0.0, 1 snippet, 2 parts'),
            ok('ha 1.1.0', 'test data up to 1.1.0: orders'),
            ok('ha 1.1.0', 'start: 0 snippets, 0 parts; 1.1.0 still works'),
            ok('ha 1.1.0', 'start: the new version works; test data: no rows'),
            ok('ha 1.1.0', 'finish: 0 snippets, 0 parts; A = finished'),
            ok('ha 1.1.0', 'proven from 1.1.0 in 0.0 s'),
        ]);
        expect(code).toBe(0);
    });

    // M7.11-AC-09
    test('is not known where a release file of the form before lacks a snippet that the baseline has not run: the walk fails and names the way to add it', async () => {
        const folder = await atSecondRelease();
        write(folder, 'releases/1.1.0.yaml', inTheFormBefore(fs.readFileSync(path.join(folder, 'releases/1.1.0.yaml'), 'utf8')));

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(stdout).toContain([
            failed('ha 1.1.0', 'at 1.1.0: the release files lack what it shipped'),
            '  ✗ releases/1.1.0.yaml is of the form before, which does not keep the snippets of the release. Add them from the revision of the release: mig release 1.1.0 --at <revision>',
            '  ✗ releases/1.1.0.yaml is of the form before, which does not keep the views, functions, procedures and triggers of the release. Add them from the revision of the release: mig release 1.1.0 --at <revision>',
            '',
        ].join('\n'));
        expect(walks(stdout).filter(line => line.startsWith('ha 1.0.0')).at(-1)).toBe(ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'));
        expect(steps(stdout).at(-1)).toBe('Not proven: 1 of 2 walks of rolling upgrades failed.');
    });

    // M7.11-AC-09
    test('needs no text of a snippet that the baseline has run, but the objects of its release', async () => {
        const folder = await atFirstRelease();
        write(folder, 'releases/1.0.0.yaml', inTheFormBefore(fs.readFileSync(path.join(folder, 'releases/1.0.0.yaml'), 'utf8')));

        const { stdout } = await run(['test'], folder);

        expect(stdout).toContain([
            failed('ha 1.0.0', 'at 1.0.0: the release files lack what it shipped'),
            '  ✗ releases/1.0.0.yaml is of the form before, which does not keep the views, functions, procedures and triggers of the release. Add them from the revision of the release: mig release 1.0.0 --at <revision>',
            '',
        ].join('\n'));
    });
});

const ADVICE = [
    '    Instances of the new version run from the phase start on, before the phase finish. What schema/ has must be there after start: a part that brings it is of the phase start.',
    '    What only the older version has must not stop a write of the new one: a mandatory column that schema/ no longer has loses that rule in the phase start.',
];

// M7.12-AC-01
describe('The new version of the application, between the two phases', () => {
    test('must find what schema/ has after the phase start: a part that brings a column of schema/ only in the phase finish fails the walk, with the release, the rule and the object', async () => {
        const folder = await withSnippet(GIFT, part('add-gift', 'alter table orders add column gift boolean', 'finish'), orders('gift boolean'));

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(stdout).toContain([
            ok('ha 1.0.0', 'start: 0 snippets, 0 parts; 1.0.0 still works'),
            failed('ha 1.0.0', 'start: the new version does not work yet'),
            '  ✗ schema/ does not fit the database after the phase start, in the walk from the release 1.0.0',
            '      column-gone, column orders.gift: The column orders.gift is not there yet.',
            ...ADVICE,
            '',
        ].join('\n'));
        expect(walks(stdout).at(-1)).toBe(failed('ha 1.0.0', 'start: the new version does not work yet'));
        expect(steps(stdout).at(-1)).toBe('Not proven: 1 of 1 walk of a rolling upgrade failed.');
    });

    test('is compared in every walk, each with its own release', async () => {
        const folder = await atSecondRelease();
        await withSnippet(GIFT, part('add-gift', 'alter table orders add column gift boolean', 'finish'), orders('ship_by date', 'gift boolean'), folder);

        const { stdout } = await run(['test'], folder);

        expect(stdout).toContain('  ✗ schema/ does not fit the database after the phase start, in the walk from the release 1.0.0\n');
        expect(stdout).toContain('  ✗ schema/ does not fit the database after the phase start, in the walk from the release 1.1.0\n');
        expect(steps(stdout).at(-1)).toBe('Not proven: 2 of 2 walks of rolling upgrades failed.');
    });
});

// M7.12-AC-02
describe('The test data on the way to the release of a walk', () => {
    test('is that of the snippets up to the release, as the release files have it: the rows are there while the phases run', async () => {
        const rows = ['testdata:', '  - table: orders', '    fill: all', "    row: { note: 'written by 1.1.0' }", '  - table: orders', '    fill: required'];
        const folder = await atFirstRelease();
        write(folder, file(SHIP_BY), [`migration: ${SHIP_BY}`, 'uid: 01JG0000000000000000000005', 'parts:', ...part('add-ship-by', 'alter table orders add column ship_by date'), ...rows, ''].join('\n'));
        write(folder, TABLES, orders('ship_by date'));
        expect(await run(['release', '1.1.0', '--ha-relevant'], folder)).toMatchObject({ code: 0, stderr: '' });
        await withSnippet(GIFT, part('add-gift', 'alter table orders add column gift boolean'), orders('ship_by date', 'gift boolean'), folder);

        const { code, stdout } = await run(['test', '--dump', 'dumps'], folder);

        expect(walks(stdout).filter(line => line.includes('test data up to'))).toEqual([ok('ha 1.0.0', 'test data up to 1.0.0: orders'), ok('ha 1.1.0', 'test data up to 1.1.0: orders')]);
        expect(code).toBe(0);
        expect(dumped(folder, 'ha-1.1.0-from-1.0.0')).toContain("'written by 1.1.0'");
    });

    test('must cover what the snippets change, as in the proof without phases: a walk whose release has a snippet without its rows fails, and its other steps are still reported', async () => {
        const folder = await atSecondRelease();
        const release = path.join(folder, 'releases/1.1.0.yaml');
        const uncovered = fs.readFileSync(release, 'utf8').replace(/\n {4}testdata:\n {6}- table: orders\n {8}fill: all\n {6}- table: orders\n {8}fill: required\n/, '\n');
        expect(uncovered).not.toContain('testdata');
        // Written again by the tool, as a release of the snippet without its rows: an edit by hand would be found.
        fs.writeFileSync(release, writeReleaseFile(readReleaseFile(uncovered).file!));
        await withSnippet(GIFT, part('add-gift', 'alter table orders add column gift boolean'), orders('ship_by date', 'gift boolean'), folder);

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(walks(stdout).filter(line => line.startsWith('ha 1.1.0'))).toEqual([
            ok('ha 1.1.0', 'at 1.1.0: baseline 1.0.0, 1 snippet, 1 part'),
            failed('ha 1.1.0', 'test data up to 1.1.0: orders'),
            ok('ha 1.1.0', 'start: 1 snippet, 1 part; 1.1.0 still works'),
            ok('ha 1.1.0', 'start: the new version works; test data: orders'),
            ok('ha 1.1.0', 'finish: 0 snippets, 0 parts; A = finished'),
        ]);
        expect(stdout).toContain('  ✗ orders has no row with a value in every column\n');
        expect(steps(stdout).at(-1)).toBe('Not proven: 1 of 2 walks of rolling upgrades failed.');
    });
});

// M7.12-AC-03, M7.12-AC-04
describe('The test rows of the snippets after the release of a walk', () => {
    test('are inserted at the end of the phase start, as the new version writes them, and are there when the phase finish runs', async () => {
        const rows = ['testdata:', '  - table: orders', '    fill: all', "    row: { note: 'written before finish' }", '  - table: orders', '    fill: required'];
        const folder = await atFirstRelease();
        write(folder, file(GIFT), [`migration: ${GIFT}`, 'uid: 01JG0000000000000000000006', 'parts:', ...part('add-gift', 'alter table orders add column gift boolean'),
            ...part('fill-gift', 'update orders set gift = false where gift is null', 'finish'), ...rows, ''].join('\n'));
        write(folder, TABLES, orders('gift boolean'));

        const { code, stdout } = await run(['test', '--dump', 'dumps'], folder);

        expect(walks(stdout)).toEqual([
            ok('ha 1.0.0', 'at 1.0.0: baseline 1.0.0, 0 snippets, 0 parts'),
            ok('ha 1.0.0', 'test data up to 1.0.0: orders'),
            ok('ha 1.0.0', 'start: 1 snippet, 1 part; 1.0.0 still works'),
            ok('ha 1.0.0', 'start: the new version works; test data: orders'),
            ok('ha 1.0.0', 'finish: 1 snippet, 1 part; A = finished'),
            ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'),
        ]);
        expect(code).toBe(0);
        // The row of the new version was there when the part of the phase finish ran: its gift is set.
        const written = /^INSERT INTO public\.orders VALUES \((.*'written before finish'.*)\);$/m.exec(dumped(folder, 'ha-1.0.0-from-1.0.0'))![1];
        expect(written).not.toContain('NULL');
    });

    test('fail the walk when the database refuses one although schema/ fits: the report has the row, and no word of the schema', async () => {
        const rows = ['testdata:', '  - table: orders', '    fill: all', '    row: { id: 77 }', '  - table: orders', '    fill: required', '    row: { id: 77 }'];
        const folder = await atFirstRelease();
        write(folder, file(GIFT), [`migration: ${GIFT}`, 'uid: 01JG0000000000000000000006', 'parts:', ...part('add-gift', 'alter table orders add column gift boolean'), ...rows, ''].join('\n'));
        write(folder, TABLES, orders('gift boolean'));

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        const report = stdout.slice(stdout.indexOf(failed('ha 1.0.0', 'start: the new version does not work yet'))).split('\n');
        expect(report.slice(0, 4)).toEqual([
            failed('ha 1.0.0', 'start: the new version does not work yet'),
            `  ✗ ${GIFT}, the test row at ${GIFT}.migql.yaml:10, table orders: the new version could not write this row before finish, in the walk from the release 1.0.0`,
            expect.stringMatching(/^ {6}insert into "public"\."orders" /),
            '      ERROR: duplicate key value violates unique constraint "orders_pkey"',
        ]);
        expect(report.join('\n')).not.toContain('does not fit the database after the phase start');
    });

    test('of a table that schema/ does not have are written with every column: schema/ says nothing about what the new version knows of it', async () => {
        // A table that one snippet creates and a later one drops again at finish: between the phases it is there, and schema/ never has it.
        const folder = await atFirstRelease();
        write(folder, file(GIFT), [`migration: ${GIFT}`, 'uid: 01JG0000000000000000000006', 'parts:', ...part('create-wish', 'create table wish (id bigint primary key, title varchar(50) not null)'),
            'testdata:', '  - table: wish', '    fill: all', ''].join('\n'));
        write(folder, file('20260701-0900-no-wish'), ['migration: 20260701-0900-no-wish', 'uid: 01JG0000000000000000000007', 'parts:', ...part('drop-wish', 'drop table wish', 'finish'), ''].join('\n'));

        const { code, stdout } = await run(['test'], folder);

        expect(walks(stdout).filter(line => line.includes('the new version'))).toEqual([ok('ha 1.0.0', 'start: the new version works; test data: wish')]);
        expect(code).toBe(0);
    });

    // M7.12-AC-04
    test('fail the walk when the database refuses one: a plain drop of a mandatory column in the phase finish leaves a column that the new version does not write', async () => {
        const folder = await withSnippet(GIFT, part('drop-total', 'alter table orders drop column total', 'finish'), orders().replace('\n  total integer not null,', ''));

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        const report = stdout.slice(stdout.indexOf(failed('ha 1.0.0', 'start: the new version does not work yet')));
        expect(report.split('\n').slice(0, 8)).toEqual([
            failed('ha 1.0.0', 'start: the new version does not work yet'),
            '  ✗ schema/ does not fit the database after the phase start, in the walk from the release 1.0.0',
            '      new-mandatory-column, column orders.total: The column orders.total, which schema/ does not have, takes no empty value and has no default. An insert of the new version does not know the column.',
            `  ✗ ${GIFT}, the test row at ${GIFT}.migql.yaml:8, table orders: the new version could not write this row before finish, in the walk from the release 1.0.0`,
            expect.stringMatching(/^ {6}insert into "public"\."orders" \("id", "note"\) values /),
            expect.stringMatching(/^ {6}ERROR: null value in column "total" of relation "orders" violates not-null constraint$/),
            ...ADVICE,
        ]);
        // The proof without phases passes: only a rolling upgrade has the time between the two phases.
        expect(steps(stdout)).toContain(ok('1.0.0', 'compared: A = B'));
    });
});

// M7.12-AC-07, M7.12-AC-04
describe('The drop of a mandatory column in a project with rolling upgrades', () => {
    test('passes the proof when it is written without a phase: the mandatory rule goes at start, so the new version writes rows without the column, and the column goes at finish', async () => {
        const folder = await withSnippet(GIFT, part('drop-total', 'alter table orders drop column total'), orders().replace('\n  total integer not null,', ''));

        const { code, stdout, stderr } = await run(['test', '--dump', 'dumps'], folder);

        expect(stderr).toBe('');
        expect(walks(stdout)).toEqual([
            ok('ha 1.0.0', 'at 1.0.0: baseline 1.0.0, 0 snippets, 0 parts'),
            ok('ha 1.0.0', 'test data up to 1.0.0: orders'),
            ok('ha 1.0.0', 'start: 1 snippet, 1 part; 1.0.0 still works'),
            ok('ha 1.0.0', 'start: the new version works; test data: orders'),
            ok('ha 1.0.0', 'finish: 1 snippet, 1 part; A = finished'),
            ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'),
        ]);
        expect(code).toBe(0);
        const table = /CREATE TABLE public\.orders \(([^;]*)\);/.exec(dumped(folder, 'ha-1.0.0-from-1.0.0'))![1];
        expect([table.includes('note'), table.includes('total')]).toEqual([true, false]);
    });
});

// M7.12-AC-08, M7.12-AC-05
describe('The rename of a mandatory column in a project with rolling upgrades', () => {
    const RENAME = ['  - rename-total:', '      column-rename: { table: orders, from: total, to: amount }'];
    const renamed = () => orders().replace('total integer not null', 'amount integer not null');

    test('passes the proof: the release before still works after every part, the new version works before finish with its rows, and finish leaves schema/', async () => {
        const folder = await withSnippet(GIFT, RENAME, renamed());

        const { code, stdout, stderr } = await run(['test', '--dump', 'dumps'], folder);

        expect(stderr).toBe('');
        expect(steps(stdout)).toEqual([
            ...MAIN,
            ok('1.0.0', 'migrated: 1 snippet, 1 part'),
            ok('1.0.0', 'test data: orders'),
            ok('1.0.0', 'compared: A = B'),
            ok('1.0.0', 'run again: nothing left to do'),
            ok('ha 1.0.0', 'at 1.0.0: baseline 1.0.0, 0 snippets, 0 parts'),
            ok('ha 1.0.0', 'test data up to 1.0.0: orders'),
            ok('ha 1.0.0', 'start: 1 snippet, 1 part; 1.0.0 still works'),
            ok('ha 1.0.0', 'start: the new version works; test data: orders'),
            ok('ha 1.0.0', 'finish: 1 snippet, 1 part; A = finished'),
            ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'),
            ok('install', 'installed on an empty database'),
            ok('install', 'compared: A = installed'),
            ok('install', 'run again: nothing left to do'),
            'Proven with 1 baseline and 1 walk of a rolling upgrade.',
        ]);
        expect(code).toBe(0);
        // Nothing of MIG-Ace is left behind, and every row has its amount: those of the older version and those of the new one.
        const dump = dumped(folder, 'ha-1.0.0-from-1.0.0');
        expect(dump).not.toMatch(/CREATE (TRIGGER|FUNCTION) (public\.)?mig_sync_|CONSTRAINT mig_n_|INDEX mig_n_/);
        expect(/CREATE TABLE public\.orders \(([^;]*)\);/.exec(dump)![1]).toMatch(/amount integer NOT NULL/);
    });

    // M7.21-AC-12
    describe('of a column that has an index', () => {
        const INDEX = ['  - index-total:', '      do: create index ix_orders_total on orders (total, note)'];
        const withIndex = () => `${renamed()}create index ix_orders_total on orders (amount, note);\n`;
        const NEW_COLUMN = ['      new-column:', '        - alter table orders add column amount integer not null', '        - create index ix_orders_total on orders (amount, note)'];

        test('without a description fails the walk at the rename: the message names the index that the new column would not get, and shows the list that the part lacks', async () => {
            const folder = await withSnippet(GIFT, [...INDEX, ...RENAME], withIndex());

            const { code, stdout } = await run(['test'], folder);

            expect(code).toBe(1);
            expect(steps(stdout).filter(line => /^ha /.test(line)).at(-1)).toBe(failed('ha 1.0.0', 'start: a rename does not describe its new column'));
            expect(stdout).toContain(`  ✗ ${GIFT}, part rename-total: column-rename orders.total to amount: the column has the index ix_orders_total, `
                + 'and the part does not say what the new column has. In a rolling upgrade the rename builds the column a second time, with what the part says under "new-column" and nothing else: '
                + 'these would be gone after the phase finish. Add "new-column" to the part, with a statement for the column and for each of them.');
            expect(stdout).toContain(['    What the column has before this part, as the list that the part lacks:', '        new-column:', '          - alter table orders add column amount integer not null',
                '          - create index ix_orders_total on orders (amount, note)', ''].join('\n'));
            expect(stdout.split('column-rename orders.total to amount').length - 1).toBe(1);
            // M7.21-AC-15: the proof is the judge, and names the index that the database lacks against schema/.
            expect(stdout).toContain('    missing     index orders.ix_orders_total');
        });

        test('with its description passes the proof, and finish leaves schema/ with the index on the new name', async () => {
            const folder = await withSnippet(GIFT, [...INDEX, ...RENAME, ...NEW_COLUMN], withIndex());

            const { code, stdout, stderr } = await run(['test', '--dump', 'dumps'], folder);

            expect(stderr).toBe('');
            expect(steps(stdout)).toContain(ok('ha 1.0.0', 'finish: 1 snippet, 1 part; A = finished'));
            expect(code).toBe(0);
            const dump = dumped(folder, 'ha-1.0.0-from-1.0.0');
            expect(dump).toMatch(/CREATE INDEX ix_orders_total ON public\.orders USING btree \(amount, note\)/);
            expect(dump).not.toMatch(/CREATE (TRIGGER|FUNCTION) (public\.)?mig_sync_|CONSTRAINT mig_n_|INDEX mig_n_/);
        });

        // M7.21-AC-15
        test('with a description that forgot the index passes the look at the rename and fails at the comparison with schema/, with the name of the index', async () => {
            const folder = await withSnippet(GIFT, [...INDEX, ...RENAME, ...NEW_COLUMN.slice(0, 2)], withIndex());

            const { code, stdout } = await run(['test'], folder);

            expect(code).toBe(1);
            expect(stdout).not.toContain('a rename does not describe its new column');
            expect(stdout).toContain('    missing     index orders.ix_orders_total');
        });
    });

    test('is proven from every release of the range', async () => {
        const folder = await atSecondRelease();
        await withSnippet(GIFT, RENAME, renamed().replace('\n);', ',\n  ship_by date\n);'), folder);

        const { code, stdout } = await run(['test'], folder);

        expect(walks(stdout).filter(line => line.includes('proven from'))).toEqual([ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'), ok('ha 1.1.0', 'proven from 1.1.0 in 0.0 s')]);
        expect(code).toBe(0);
    });

    test('written with "phase: finish" is an error of the build that says to leave the phase out', async () => {
        const folder = await withSnippet(GIFT, [...RENAME, '      phase: finish'], renamed());

        const { code, stderr } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(stderr).toBe(`migrations/${GIFT}.migql.yaml:4:5: error: column-rename carries both phases: at start it adds the new column and keeps the two the same, at finish it drops the old one. `
            + 'Leave "phase: finish" out. A plain rename in one phase would break the older or the new version of the application.\n');
    });
});
