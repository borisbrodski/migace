import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { folderWith, mig } from './support.js';

const run = (args: string[], folder: string) => mig(args, { cwd: folder });

const snippet = (name: string, uid: string, ...parts: string[]) => [
    `migration: ${name}`, `uid: ${uid}`, 'parts:', ...parts, 'testdata:', '  - table: orders', '    fill: all', '  - table: orders', '    fill: required',
].join('\n') + '\n';
const part = (name: string, sql: string, ...more: string[]) => [`  - ${name}:`, ...more.map(each => `      ${each}`), `      do: ${sql}`];
const file = (name: string) => `migrations/${name}.migql.yaml`;
const NOTE = '20260302-0900-order-note';
const SHARE = '20260518-1000-order-share';
const NOTE_UID = '01JG0000000000000000000001';
const SHARE_UID = '01JG0000000000000000000002';
const TABLES = 'schema/10-tables.sql';
const orders = (...more: string[]) => `create table orders (\n  id bigint primary key,\n  total integer not null,\n  note varchar(200)${more.map(each => `,\n  ${each}`).join('')}\n);\n`;
const note = (...more: string[]) => snippet(NOTE, [NOTE_UID, ...more].join('\n'), ...part('add-note', 'alter table orders add column note varchar(200)'));

const write = (folder: string, name: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
};
const steps = (stdout: string) => stdout.split('\n').filter(line => /^\S/.test(line));
const line = (text: string, result: string) => `${'broken'.padEnd(10)} ${(text.length > 48 ? `${text.slice(0, 47)}…` : text).padEnd(48)} ${result}`;
const ok = (text: string) => line(text, 'ok');
const failed = (text: string) => line(text, 'FAILED');
const broken = (stdout: string) => steps(stdout).filter(each => each.startsWith('broken '));

/**
 * A project whose baseline is at the release 1.0.0, and whose release 1.1.0 shipped the snippet of the share of an
 * order as `released` has it. The working tree then holds it as `repaired`, with the columns that `schema/` has now.
 */
async function project(released: string, repaired: string, columns: string[] = ['share integer']): Promise<string> {
    const folder = folderWith({ 'migace.yaml': '', [TABLES]: orders(), [file(NOTE)]: note() });
    const done = async (...args: string[]) => expect(await run(args, folder), args.join(' ')).toMatchObject({ code: 0 });
    await done('baseline', '1.0.0', '--no-llm');
    await done('release', '1.0.0');
    write(folder, TABLES, orders('share integer'));
    write(folder, file(SHARE), released);
    await done('release', '1.1.0');
    write(folder, TABLES, orders(...columns));
    write(folder, file(SHARE), repaired);
    return folder;
}

const share = (fill: string, ...more: string[]) => snippet(SHARE, [SHARE_UID, ...more].join('\n'),
    ...part('add-share', 'alter table orders add column share integer'), ...part('fill-share', fill));
const START = `broken at ${SHARE}, part fill-share: the release 1.1.0 on baseline 1.0.0`;

