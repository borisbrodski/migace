import * as fs from 'node:fs';
import * as path from 'node:path';
import { PGLITE } from '@openbrod/migace-postgresql';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { ProjectsOfAnEditor } from '../src/ls-findings.js';
import { NamesOfAnEditor } from '../src/ls-names.js';
import { folderWith, mig, temporaryFolder } from './support.js';
import { temporaryFolder as newTemporaryFolder } from '../../tools/testing/temporary-folder.js';

const snippet = (name: string, uid: string, ...parts: string[][]) => [`migration: ${name}`, `uid: ${uid}`, 'parts:', ...parts.flat(), ''].join('\n');
const part = (name: string, sql: string, phase?: 'finish') => [`  - ${name}:`, `      do: ${sql}`, ...(phase ? [`      phase: ${phase}`] : [])];
/** MigQL's own drop of a column carries both phases. A drop that is all of the phase finish is written in the SQL of PostgreSQL. */
const native = (name: string, sql: string, phase?: 'finish') => [`  - ${name}:`, '      native:', `        postgresql: ${sql}`, ...(phase ? [`      phase: ${phase}`] : [])];
const file = (name: string) => `migrations/${name}.migql.yaml`;

const NOTE = '20260302-0900-order-note';
const CLEANUP = '20260518-1000-cleanup';
const EDITED = '20260601-0900-edited';
const LATER = '20260701-0900-later';

let template: string;

/** A project with rolling upgrades at its release 1.0.0, which is the HA baseline and the baseline of the dumps. */
beforeAll(async () => {
    template = newTemporaryFolder('migace-names-ha-');
    const built = folderWith({
        'migace.yaml': 'ha:\n  enabled: true\n',
        'schema/10-tables.sql': 'create table orders (\n  id bigint primary key,\n  total integer not null,\n  note varchar(200)\n);\n',
        [file(NOTE)]: snippet(NOTE, '01JG0000000000000000000001', part('add-note', 'alter table orders add column note varchar(200)')),
    });
    for (const command of [['baseline', '1.0.0', '--no-llm'], ['release', '1.0.0', '--ha-relevant'], ['ha-baseline', '1.0.0']]) {
        const done = await mig(command, { cwd: built });
        expect(done.stderr).toBe('');
    }
    fs.cpSync(built, template, { recursive: true });
}, 120_000);
afterAll(() => fs.rmSync(template, { recursive: true, force: true }));

const opened: NamesOfAnEditor[] = [];
afterEach(async () => {
    await Promise.all(opened.splice(0).map(each => each.close()));
});

/** The project with the snippets of the next release: one that cleans up before the edited one, and one behind it. */
function project(edited: string[][], more: Record<string, string> = {}): string {
    const folder = folderWith({});
    fs.cpSync(template, folder, { recursive: true });
    const files: Record<string, string> = {
        [file(CLEANUP)]: snippet(CLEANUP, '01JG0000000000000000000002',
            part('add-gift', 'alter table orders add column gift boolean'), native('drop-total', 'alter table orders drop column total', 'finish')),
        [file(EDITED)]: snippet(EDITED, '01JG0000000000000000000003', ...edited),
        ...more,
    };
    for (const [name, text] of Object.entries(files)) {
        fs.writeFileSync(path.join(folder, name), text);
    }
    return folder;
}

async function namesOf(folder: string, name: string) {
    const names = new NamesOfAnEditor(PGLITE, new ProjectsOfAnEditor(PGLITE, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() }), { memory: () => 0 });
    opened.push(names);
    const found = await names.of(folder, path.join(folder, file(name)), () => undefined);
    return {
        ...found,
        columns: found.before.map(each => [...(each?.get('orders')?.keys() ?? [])]),
        shown: found.findings.map(each => `${each.range.start.line + 1}:${each.range.start.character + 1} ${['', 'error', 'warning', 'note'][each.severity]}: ${each.message}`),
    };
}

