import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { folderWith, mig } from './support.js';

/** A snippet with its parts, and a full and a minimal row for the table of the orders: the proof wants both after a snippet that changes the table. */
const snippet = (name: string, uid: string, ...parts: string[]) => [
    `migration: ${name}`, `uid: ${uid}`, 'parts:', ...parts, 'testdata:', '  - table: orders', '    fill: all', '  - table: orders', '    fill: required',
].join('\n') + '\n';
const part = (name: string, sql: string, phase?: 'finish') => [`  - ${name}:`, `      do: ${sql}`, ...(phase ? [`      phase: ${phase}`] : [])];
/** A part in the SQL of PostgreSQL, for what MigQL has no statement. */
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
            const kept = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-ha-'));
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
            ok('ha 1.0.0', 'start: 1 snippet, 1 part; 1.0.0 still works'),
            ok('ha 1.0.0', 'finish: 0 snippets, 0 parts; A = finished'),
            ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'),
            ok('install', 'installed on an empty database'),
            ok('install', 'compared: A = installed'),
            ok('install', 'run again: nothing left to do'),
            'Proven with 1 baseline and 1 walk of a rolling upgrade.',
        ]);
        expect(code).toBe(0);
    });

    // M7.9-AC-07
    test('fails when a part of the phase start takes away what the release uses: it names the release, the snippet and its part, the rule and the object, and the phase finish', async () => {
        const folder = await withSnippet(SHIP_BY, part('drop-note', 'alter table orders drop column note'), orders().replace(',\n  note varchar(200)', ''));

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
        expect(steps(stdout).filter(line => line.startsWith('ha '))).toEqual([ok('ha 1.0.0', 'at 1.0.0: baseline 1.0.0, 0 snippets, 0 parts'), failed('ha 1.0.0', 'start: 1.0.0 no longer works')]);
        expect(steps(stdout).at(-1)).toBe('Not proven: 1 of 1 walk of a rolling upgrade failed.');
    });

    // M7.9-AC-07, M7.9-AC-10
    test('passes when that part is of the phase finish: after the second pass the schema is the one of schema/', async () => {
        const folder = await withSnippet(SHIP_BY, [...part('add-ship-by', 'alter table orders add column ship_by date'), ...part('drop-note', 'alter table orders drop column note', 'finish')],
            orders('ship_by date').replace(',\n  note varchar(200)', ''));

        const { code, stdout } = await run(['test'], folder);

        expect(steps(stdout).filter(line => line.startsWith('ha '))).toEqual([
            ok('ha 1.0.0', 'at 1.0.0: baseline 1.0.0, 0 snippets, 0 parts'),
            ok('ha 1.0.0', 'start: 1 snippet, 1 part; 1.0.0 still works'),
            ok('ha 1.0.0', 'finish: 1 snippet, 1 part; A = finished'),
            ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'),
        ]);
        expect(code).toBe(0);
    });

    // M7.9-AC-09
    test('fails when a part of the phase start drops a column and a later one adds it again, although the schema at the end of the pass would pass', async () => {
        const folder = await withSnippet(SHIP_BY, part('drop-note', 'alter table orders drop column note'), orders());
        await withSnippet(GIFT, part('add-note-again', 'alter table orders add column note varchar(200)'), orders(), folder);

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(stdout).toContain('  ✗ 20260518-1000-order-ship-by, part drop-note: an application of the release 1.0.0 no longer works after this part\n      column-gone: The column orders.note is gone.\n');
        // Each part is named with what it broke, and nothing twice: the part that brings the column back breaks nothing.
        expect(stdout).not.toContain('part add-note-again');
        expect(steps(stdout)).toContain(ok('1.0.0', 'compared: A = B'));
    });

    test('names every part that breaks something with what it broke, once', async () => {
        const folder = await withSnippet(SHIP_BY, [...part('drop-note', 'alter table orders drop column note'), ...part('drop-total', 'alter table orders drop column total')],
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
            ok('ha 1.0.0', 'start: 1 snippet, 1 part; 1.0.0 still works'),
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
            ok('ha 1.0.0', 'start: 2 snippets, 2 parts; 1.0.0 still works'),
            ok('ha 1.0.0', 'finish: 0 snippets, 0 parts; A = finished'),
            ok('ha 1.0.0', 'proven from 1.0.0 in 0.0 s'),
            ok('ha 1.1.0', 'at 1.1.0: baseline 1.0.0, 1 snippet, 1 part'),
            ok('ha 1.1.0', 'start: 1 snippet, 1 part; 1.1.0 still works'),
            ok('ha 1.1.0', 'finish: 0 snippets, 0 parts; A = finished'),
            ok('ha 1.1.0', 'proven from 1.1.0 in 0.0 s'),
        ]);
        expect(steps(stdout).at(-1)).toBe('Proven with 1 baseline and 2 walks of rolling upgrades.');
        expect(code).toBe(0);
    });

    test('name the release that a part breaks: a column of the second release is nothing that the first one uses', async () => {
        const folder = await atSecondRelease();
        await withSnippet(GIFT, part('drop-ship-by', 'alter table orders drop column ship_by'), orders(), folder);

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(1);
        expect(walks(stdout).filter(line => !line.includes(' at 1.'))).toEqual([
            ok('ha 1.0.0', 'start: 2 snippets, 2 parts; 1.0.0 still works'),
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
        await withSnippet(GIFT, part('drop-ship-by', 'alter table orders drop column ship_by'), orders(), folder);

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

        expect(walks(stdout).filter(line => !line.includes(' at 1.') && !line.includes('views and functions'))).toEqual([
            failed('ha 1.0.0', 'start: stopped'),
            failed('ha 1.1.0', 'start: stopped'),
            ok('ha 1.2.0', 'start: 1 snippet, 1 part; 1.2.0 still works'),
            ok('ha 1.2.0', 'finish: 0 snippets, 0 parts; A = finished'),
            ok('ha 1.2.0', 'proven from 1.2.0 in 0.0 s'),
        ]);
        expect(stdout).toContain('  ✗ 20260601-0900-order-gift, part needs-the-view failed in the walk from the release 1.1.0\n');
    });

    // M7.9 choice 5
    test('are not checked for a release file that records none, and mig test says so once', async () => {
        const folder = await atSecondRelease({ [VIEW]: TOTALS });
        for (const release of ['1.0.0', '1.1.0']) {
            write(folder, `releases/${release}.yaml`, fs.readFileSync(path.join(folder, `releases/${release}.yaml`), 'utf8').replace(/definitions:[^]*?\n(?=objects:)/, ''));
        }
        write(folder, VIEW, TOTALS.replace('sum(total)', 'sum(total) * 100'));

        const { code, stdout } = await run(['test'], folder);

        expect(code).toBe(0);
        expect(stdout).not.toContain('views and functions of');
        expect(stdout.split('\n').filter(line => line.startsWith('note: the release file'))).toEqual([
            'note: the release files of 1.0.0, 1.1.0 record no views and functions. Whether those of these releases are still as they were is not checked.',
        ]);
    });
});

/** A release file in the form before the releases kept what they shipped: with the checksums only. */
const inTheFormBefore = (text: string) => text.replace('format: 2\n', '').replace('\nchecksums:', '\nsnippets:').replace(/\nobjects:[^]*$/, '\n');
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
            ok('ha 1.0.0', 'start: 1 snippet, 1 part; 1.0.0 still works'),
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
            ok('ha 1.1.0', 'start: 0 snippets, 0 parts; 1.1.0 still works'),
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