// M7.18-AC-08
describe('mig test and a part of a release that the working tree changed', () => {
    test('makes one more upgrade: a database as the release left it up to the part before, with the part as failed, gets the script of the working tree and is compared with schema/', async () => {
        const folder = await project(share('update orders set share = 100 / total'), share('update orders set share = 100 / total where total <> 0', 'changed: An order with the total 0 stopped the part'));

        const { code, stdout, stderr } = await run(['test', '--dump', 'dumps'], folder);

        expect(stderr).toBe('');
        expect(broken(stdout)).toEqual([
            ok(START), ok('migrated: 1 snippet, 1 part'), ok('test data: orders'), ok('compared: A = B'), ok('run again: nothing left to do'),
        ]);
        // The line that is cut is written in full below it.
        expect(stdout).toContain(`\n  ${START}\n`);
        // The parts of the snippet before the failed one ran with the text of the release, so the snippet is not a new one.
        expect(stdout).toContain(`note: ${SHARE}: only some of its parts are done in the baseline; its test data was left out.`);
        // After the baseline and the upgrade from the newest release, before the install.
        const labels = steps(stdout).map(each => each.split(/ {2,}/)[0]).filter((label, index, all) => label !== all[index - 1]);
        expect(labels.slice(0, 5)).toEqual(['schema A', '1.0.0', 'at 1.1.0', 'broken', 'install']);
        expect(steps(stdout).at(-1)).toBe('Proven with 1 baseline.');
        expect(code).toBe(0);
        // The database of the upgrade: the ledger keeps the failed try of the release and the done one of the repair.
        const dump = fs.readFileSync(path.join(folder, 'dumps', `broken-${SHARE}-fill-share-from-1.0.0.sql`), 'utf8');
        expect(dump).toMatch(/INSERT INTO public\.mig_part_run .*'fill-share', 1, 1, 'failed'/);
        expect(dump).toMatch(/INSERT INTO public\.mig_part_run .*'fill-share', 1, 1, 'done'/);
    });

    /**
     * A snippet whose parts lean on each other through the rows: the second marks the orders, and the two after it change
     * the marked ones and expect to find some. With another mark in every part, a new database and one at the release are
     * fine, and a database where the mark of the release is in the rows and a later part did not run is not.
     */
    const marked = (mark: string, ...more: string[]) => snippet(SHARE, [SHARE_UID, ...more].join('\n'), ...part('add-share', 'alter table orders add column share integer'),
        ...part('mark', `update orders set note = '${mark}'`),
        ...part('fill-share', `update orders set share = 100 / total where note = '${mark}'`, 'expect-rows: { at-least: 1 }'),
        ...part('check-share', `update orders set share = share where note = '${mark}'`, 'expect-rows: { at-least: 1 }'));

    test('fails for a repair that works on a new database and not on a broken one: the part before was edited too, and it does not run again where it ran', async () => {
        const folder = await project(marked('counted'), marked('counted again', 'changed: The mark says more now'));

        const { code, stdout } = await run(['test'], folder);

        // From the baseline everything is new, a database at the release has run everything, and the first changed part runs with its new text.
        expect(steps(stdout)).toContain(`${'1.0.0'.padEnd(10)} ${'compared: A = B'.padEnd(48)} ok`);
        expect(steps(stdout)).toContain(`${'at 1.1.0'.padEnd(10)} ${'compared: A = B'.padEnd(48)} ok`);
        expect(broken(stdout).slice(0, 5)).toEqual([
            ok(`broken at ${SHARE}, part mark: the release 1.1.0 on baseline 1.0.0`), ok('migrated: 1 snippet, 3 parts'), ok('test data: orders'), ok('compared: A = B'), ok('run again: nothing left to do'),
        ]);
        expect(broken(stdout).slice(5, 7)).toEqual([ok(START), failed('migrated: stopped')]);
        expect(stdout).toContain(`  ✗ ${SHARE}, part fill-share failed on a database that is broken at ${SHARE}, part fill-share\n`);
        expect(stdout).toMatch(/ {2}ERROR: .*changed 0 rows/);
        expect(steps(stdout).at(-1)).toBe(`Not proven: the upgrades of a database that is broken at ${SHARE}, part fill-share and at ${SHARE}, part check-share failed.`);
        expect(code).toBe(1);
    });

    test('names one failed upgrade in the last line as one', async () => {
        const three = (mark: string, ...more: string[]) => snippet(SHARE, [SHARE_UID, ...more].join('\n'), ...part('add-share', 'alter table orders add column share integer'),
            ...part('mark', `update orders set note = '${mark}'`), ...part('fill-share', `update orders set share = 100 / total where note = '${mark}'`, 'expect-rows: { at-least: 1 }'));
        const folder = await project(three('counted'), three('counted again', 'changed: The mark says more now'));

        const { code, stdout } = await run(['test'], folder);

        expect(steps(stdout).at(-1)).toBe(`Not proven: the upgrade of a database that is broken at ${SHARE}, part fill-share failed.`);
        expect(code).toBe(1);
    });

    test('is not made from a baseline whose own upgrade failed: what fails there would fail here again', async () => {
        const folder = await project(share('update orders set share = 100 / total'), share('update orders set share = 100 / (total - total)', 'changed: A repair that is none'));

        const { code, stdout } = await run(['test'], folder);

        expect(steps(stdout)).toContain(`${'1.0.0'.padEnd(10)} ${'migrated: stopped'.padEnd(48)} FAILED`);
        expect(broken(stdout)).toEqual([]);
        expect(steps(stdout).at(-1)).toBe('Not proven: 1 of 1 baseline failed.');
        expect(code).toBe(1);
    });

    test('makes it for a part that was retired, with the new part that does it right', async () => {
        const repaired = snippet(SHARE, [SHARE_UID, 'changed: The part that fills the share is another one now'].join('\n'), ...part('add-share', 'alter table orders add column share integer'),
            ...part('fill-share', 'update orders set share = 100 / total', 'retired: An order with the total 0 stopped it'),
            ...part('fill-share-of-orders-with-a-total', 'update orders set share = 100 / total where total <> 0'));
        const folder = await project(share('update orders set share = 100 / total'), repaired);

        const { code, stdout } = await run(['test'], folder);

        expect(broken(stdout)).toEqual([ok(START), ok('migrated: 1 snippet, 1 part'), ok('test data: orders'), ok('compared: A = B'), ok('run again: nothing left to do')]);
        expect(code).toBe(0);
    });

    test('makes one for each part: the first part of a snippet failed before anything of the snippet ran, so the snippet gets its test rows', async () => {
        const repaired = snippet(SHARE, [SHARE_UID, 'changed: Both parts are safer now'].join('\n'),
            ...part('add-share', 'alter table orders add column share integer', 'when: not column orders.share exists'), ...part('fill-share', 'update orders set share = 100 / total where total <> 0'));
        const folder = await project(share('update orders set share = 100 / total'), repaired);

        const { code, stdout } = await run(['test'], folder);

        const first = `broken at ${SHARE}, part add-share: the release 1.1.0 on baseline 1.0.0`;
        expect(broken(stdout)).toEqual([
            ok(first), ok('migrated: 1 snippet, 2 parts'), ok('test data: orders'), ok('compared: A = B'), ok('run again: nothing left to do'),
            ok(START), ok('migrated: 1 snippet, 1 part'), ok('test data: orders'), ok('compared: A = B'), ok('run again: nothing left to do'),
        ]);
        expect(code).toBe(0);
    });
});

