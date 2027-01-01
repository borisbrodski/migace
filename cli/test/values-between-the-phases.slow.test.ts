import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, test } from 'vitest';
import { bookshopCopy, mig } from './support.js';

const RELEASES = ['1.1.0', '1.1.1', '1.2.0', '1.2.1'];
const TABLES = 'schema/101-generated.sql';
const SNIPPET = 'migrations/20270111-0900-shipment.migql.yaml';

const edit = (folder: string, file: string, change: (text: string) => string) =>
    fs.writeFileSync(path.join(folder, file), change(fs.readFileSync(path.join(folder, file), 'utf8')));
const replaced = (text: string, from: string | RegExp, to: string) => {
    expect(text).toMatch(from);
    return text.replace(from, to);
};

/** The bookshop as a project with rolling upgrades, in which a rolling upgrade is proven from 1.2.1 on. */
function rollingBookshop(): string {
    const folder = bookshopCopy();
    fs.appendFileSync(path.join(folder, 'migace.yaml'), 'ha:\n  enabled: true\n  baseline: 1.2.1\n');
    for (const release of RELEASES) {
        edit(folder, `releases/${release}.yaml`, text => replaced(text, /^based-on:/m, 'ha-relevant: true\nbased-on:'));
    }
    return folder;
}

const run = (args: string[], folder: string) => mig(args, { cwd: folder, env: { NO_COLOR: '1' } });
const walks = (stdout: string) => stdout.split('\n').filter(line => line.startsWith('ha ')).map(line => line.replace(/ in \d+\.\d s/, '').replace(/ +(ok|FAILED)$/, ': $1'));
const failed = (stdout: string) => stdout.split('\n').filter(line => / FAILED$/.test(line) || line.includes('✗'));

/** The day by which an order ships moves to a table of its own, as the page "Moving columns to another table" has it. */
function moveShipBy(folder: string, parts: string[]): void {
    edit(folder, TABLES, text => `${replaced(text, '  ship_by     date,\n', '')}\ncreate table shipment (\n  order_id bigint      not null,\n  ship_by  date,\n  carrier  varchar(50),\n`
        + '  primary key (order_id),\n  constraint fk_shipment_order foreign key (order_id) references orders\n);\n');
    fs.writeFileSync(path.join(folder, SNIPPET), ['migration: 20270111-0900-shipment', 'uid: 01MOVESHIPBY00000000000001', 'parts:',
        '  - shipment-create:',
        '      do: create table shipment (order_id bigint not null, ship_by date, carrier varchar(50), primary key (order_id), constraint fk_shipment_order foreign key (order_id) references orders)',
        ...parts,
        '  - orders-drop-column-ship-by:', '      phase: finish', '      do: alter table orders drop column ship_by',
        'testdata:', '  - table: orders', '    as: order_1', '    fill: all', '  - table: shipment', '    fill: all', '    row: { order_id: order_1.id }',
        '  - table: orders', '    as: order_2', '    fill: required', '  - table: shipment', '    fill: required', '    row: { order_id: order_2.id }', ''].join('\n'));
}

const COPY = ['  - shipment-copy-ship-by:', '      do: insert into shipment (order_id, ship_by) select id, ship_by from orders where ship_by is not null'];

// M7.35-AC-01: the first play of the tester in which a written value was lost, and every command said that all is well.
test('a copy in the phase start alone fails the walk: the day that the release writes between the phases does not arrive, and the message names the column, the part and the pages', async () => {
    const folder = rollingBookshop();
    moveShipBy(folder, COPY);

    const proven = await run(['test'], folder);

    expect(proven.code, proven.stdout + proven.stderr).toBe(1);
    expect(walks(proven.stdout).filter(line => line.endsWith('FAILED'))).toEqual(['ha 1.2.1   finish: 1.2.1 loses values that it writes: FAILED']);
    const said = proven.stdout.split('\n');
    const at = said.findIndex(line => line.includes('✗ orders.ship_by'));
    expect(said.slice(at, at + 5).map(line => line.trim())).toEqual([
        '✗ orders.ship_by: 20270111-0900-shipment, part shipment-copy-ship-by carries the values of this column to shipment.ship_by, and the upgrade drops the column.',
        'The value of a row that was there before the phase start arrived. Of what an application of the release 1.2.1 wrote after the phase start, these did not: the value of a row that it added, the value that it changed in a row.',
        'Instances of the release 1.2.1 run between the two phases and still write this column. A part that reads it once in the phase start does not see what they write afterwards.',
        'Read the column once more in the phase finish, before it goes, where the new version does not change what was copied; otherwise a trigger of schema/ has to keep both places the same between the phases.',
        'The pages: https://migace.openbrod.org/docs/moving-columns/ and https://migace.openbrod.org/docs/zero-downtime/',
    ]);
}, 600_000);