// M8.2-AC-07
describe('With rolling upgrades, the names that a part meets', () => {
    test('a part of the phase start sees what the finish parts of the snippets before it have not removed yet, and a part of the phase finish does not', async () => {
        const folder = project([part('at-start', 'update orders set total = 0 where gift'), part('at-finish', 'update orders set total = 1 where gift', 'finish')]);

        const found = await namesOf(folder, EDITED);

        expect(found.unchecked).toBeUndefined();
        expect(found.columns).toEqual([['id', 'total', 'note', 'gift'], ['id', 'note', 'gift']]);
        expect(found.shown).toEqual(['7:29 error: The table orders has no column total when this part runs.']);
    });

    test('a part of the phase finish meets what the phase start of the snippets behind it has done, and a part of the phase start does not', async () => {
        const folder = project(
            [part('at-start', 'delete from orders where gift'), part('at-finish', 'delete from orders where packed', 'finish')],
            { [file(LATER)]: snippet(LATER, '01JG0000000000000000000004', part('add-packed', 'alter table orders add column packed boolean')) });

        const found = await namesOf(folder, EDITED);

        expect(found.shown).toEqual([]);
        expect(found.columns).toEqual([['id', 'total', 'note', 'gift'], ['id', 'note', 'gift', 'packed']]);
    });

    test('a column that MigQL drops stays until the phase finish: its own later parts of the phase start still meet it', async () => {
        const folder = project([part('drop-note', 'alter table orders drop column note'), part('at-start', "update orders set note = 'x'"), part('at-finish', "update orders set note = 'y'", 'finish')]);

        const found = await namesOf(folder, EDITED);

        expect(found.columns).toEqual([['id', 'total', 'note', 'gift'], ['id', 'total', 'note', 'gift'], ['id', 'gift']]);
        expect(found.shown).toEqual(['9:29 error: The table orders has no column note when this part runs.']);
    });

    test('a snippet behind the edited one that fails stands between its two phases: the finish parts say that they are not checked', async () => {
        const folder = project(
            [part('at-start', 'delete from orders where gift'), part('at-finish', 'delete from orders where not gift', 'finish')],
            { [file(LATER)]: snippet(LATER, '01JG0000000000000000000004', part('fill', 'update nothing set a = 1')) });

        const found = await namesOf(folder, EDITED);

        expect(found.shown).toEqual([
            '6:5 note: The names of this part and of the parts behind it are not checked: 20260701-0900-later, part fill fails in the database of the editor.',
        ]);
    });

    test('without rolling upgrades the phases mean nothing: every part of the snippet before has run', async () => {
        const folder = project([part('at-start', 'update orders set total = 0 where gift'), part('at-finish', 'update orders set total = 1 where gift', 'finish')]);
        fs.writeFileSync(path.join(folder, 'migace.yaml'), 'ha:\n  enabled: false\n');

        const found = await namesOf(folder, EDITED);

        expect(found.columns).toEqual([['id', 'note', 'gift'], ['id', 'note', 'gift']]);
        expect(found.shown).toEqual([
            '5:29 error: The table orders has no column total when this part runs.',
            '4:5 note: The names in the parts behind this part are not checked: this part fails in the database of the editor.',
        ]);
    });
});

// M8.2-AC-01
// M7.21-AC-12
describe('With rolling upgrades, a rename that does not say what its new column has', () => {
    const rename = ['  - rename-note:', '      column-rename: { table: orders, from: note, to: remark }'];
    const MESSAGE = 'column-rename orders.note to remark: the column has the index ix_orders_note, and the part does not say what the new column has. '
        + 'In a rolling upgrade the rename builds the column a second time, with what the part says under "new-column" and nothing else: these would be gone after the phase finish. '
        + 'Add "new-column" to the part, with a statement for the column and for each of them.';

    test('is an error at the action when the column has an index before the part, with the list that a quick fix writes', async () => {
        const found = await namesOf(project([part('index-note', 'create index ix_orders_note on orders (note)'), rename]), EDITED);

        expect(found.shown).toEqual([`7:7 error: ${MESSAGE}`]);
        expect(found.findings.map(each => [each.code, each.data])).toEqual([['migql.rename-without-description', { newColumn: [
            'alter table orders add column remark varchar(200)', 'create index ix_orders_note on orders (remark)',
        ] }]]);
    });

    test('is no error for a column that has only its type, for a rename with its list, and in a project without rolling upgrades', async () => {
        expect((await namesOf(project([rename]), EDITED)).shown).toEqual([]);
        expect((await namesOf(project([part('index-note', 'create index ix_orders_note on orders (note)'),
            [...rename, '      new-column:', '        - alter table orders add column remark varchar(200)', '        - create index ix_orders_note on orders (remark)']]), EDITED)).shown).toEqual([]);
        const plain = project([part('index-note', 'create index ix_orders_note on orders (note)'), rename]);
        fs.writeFileSync(path.join(plain, 'migace.yaml'), '');
        expect((await namesOf(plain, EDITED)).shown).toEqual([]);
    });
});

describe('A snippet that the baseline has run', () => {
    test('has no state before it: its names are not checked, and the reason says so', async () => {
        const folder = project([part('at-start', 'delete from orders where gift')]);
        const found = await namesOf(folder, NOTE);

        expect(found.unchecked).toBe('the baseline 1.0.0 has run this snippet');
        expect(found.before).toEqual([]);
        // M8.5-AC-03: the release file of the baseline says so, and no state is built to learn it.
        expect(fs.existsSync(path.join(folder, '.migace/state'))).toBe(false);
    });
});