describe('mig test and a released part that is repaired without another text of its own', () => {
    const FIVE = [ok(START), ok('migrated: 1 snippet, 1 part'), ok('test data: orders'), ok('compared: A = B'), ok('run again: nothing left to do')];

    test('makes the upgrade for a part whose expect-rows alone changed: how a released part runs is edited because it failed somewhere', async () => {
        const counted = (bounds: string) => snippet(SHARE, SHARE_UID, ...part('add-share', 'alter table orders add column share integer'),
            ...part('fill-share', 'update orders set share = 100 / total', `expect-rows: ${bounds}`));
        const folder = await project(counted('{ at-most: 2 }'), counted('{ at-most: 200 }'));

        const { code, stdout, stderr } = await run(['test'], folder);

        expect(stderr).toBe('');
        expect(broken(stdout)).toEqual(FIVE);
        expect(code).toBe(0);
    });

    test('makes it for the released part that follows a part which the working tree added: the new part prepares what the next one failed on', async () => {
        const repaired = snippet(SHARE, [SHARE_UID, 'changed: An order with the total 0 stopped the part'].join('\n'), ...part('add-share', 'alter table orders add column share integer'),
            ...part('no-total-of-zero', 'update orders set total = 1 where total = 0'), ...part('fill-share', 'update orders set share = 100 / total'));
        const folder = await project(share('update orders set share = 100 / total'), repaired);

        const { code, stdout } = await run(['test'], folder);

        expect(broken(stdout)).toEqual([ok(START), ok('migrated: 1 snippet, 2 parts'), ok('test data: orders'), ok('compared: A = B'), ok('run again: nothing left to do')]);
        expect(code).toBe(0);
    });

    test('makes it for the released parts behind a repaired one as well: the part that fails is not always the part that was wrong', async () => {
        const three = (fill: string, ...more: string[]) => snippet(SHARE, [SHARE_UID, ...more].join('\n'), ...part('add-share', 'alter table orders add column share integer'),
            ...part('fill-share', fill), ...part('share-of-all', 'update orders set share = 0 where share is null'));
        const folder = await project(three('update orders set share = 100 / total'), three('update orders set share = 100 / total where total <> 0', 'changed: An order with the total 0 stopped the part'));

        const { code, stdout } = await run(['test'], folder);

        expect(broken(stdout)).toEqual([
            ...FIVE.slice(0, 1), ok('migrated: 1 snippet, 2 parts'), ...FIVE.slice(2),
            ok(`broken at ${SHARE}, part share-of-all: the release 1.1.0 on baseline 1.0.0`), ...FIVE.slice(1),
        ]);
        expect(code).toBe(0);
    });

    test('does not ask the coverage rule again: the test rows of the snippet that ran in part are left out, and a later snippet may lean on them', async () => {
        const WRAP = '20260518-1000-gift-wrap';
        const REST = '20260519-0900-gift-label';
        const gifts = (...more: string[]) => `${orders()}create table gift (\n  id bigint primary key,\n  label varchar(20)${more.map(each => `,\n  ${each}`).join('')}\n);\n`;
        // The only rows of the table are the test rows of the snippet that adds the column.
        const wrap = (limit: number, ...more: string[]) => [`migration: ${WRAP}`, `uid: 01JG0000000000000000000008`, ...more, 'parts:', ...part('add-wrap', 'alter table gift add column wrap integer'),
            ...part('fill-wrap', `update gift set wrap = 1 where id > ${limit}`), 'testdata:', '  - table: gift', '    fill: all', '  - table: gift', '    fill: required'].join('\n') + '\n';
        const folder = folderWith({ 'migace.yaml': '', [TABLES]: gifts(), [file(NOTE)]: note() });
        const done = async (...args: string[]) => expect(await run(args, folder), args.join(' ')).toMatchObject({ code: 0 });
        await done('baseline', '1.0.0', '--no-llm');
        await done('release', '1.0.0');
        write(folder, TABLES, gifts('wrap integer'));
        write(folder, file(WRAP), wrap(1000));
        await done('release', '1.1.0');
        write(folder, file(WRAP), wrap(2000, 'changed: The limit was too low'));
        // A new snippet that writes the table and has no rows of its own: the rows of the snippet before it cover the table.
        write(folder, file(REST), `migration: ${REST}\nuid: 01JG0000000000000000000009\nparts:\n${part('label', "update gift set label = 'wrapped' where wrap is not null").join('\n')}\n`);

        const { code, stdout } = await run(['test'], folder);

        expect(steps(stdout)).toContain(`${'1.0.0'.padEnd(10)} ${'test data: gift, orders'.padEnd(48)} ok`);
        // The orders get the rows of the snippet that the baseline holds as included; the gifts get none.
        expect(broken(stdout)).toEqual([
            ok(`broken at ${WRAP}, part fill-wrap: the release 1.1.0 on baseline 1.0.0`), ok('migrated: 2 snippets, 2 parts'), ok('test data: orders'), ok('compared: A = B'), ok('run again: nothing left to do'),
        ]);
        expect(code).toBe(0);
    });

    test('plays the part as failed also where its condition is false on the rows of the proof: the part failed somewhere, whatever the baseline has', async () => {
        const guarded = (fill: string, ...more: string[]) => snippet(SHARE, [SHARE_UID, ...more].join('\n'), ...part('add-share', 'alter table orders add column share integer'),
            ...part('fill-share', fill, 'when: column orders.gift exists'));
        const folder = await project(guarded('update orders set share = 100 / total'), guarded('update orders set share = 100 / total where total <> 0', 'changed: An order with the total 0 stopped the part'));

        const { code, stdout } = await run(['test'], folder);

        expect(broken(stdout)[0]).toBe(ok(START));
        expect(broken(stdout)).toHaveLength(5);
        expect(code).toBe(0);
    });

    test('makes none for a part that was added at the end of a released snippet: no released part follows it', async () => {
        const repaired = snippet(SHARE, [SHARE_UID, 'changed: The orders without a share get 0'].join('\n'), ...part('add-share', 'alter table orders add column share integer'),
            ...part('fill-share', 'update orders set share = 100 / total'), ...part('rest', 'update orders set share = 0 where share is null'));
        const folder = await project(share('update orders set share = 100 / total'), repaired);

        const { stdout } = await run(['test'], folder);

        expect(broken(stdout)).toEqual([]);
    });
});