test('with the copy once more in the phase finish, which also takes what was changed, the walk is proven; and a column that goes nowhere is dropped without a word', async () => {
    const folder = rollingBookshop();
    moveShipBy(folder, [...COPY,
        '  - shipment-copy-what-came-later:', '      phase: finish',
        '      native:', '        postgresql: insert into shipment (order_id, ship_by) select id, ship_by from orders where ship_by is not null on conflict (order_id) do update set ship_by = excluded.ship_by']);
    // A column whose values go with it: nothing carries them anywhere.
    edit(folder, TABLES, text => replaced(text, /^ {2}status {6}varchar\(20\) {3}not null,\n {2}created_at/m, '  created_at'));
    fs.writeFileSync(path.join(folder, 'migrations/20270112-0900-orders-status.migql.yaml'), ['migration: 20270112-0900-orders-status', 'uid: 01MOVESTATUS00000000000001', 'parts:',
        '  - orders-drop-column-status:', '      do: alter table orders drop column status', ''].join('\n'));

    const proven = await run(['test'], folder);

    expect(failed(proven.stdout), proven.stdout).toEqual([]);
    expect(proven.code, proven.stderr).toBe(0);
    expect(walks(proven.stdout).filter(line => line.includes('proven from'))).toEqual(['ha 1.2.1   proven from 1.2.1: ok']);
    // M7.39-AC-11: the new table refers to the orders, and the older version cannot delete an order that has a shipment. A note, once, at the part that made the key.
    expect(proven.stdout.split('\n').filter(line => line.includes('cannot delete a row')).map(line => line.trim())).toEqual([
        'note: 20270111-0900-shipment, part shipment-create: the foreign key shipment.fk_shipment_order refers to orders with "on delete no action". From this part on, an application of the release 1.2.1 '
        + 'cannot delete a row of orders that a row of shipment refers to: it does not know shipment and cannot delete there first. "on delete cascade" or "on delete set null" lets it. '
        + 'If the application never deletes such a row, nothing is to do.',
    ]);
    expect(proven.stdout).not.toMatch(/between the phases/);
}, 600_000);

// M7.35-AC-04: the changed type by hand, in two releases. The first adds a column and fills it, the second drops the old one.
test('a column that is filled from another in one release and whose source goes in the next: the walk from the release before both fails, with the day found as the day of a time stamp', async () => {
    const folder = rollingBookshop();
    const fill = (more: string[]) => fs.writeFileSync(path.join(folder, 'migrations/20270111-0900-ship-at.migql.yaml'), ['migration: 20270111-0900-ship-at', 'uid: 01MOVESHIPAT00000000000001', 'parts:',
        '  - orders-add-ship-at:', '      do: alter table orders add column ship_at timestamp',
        '  - orders-fill-ship-at:', '      do: update orders set ship_at = ship_by where ship_by is not null',
        ...more, 'testdata:', '  - table: orders', '    fill: all', '  - table: orders', '    fill: required', ''].join('\n'));
    edit(folder, TABLES, text => replaced(text, '  ship_by     date,\n', '  ship_by     date,\n  ship_at     timestamp,\n'));
    fill([]);
    // The first release: no column goes, so the proof writes no value of its own, and says nothing.
    const first = await run(['release', '1.3.0', '--ha-relevant'], folder);
    expect(first.code, first.stdout + first.stderr).toBe(0);

    edit(folder, TABLES, text => replaced(text, '  ship_by     date,\n', ''));
    fs.writeFileSync(path.join(folder, 'migrations/20270201-0900-ship-by-goes.migql.yaml'), ['migration: 20270201-0900-ship-by-goes', 'uid: 01MOVESHIPAT00000000000002', 'parts:',
        '  - orders-drop-column-ship-by:', '      do: alter table orders drop column ship_by', ''].join('\n'));
    const second = await run(['test'], folder);

    // An installation at 1.2.1 takes both releases in one upgrade: there the day is copied in the phase start and the column goes in the phase finish.
    expect(second.code, second.stdout).toBe(1);
    expect(walks(second.stdout).filter(line => /proven from|FAILED/.test(line))).toEqual(['ha 1.2.1   finish: 1.2.1 loses values that it writes: FAILED', 'ha 1.3.0   proven from 1.3.0: ok']);
    expect(second.stdout).toContain('✗ orders.ship_by: 20270111-0900-ship-at, part orders-fill-ship-at carries the values of this column to orders.ship_at, and the upgrade drops the column.');
}, 600_000);