describe('mig test without a broken installation to prove', () => {
    test('makes no such upgrade for a project whose released parts are as they were released', async () => {
        const folder = await project(share('update orders set share = 100 / total'), share('update orders set share = 100 / total'));

        const { code, stdout } = await run(['test'], folder);

        expect(broken(stdout)).toEqual([]);
        expect(code).toBe(0);
    });

    test('makes none for a changed part that the baseline has run: no database of the baseline can have failed there', async () => {
        const folder = await project(share('update orders set share = 100 / total'), share('update orders set share = 100 / total'));
        write(folder, file(NOTE), snippet(NOTE, [NOTE_UID, 'changed: The note may be longer'].join('\n'), ...part('add-note', 'alter table orders add column note varchar(400)')));

        const { stdout } = await run(['test'], folder);

        expect(broken(stdout)).toEqual([]);
    });

    test('says why where the release cannot be reached up to the part: a part before it fails on the rows of the baseline', async () => {
        const released = snippet(SHARE, SHARE_UID, ...part('add-share', 'alter table orders add column share integer'),
            ...part('halve', 'update orders set total = total / 0'), ...part('fill-share', 'update orders set share = 100 / total'));
        const repaired = snippet(SHARE, [SHARE_UID, 'changed: An order with the total 0 stopped the part'].join('\n'), ...part('add-share', 'alter table orders add column share integer'),
            ...part('halve', 'update orders set total = total / 1'), ...part('fill-share', 'update orders set share = 100 / total where total <> 0'));
        const folder = folderWith({ 'migace.yaml': '', [TABLES]: orders(), [file(NOTE)]: note() });
        const done = async (...args: string[]) => expect(await run(args, folder), args.join(' ')).toMatchObject({ code: 0 });
        await done('baseline', '1.0.0', '--no-llm');
        await done('release', '1.0.0');
        write(folder, TABLES, orders('share integer'));
        write(folder, file(SHARE), released);
        await done('release', '1.1.0');
        write(folder, file(SHARE), repaired);

        const { stdout } = await run(['test'], folder);

        // The part that fails on the rows is repaired too, and a database that is broken there is proven.
        expect(broken(stdout)[0]).toBe(ok(`broken at ${SHARE}, part halve: the release 1.1.0 on baseline 1.0.0`));
        expect(broken(stdout)).toHaveLength(5);
        expect(stdout).toContain(`note: a database that is broken at ${SHARE}, part fill-share is not proven: the release 1.1.0 cannot be reached up to that part from the baseline 1.0.0, `
            + `as the release files have it. ${SHARE}, part halve failed: division by zero\n`);
    });
});

// M7.28-AC-01
describe('mig test and a released part of several steps that the working tree changed', () => {
    const RULE = '20260518-1000-order-total';
    const RULE_UID = '01JG0000000000000000000003';
    const withRule = (...more: string[]) => `create table orders (\n  id bigint primary key,\n  total integer not null,\n  note varchar(200)${more.map(each => `,\n  ${each}`).join('')}\n);\n`;
    const constraint = (name: string, condition: string) => `constraint ${name} check (${condition})`;
    /** A rule for the total of an order, added without a look at the rows and validated in a second step. */
    const rule = (name: string, condition: string, ...more: string[]) => [`migration: ${RULE}`, `uid: ${RULE_UID}`, ...more, 'parts:', '  - rule:', '      constraint-add-check:', '        table: orders',
        `        name: ${name}`, `        check: ${condition}`, ''].join('\n');

    /** The release 1.1.0 shipped the rule as `released` has it; the working tree holds it as `repaired`, with the constraint that `schema/` has now. */
    async function project(released: [string, string], repaired: [string, string]): Promise<string> {
        // The folder of the snippets is there before the first snippet: a project without one has an empty folder.
        const folder = folderWith({ 'migace.yaml': '', [TABLES]: withRule(), 'migrations/.keep': '' });
        const done = async (...args: string[]) => expect(await run(args, folder), args.join(' ')).toMatchObject({ code: 0 });
        await done('baseline', '1.0.0', '--no-llm');
        await done('release', '1.0.0');
        write(folder, TABLES, withRule(constraint(...released)));
        write(folder, file(RULE), rule(...released));
        await done('release', '1.1.0');
        write(folder, TABLES, withRule(constraint(...repaired)));
        write(folder, file(RULE), rule(...repaired, 'changed: An order may have the total 0'));
        return folder;
    }
    const at = (step: number) => `broken at ${RULE}, part rule, step ${step} of 2: the release 1.1.0 on baseline 1.0.0`;

    test('makes one more upgrade for each step: the steps before it done with the text of the release, and this one failed', async () => {
        const folder = await project(['ck_orders_total', 'total > 0'], ['ck_orders_total', 'total >= 0']);

        const { code, stdout, stderr } = await run(['test'], folder);

        expect(stderr).toBe('');
        expect(broken(stdout)).toEqual([
            ok(at(1)), ok('migrated: 1 snippet, 1 part'), ok('test data: no rows'), ok('compared: A = B'), ok('run again: nothing left to do'),
            // The first step of the release is done there: its constraint stands, not validated. The repair starts again over it.
            ok(at(2)), ok('migrated: 1 snippet, 1 part'), ok('test data: no rows'), ok('compared: A = B'), ok('run again: nothing left to do'),
        ]);
        // An edit reaches no database on which the part ran to its end: there the rule of the release stays, and the proof
        // says that too, in the upgrade from the release. That is another upgrade than those of a broken installation.
        expect(steps(stdout)).toContain(`${'at 1.1.0'.padEnd(10)} ${'compared: 1 difference'.padEnd(48)} FAILED`);
        expect(steps(stdout).at(-1)).toBe('Not proven: the upgrade from the release 1.1.0 failed.');
        expect(code).toBe(1);
    });

    test('a repair that gives the thing of the first step another name leaves the old one behind: the upgrade of the installation that is broken at the second step fails, and names it', async () => {
        const folder = await project(['ck_orders_total', 'total > 0'], ['ck_orders_total_not_negative', 'total >= 0']);

        const { stdout } = await run(['test'], folder);

        expect(broken(stdout)).toEqual([
            ok(at(1)), ok('migrated: 1 snippet, 1 part'), ok('test data: no rows'), ok('compared: A = B'), ok('run again: nothing left to do'),
            ok(at(2)), ok('migrated: 1 snippet, 1 part'), ok('test data: no rows'), failed('compared: 1 difference'),
        ]);
        // What the first step of the release left stands in the way, and the proof names it.
        expect(stdout).toContain(`    expected: schema/; actual: a database that is broken at ${RULE}, part rule, step 2 of 2, after the migration\n    unexpected  check constraint orders.ck_orders_total\n`);
        expect(steps(stdout).at(-1)).toBe(`Not proven: the upgrade from the release 1.1.0 failed, and the upgrade of a database that is broken at ${RULE}, part rule, step 2 of 2 failed.`);
    });
});
