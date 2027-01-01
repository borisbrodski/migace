import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Database } from '@openbrod/migace-core';
import { PGLITE } from '@openbrod/migace-postgresql';
import { afterEach, describe, expect, test } from 'vitest';
import { ProjectsOfAnEditor } from '../src/ls-findings.js';
import { greyOf, NamesOfAnEditor, STATE_FOLDER } from '../src/ls-names.js';
import { bookshopCopy, temporaryFolder } from './support.js';

const NEW = 'migrations/20261206-0900-order-note.migql.yaml';
const snippet = (...parts: string[][]) => ['migration: 20261206-0900-order-note', 'uid: 01JG0000000000000000000009', 'parts:', ...parts.flat(), ''].join('\n');
const part = (name: string, ...lines: string[]) => [`  - ${name}:`, ...lines.map(line => `      ${line}`)];

const opened: NamesOfAnEditor[] = [];
function editor(): NamesOfAnEditor {
    // The process of a test holds more than a language server: the limit for the memory is tried by its own test.
    const names = new NamesOfAnEditor(PGLITE, new ProjectsOfAnEditor(PGLITE, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() }), { memory: () => 0 });
    opened.push(names);
    return names;
}
afterEach(async () => {
    await Promise.all(opened.splice(0).map(each => each.close()));
});

/** An editor that counts the databases that it creates, and those that it restores from files. */
function countingEditor(): { names: NamesOfAnEditor, counts: { created: number, restored: number } } {
    const counts = { created: 0, restored: 0 };
    const databases = { ...PGLITE, create: () => (counts.created++, PGLITE.create()), restore: (files: Uint8Array) => (counts.restored++, PGLITE.restore!(files)) };
    const names = new NamesOfAnEditor(databases, new ProjectsOfAnEditor(PGLITE, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() }), { memory: () => 0 });
    opened.push(names);
    return { names, counts };
}

/** The names of a file of a project, with a text in place of the file. */
async function namesOf(folder: string, file: string, text?: string, names = editor()) {
    const absolute = path.join(folder, file);
    // The file on the disk is older than what the editor has: the names are those of the text that is typed.
    if (text !== undefined && fs.existsSync(path.dirname(absolute)) && !fs.existsSync(absolute)) {
        fs.writeFileSync(absolute, 'migration: 20261206-0900-order-note\n');
    }
    const found = await names.of(folder, absolute, each => (each === absolute ? text : undefined));
    return {
        ...found,
        columns: (index: number, table: string) => [...(found.before[index]?.get(table)?.keys() ?? [])],
        shown: found.findings.map(each => `${each.range.start.line + 1}:${each.range.start.character + 1}-${each.range.end.character + 1} ${['', 'error', 'warning', 'note'][each.severity]}: ${each.message}`),
    };
}

// M8.2-AC-01, M8.2-AC-03
describe('The names that the parts of a snippet meet', () => {
    test('a new snippet of the bookshop meets the schema that the baseline and every snippet before it leave', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(part('add-note', 'do: alter table orders add column note varchar(200)')));

        expect(found.unchecked).toBeUndefined();
        expect(found.from).toBe('built');
        expect(found.shown).toEqual([]);
        // The baseline has the total as an integer and no day to ship by; the snippets of the bookshop changed both.
        expect(found.before[0]!.get('orders')!.get('total_cents')).toBe('bigint');
        expect(found.columns(0, 'orders')).toContain('ship_by');
        expect([...found.before[0]!.keys()]).toContain('review');
        expect([...found.before[0]!.keys()].filter(name => name.startsWith('mig_'))).toEqual([]);
    });

    test('the first snippet behind the baseline meets the baseline', async () => {
        const found = await namesOf(bookshopCopy(), 'migrations/20260302-0900-customer-loyalty.migql.yaml');

        expect(found.unchecked).toBeUndefined();
        expect(found.before[0]!.get('orders')!.get('total_cents')).toBe('integer');
        expect([...found.before[0]!.keys()]).not.toContain('review');
    });

    test('a column that an earlier part adds is known in the later parts, and not in the earlier ones', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(
            part('add-note', 'do: alter table orders add column note varchar(200)'),
            part('fill-note', "do: update orders set note = 'none'"),
            part('drop-note', 'do: alter table orders drop column note'),
            part('last', "do: update orders set status = 'x' where id = 0"),
        ));

        expect(found.shown).toEqual([]);
        expect([0, 1, 2, 3].map(index => found.columns(index, 'orders').includes('note'))).toEqual([false, true, true, false]);
        expect(found.before[1]!.get('orders')!.get('note')).toBe('character varying(200)');
    });

    test('a table that does not exist at a part is an error at its name, with the names that are close', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(part('fill', 'do: update order_items set quantity = 1')));

        expect(found.shown).toEqual(['5:18-29 error: The table order_items does not exist when this part runs. Did you mean order_item?']);
    });

    test('a column that does not exist at a part is an error at its name, with the close columns of its table', async () => {
        const dropped = await namesOf(bookshopCopy(), NEW, snippet(part('drop', 'do: alter table orders drop column totl_cents')));
        const used = await namesOf(bookshopCopy(), NEW, snippet(part('fill', 'do: |', '  update orders', '  set total_cents = total_cent * 2', '  where id = 0')));

        expect(dropped.shown).toEqual(['5:42-52 error: The table orders has no column totl_cents when this part runs. Did you mean total_cents?']);
        expect(used.shown).toEqual(['7:27-37 error: The column total_cent does not exist when this part runs. Did you mean total_cents?']);
    });

    test('the name is found as a whole word, and the close columns are those of the tables that the part names', async () => {
        // "cents" stands inside "total_cents" first; and the book has a column "price_cents", which is no column of the orders.
        const inside = await namesOf(bookshopCopy(), NEW, snippet(part('fill', 'do: update orders set total_cents = cents * 2')));
        const other = await namesOf(bookshopCopy(), NEW, snippet(part('fill', 'do: update orders set total_cents = price_cent * 2')));

        expect(inside.shown).toEqual(['5:43-48 error: The column cents does not exist when this part runs.']);
        expect(other.shown).toEqual(['5:43-53 error: The column price_cent does not exist when this part runs.']);
    });

    test('a column that a later part adds is not there yet: the error names no column that is close when none is', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(
            part('fill-note', "do: update orders set remark = 'none'"),
            part('add-note', 'do: alter table orders add column remark varchar(200)'),
        ));

        expect(found.shown).toEqual([
            '5:29-35 error: The table orders has no column remark when this part runs.',
            '4:5-14 note: The names in the parts behind this part are not checked: this part fails in the database of the editor.',
        ]);
    });

    test('native SQL is checked like a statement of MigQL', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(part('fill', 'native:', '  postgresql: update orders set total_cents = 0 from custmer c where c.id = orders.customer_id')));

        expect(found.shown).toEqual(['6:60-67 error: The table custmer does not exist when this part runs. Did you mean customer?']);
    });
});

// M8.2-AC-05, M8.2-AC-06
describe('A part that the database of the editor cannot run', () => {
    test('one that does not parse leaves the state as it was: one note, and the parts behind it are completed from the state before it', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(
            part('add-note', 'do: alter table orders add column note varchar(200)'),
            part('broken', 'do: update orders set note = = 1'),
            part('behind', 'do: update orders set nothing_like_it = 1'),
            part('last', 'do: update orders set note = 1'),
        ));

        expect(found.shown).toEqual(['6:5-11 note: The names in the parts behind this part are not checked: the part has an error.']);
        expect([0, 1, 2, 3].map(index => found.columns(index, 'orders').includes('note'))).toEqual([false, true, true, true]);
        // The run reached the part that stopped it, and none behind it; only the part that ran has names behind it.
        expect(found.reached).toEqual([true, true, false, false]);
        expect(found.after!.map(names => names?.get('orders')?.has('note'))).toEqual([true, undefined, undefined, undefined]);
    });

    // The owner, 24 December 2026: a name that is checked gets a colour, also the one that the last part creates.
    test('a snippet whose parts all run: every part is reached, and the names behind each part are known, behind the last one too', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(
            part('add-note', 'do: alter table orders add column note varchar(200)'),
            part('fill-note', "do: update orders set note = 'none'"),
            part('add-table', 'do: create table gift_card (id bigint primary key)'),
        ));

        expect(found.reached).toEqual([true, true, true]);
        expect(found.after!.map(names => `${names?.get('orders')?.has('note')} ${names?.has('gift_card')}`)).toEqual(['true false', 'true false', 'true true']);
    });

    // The owner, 29 December 2026: what PostgreSQL says about a part is an error, at the place that PostgreSQL names.
    test('one that fails for another reason than a name is an error with what PostgreSQL said, at the part where PostgreSQL names no place', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(
            part('add-again', 'do: alter table orders add column status varchar(20)'),
            part('behind', 'do: update orders set nothing_like_it = 1'),
        ));

        expect(found.shown).toEqual([
            '4:5-14 error: This part fails in the database of the editor: column "status" of relation "orders" already exists',
            '4:5-14 note: The names in the parts behind this part are not checked: this part fails in the database of the editor.',
        ]);
    });

    test('the last part of a snippet has nothing behind it: its failure is the error alone', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(part('add-again', 'do: alter table orders add column status varchar(20)')));

        expect(found.shown).toEqual(['4:5-14 error: This part fails in the database of the editor: column "status" of relation "orders" already exists']);
    });

    test('native SQL that PostgreSQL refuses is an error at the place that PostgreSQL names, also in a text of several lines', async () => {
        const line = await namesOf(bookshopCopy(), NEW, snippet(part('fill', 'native:', "  postgresql: update orders set total_cents = 'many' where id = 1")));
        const block = await namesOf(bookshopCopy(), NEW, snippet(part('fill', 'native:', '  postgresql: |', '    update orders', "       set total_cents = total_cents || 'many'", '     where id = 1')));

        expect(line.shown).toEqual(['6:53-59 error: This part fails in the database of the editor: invalid input syntax for type bigint: "many"']);
        expect(block.shown).toEqual(['8:32-43 error: This part fails in the database of the editor: column "total_cents" is of type bigint but expression is of type text']);
    });

    test('a value of the wrong type in a statement of MigQL is an error at the value', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(part('fill', "do: update orders set total_cents = 'many'")));

        expect(found.shown).toEqual(['5:43-49 error: This part fails in the database of the editor: invalid input syntax for type bigint: "many"']);
    });

    test('where the script holds another statement than the part says, the error is at the part', async () => {
        // The script calls coalesce: the characters that PostgreSQL counts are not those of the file.
        const found = await namesOf(bookshopCopy(), NEW, snippet(part('fill', "do: update orders set total_cents = nvl('many', 'more')")));

        expect(found.shown).toEqual(['4:5-9 error: This part fails in the database of the editor: column "total_cents" is of type bigint but expression is of type text']);
    });

    test('a part that fails only because the editor runs it in a transaction is no error: a run of the script does not fail there', async () => {
        const vacuum = part('tidy', 'native:', '  postgresql: vacuum orders');
        const last = await namesOf(bookshopCopy(), NEW, snippet(vacuum));
        const followed = await namesOf(bookshopCopy(), NEW, snippet(vacuum, part('behind', 'do: update orders set nothing_like_it = 1')));

        expect(last.shown).toEqual([]);
        expect(followed.shown).toEqual(['4:5-9 note: The names in the parts behind this part are not checked: this part fails in the database of the editor: VACUUM cannot run inside a transaction block']);
    });

    test('such a part with a condition that asks for rows has a note with what PostgreSQL said, and no error', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(part('tidy', 'native:', '  postgresql: vacuum orders', 'when: table orders has rows')));

        expect(found.shown.slice(1)).toEqual(['4:5-9 note: This part fails in the database of the editor: VACUUM cannot run inside a transaction block']);
    });

    test('a native part for another database is not run, with the same note', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(
            part('tune', 'native:', '  oracle: alter table orders move online'),
            part('behind', 'do: update orders set nothing_like_it = 1'),
        ));

        expect(found.shown).toEqual(['4:5-9 note: The names in the parts behind this part are not checked: The part "tune" has native SQL for oracle, but none for postgresql.']);
        expect(found.columns(1, 'orders')).toContain('status');
    });

    // M8.5-AC-06
    test('the rows of test data get the names before the snippet and behind it, with the columns that a row must give', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(part('add-note', 'do: alter table orders add column note varchar(200) not null')));

        expect([found.start!.get('orders')!.has('note'), found.end!.get('orders')!.has('note')]).toEqual([false, true]);
        expect([found.startObjects!.mandatory.get('orders')!.includes('note'), found.endObjects!.mandatory.get('orders')!.includes('note')]).toEqual([false, true]);
        // Behind a run that stopped, the state behind the snippet is not known.
        const stopped = await namesOf(bookshopCopy(), NEW, snippet(part('fails', 'do: update orders set nothing_like_it = 1'), part('behind', 'do: delete from orders')));
        expect(stopped.end).toBeUndefined();
    });

    // M8.5-AC-05
    test('each part has the indexes, constraints and sequences that it meets, for the completion', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(
            part('index', 'do: create index ix_orders_note_first on orders (status)'),
            part('behind', 'do: drop index ix_orders_note_first'),
        ));

        expect(found.shown).toEqual([]);
        expect(found.objects!.map(each => each?.indexes.get('ix_orders_note_first'))).toEqual([undefined, 'orders']);
        expect(found.objects![0]!.constraints.get('orders')!.length).toBeGreaterThan(0);
    });

    // M8.5-AC-05
    test('an index that does not exist when the part runs is an error at its name, with the indexes that are close', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(
            part('index', 'do: create index ix_orders_status on orders (status)'),
            part('behind', 'do: drop index ix_orders_staus'),
        ));

        expect(found.shown).toEqual(['7:22-37 error: The index ix_orders_staus does not exist when this part runs. Did you mean ix_orders_status?']);
    });

    // M8.5-AC-05, question 164
    test('a constraint that the table does not have when the part runs is an error at its name, with the constraints of the table that are close', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(
            part('check', 'constraint-add-check:', '  table: orders', '  name: ck_orders_total', '  check: total_cents >= 0'),
            part('behind', 'do: alter table orders drop constraint ck_orders_totl'),
        ));

        expect(found.shown).toEqual([expect.stringMatching(/^\d+:\d+-\d+ error: The table orders has no constraint ck_orders_totl when this part runs\. Did you mean ck_orders_total\?$/)]);
    });

    // M8.5-AC-05
    test('a sequence that does not exist when the part runs is an error at its name, and it is called a sequence', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(
            part('sequence', 'native:', '  postgresql: create sequence invoice_number'),
            part('behind', 'do: update orders set total_cents = next value for invoice_numbr'),
            part('last', 'do: delete from orders'),
        ));

        expect(found.shown).toEqual([
            '8:58-71 error: The sequence invoice_numbr does not exist when this part runs. Did you mean invoice_number?',
            '7:5-11 note: The names in the parts behind this part are not checked: this part fails in the database of the editor.',
        ]);
    });

    // M8.5-AC-01, M8.5-AC-02
    test('a part whose condition asks for rows is checked like any other, and what it changes is not there for the part behind it', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(
            part('when-rows', 'when: table orders has rows', 'do: alter table orders add column only_here date'),
            part('behind', 'do: update orders set only_here = current_date'),
        ));

        expect(found.shown).toEqual([
            '4:5-14 note: The condition of this part asks for rows, and the database of the editor has none: the part is checked as one that runs, and what it changes is not there for the parts behind it.',
            '8:29-38 error: The table orders has no column only_here when this part runs.',
        ]);
        // Both parts are reached: the conditional one was run and taken back.
        expect(found.reached).toEqual([true, true]);
        expect(found.columns(1, 'orders')).not.toContain('only_here');
    });

    // M8.5-AC-01, M8.5-AC-02
    test('a name that is not there in such a part is an error at the name, and the parts behind it are still checked', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(
            part('when-rows', 'when: table orders has rows', 'do: update orders set nothing_like_it = 1'),
            part('behind', 'do: update orders set nothing_either = 1'),
        ));

        expect(found.shown).toEqual([
            '4:5-14 note: The condition of this part asks for rows, and the database of the editor has none: the part is checked as one that runs, and what it changes is not there for the parts behind it.',
            '6:29-44 error: The table orders has no column nothing_like_it when this part runs.',
            '8:29-43 error: The table orders has no column nothing_either when this part runs.',
        ]);
        expect(found.reached).toEqual([true, true]);
    });

    // M8.5-AC-01, M8.5-AC-02
    test('a condition about the structure is answered from the state: the part runs or is left out, and the note says which and why', async () => {
        const found = await namesOf(bookshopCopy(), NEW, snippet(
            part('holds', 'when: column orders.status exists', 'do: alter table orders add column with_status date'),
            part('does-not', 'when: column orders.no_such exists', 'do: update orders set nothing_like_it = 1'),
            part('behind', 'do: update orders set with_status = current_date'),
        ));

        expect(found.shown).toEqual([
            '4:5-10 note: The condition of this part holds in the state before it: the part runs here.',
            '7:5-13 note: The condition of this part does not hold in the state before it: the part is left out here, and its names are not checked.',
        ]);
        // The part that is left out is not checked, so it is not reached; the one behind it meets the column of the first.
        expect(found.reached).toEqual([true, false, true]);
        expect(found.columns(2, 'orders')).toContain('with_status');
    });
});

// M8.2-AC-01, M8.2-AC-02
// M8.8-AC-01: found by the tester on 1 January 2027. The rename in two phases commits after each portion of its copy, and the editor
// runs a part in a transaction that it takes back: one rename switched the names off for the snippet and for every later one.
describe('A rename of a column in a project with rolling upgrades', () => {
    const rolling = () => {
        const folder = bookshopCopy();
        fs.appendFileSync(path.join(folder, 'migace.yaml'), '\nha:\n  enabled: true\n');
        return folder;
    };
    const rename = part('rename', 'column-rename: { table: customer, from: name, to: full_name }');

    test('is no failure in the database of the editor, and the parts behind it meet the column under its new name alone', async () => {
        const found = await namesOf(rolling(), NEW, snippet(rename, part('behind', "do: update customer set full_name = 'x'")));

        expect(found.unchecked).toBeUndefined();
        expect(found.shown).toEqual([]);
        expect(found.columns(1, 'customer')).toContain('full_name');
        expect(found.columns(1, 'customer')).not.toContain('name');
    });

    test('the names behind it are checked: a column that is not there is an error at its name', async () => {
        const found = await namesOf(rolling(), NEW, snippet(rename, part('behind', "do: update customer set name = 'x'")));

        expect(found.shown).toHaveLength(1);
        expect(found.shown[0]).toMatch(/^7:\d+-\d+ error: The table customer has no column name/);
    });

    test('that says nothing about its new column is still an error where the column has a constraint before the part, with the list to write', async () => {
        const found = await namesOf(rolling(), NEW, snippet(part('rename', 'column-rename: { table: order_status, from: code, to: status_code }')));

        expect(found.findings.map(each => [each.severity, each.code])).toEqual([[1, 'migql.rename-without-description']]);
    });

    test('a part with batch is no failure either, with rolling upgrades and without', async () => {
        const batch = part('fill', "do: update customer set name = 'x'", 'batch: 100 by id');

        expect((await namesOf(rolling(), NEW, snippet(batch, part('behind', 'do: alter table customer add column a integer')))).shown).toEqual([]);
        expect((await namesOf(bookshopCopy(), NEW, snippet(batch, part('behind', 'do: alter table customer add column a integer')))).shown).toEqual([]);
    });
});

describe('The state before a snippet', () => {
    test('is kept in a folder of the project that is not committed, and a second start of the editor does not build it again', async () => {
        const folder = bookshopCopy();
        const text = snippet(part('add-note', 'do: alter table orders add column note varchar(200)'));
        const first = await namesOf(folder, NEW, text);
        await Promise.all(opened.splice(0).map(each => each.close()));

        const second = await namesOf(folder, NEW, text);
        const names = editor();
        const third = await namesOf(folder, NEW, text, names);
        const fourth = await namesOf(folder, NEW, snippet(part('other', 'do: alter table orders add column other date')), names);

        expect([first.from, second.from, third.from, fourth.from]).toEqual(['built', 'disk', 'disk', 'memory']);
        expect(fourth.before[0]).toEqual(first.before[0]);
        // The baseline alone, and the state before the snippet.
        expect(fs.readdirSync(path.join(folder, STATE_FOLDER)).filter(name => name.endsWith('.state'))).toHaveLength(2);
        expect(fs.readFileSync(path.join(folder, STATE_FOLDER, '.gitignore'), 'utf8')).toBe('*\n');
    });

    test('is built from the newest baseline, without its rows', async () => {
        const folder = bookshopCopy();
        // An older baseline that is no baseline at all: nobody loads it.
        fs.mkdirSync(path.join(folder, 'baselines/0.9.0'));
        fs.writeFileSync(path.join(folder, 'baselines/0.9.0/0.9.0.sql'), 'CREATE TABLE public.orders (id bigint NOT NULL);\n');

        // A mandatory column without a default can be added to a table without rows only, and the orders of the baseline have rows.
        const found = await namesOf(folder, NEW, snippet(
            part('add-mandatory', 'do: alter table orders add column packed_by varchar(40) not null'), part('behind', "do: update orders set packed_by = 'x'")));

        expect(found.unchecked).toBeUndefined();
        expect(found.shown).toEqual([]);
        expect(found.columns(1, 'orders')).toContain('packed_by');
    });

    test('another text of the baseline makes another state', async () => {
        const folder = bookshopCopy();
        const names = editor();
        const text = snippet(part('add-note', 'do: alter table orders add column note varchar(200)'));
        await namesOf(folder, NEW, text, names);

        fs.appendFileSync(path.join(folder, 'baselines/1.0.0/1.0.0.sql'), '\nCREATE TABLE public.shelf (id bigint NOT NULL);\n');
        const found = await namesOf(folder, NEW, text, names);

        expect(found.from).toBe('built');
        expect([...found.before[0]!.keys()]).toContain('shelf');
    });

    test('a state from the disk answers the conditions of a part as a state that was built', async () => {
        const folder = bookshopCopy();
        const text = snippet(
            part('after-the-link', 'when: ran order-status.link-status', 'do: alter table orders add column linked boolean'),
            part('never', 'when: ran order-status.no-such-part', 'do: alter table orders add column never boolean'),
            part('last', 'do: delete from orders where linked'));
        const built = await namesOf(folder, NEW, text);
        await Promise.all(opened.splice(0).map(each => each.close()));

        const restored = await namesOf(folder, NEW, text);

        expect([built.from, restored.from]).toEqual(['built', 'disk']);
        expect(restored.shown).toEqual(built.shown);
        expect(restored.columns(2, 'orders').filter(column => ['linked', 'never'].includes(column))).toEqual(['linked']);
    });

    // The owner, 24 December 2026: "we can build the state once for all snippets (on demand) and share them, right?"
    test('the state before a later snippet goes on from the state before an earlier one: no database is created or restored for it', async () => {
        const folder = bookshopCopy();
        const { names, counts } = countingEditor();
        const later = 'migrations/20261207-0900-later.migql.yaml';
        fs.writeFileSync(path.join(folder, NEW), snippet(part('add-note', 'do: alter table orders add column note varchar(200)')));
        fs.writeFileSync(path.join(folder, later), snippet(part('fill-note', "do: update orders set note = 'none'")).replace('20261206-0900-order-note', '20261207-0900-later').replace(/uid: \S+/, 'uid: 01JG000000000000000000000A'));

        const first = await namesOf(folder, NEW, undefined, names);
        const behind = await namesOf(folder, later, undefined, names);

        expect([first.from, behind.from]).toEqual(['built', 'built']);
        expect(counts).toEqual({ created: 1, restored: 0 });
        expect(behind.shown).toEqual([]);
        expect(behind.columns(0, 'orders')).toContain('note');
        // The state before the earlier one is on the disk still.
        expect((await namesOf(folder, NEW, undefined, names)).from).toBe('disk');
    });

    test('the baseline alone is kept as a state: when an earlier snippet changed, the state is built from it, and the dump is not loaded again', async () => {
        const folder = bookshopCopy();
        const text = snippet(part('add-note', 'do: alter table orders add column note varchar(200)'));
        await namesOf(folder, NEW, text);
        await Promise.all(opened.splice(0).map(each => each.close()));
        const earlier = path.join(folder, 'migrations/20260907-1000-customer-email.migql.yaml');
        fs.writeFileSync(earlier, fs.readFileSync(earlier, 'utf8').replace(/\n$/, '\n  - one-more:\n      do: alter table customer add column nickname varchar(40)\n'));
        const { names, counts } = countingEditor();

        const found = await namesOf(folder, NEW, text, names);

        expect(found.from).toBe('built');
        expect(counts).toEqual({ created: 0, restored: 1 });
        expect(found.columns(0, 'customer')).toContain('nickname');
        expect(found.shown).toEqual([]);
    });

    test('a change in the middle of the way makes another state from there on, though the parts behind it are as they were', async () => {
        const folder = bookshopCopy();
        const text = snippet(part('fill', "do: update orders set note = 'none'"));
        const { names, counts } = countingEditor();
        // Between the snippet that changes and the edited one stands a snippet that does not change.
        const between = path.join(folder, 'migrations/20261205-0900-between.migql.yaml');
        fs.writeFileSync(between, snippet(part('add-note', 'do: alter table orders add column note varchar(200)')).replace('20261206-0900-order-note', '20261205-0900-between').replace(/uid: \S+/, 'uid: 01JG000000000000000000000A'));
        const earlier = path.join(folder, 'migrations/20260907-1000-customer-email.migql.yaml');
        const absolute = path.join(folder, NEW);
        fs.writeFileSync(absolute, text);
        await names.of(folder, absolute, () => undefined);
        const edited = fs.readFileSync(earlier, 'utf8').replace(/\n$/, '\n  - one-more:\n      do: alter table customer add column nickname varchar(40)\n');

        const found = await names.of(folder, absolute, file => (file === earlier ? edited : undefined));

        expect(found.from).toBe('built');
        expect([...found.before[0]!.get('customer')!.keys()]).toContain('nickname');
        // From the baseline alone, which is on the disk: nothing else on the way is as it was.
        expect(counts).toEqual({ created: 1, restored: 1 });
    });

    test('an edit of an earlier snippet makes another state', async () => {
        const folder = bookshopCopy();
        const names = editor();
        const text = snippet(part('add-note', 'do: alter table orders add column note varchar(200)'));
        const earlier = path.join(folder, 'migrations/20260907-1000-customer-email.migql.yaml');
        await namesOf(folder, NEW, text, names);
        const edited = fs.readFileSync(earlier, 'utf8').replace(/\n$/, '\n  - one-more:\n      do: alter table customer add column nickname varchar(40)\n');
        const absolute = path.join(folder, NEW);

        const found = await names.of(folder, absolute, file => (file === absolute ? text : file === earlier ? edited : undefined));

        expect(found.from).toBe('built');
        expect([...found.before[0]!.get('customer')!.keys()]).toContain('nickname');
    });

    test('cannot be built when a snippet before it fails: the names are not checked, and the reason names the part', async () => {
        const folder = bookshopCopy();
        fs.writeFileSync(path.join(folder, 'migrations/20261101-0900-broken.migql.yaml'),
            ['migration: 20261101-0900-broken', 'uid: 01JG0000000000000000000008', 'parts:', '  - fill:', '      do: update no_such_table set a = 1', ''].join('\n'));

        const found = await namesOf(folder, NEW, snippet(part('fill', 'do: update order_items set quantity = 1')));

        expect(found.unchecked).toBe('20261101-0900-broken, part fill fails in the database of the editor: relation "no_such_table" does not exist');
        expect(found.before).toEqual([]);
        expect(found.shown).toEqual([]);
    });

    test('is not there for a project without a baseline, for a snippet that the baseline has run, and for a file that is no snippet of the project', async () => {
        const without = bookshopCopy();
        fs.rmSync(path.join(without, 'baselines'), { recursive: true });
        const text = snippet(part('add-note', 'do: alter table orders add column note varchar(200)'));

        expect((await namesOf(without, NEW, text)).unchecked).toBe('the project has no baseline');
        expect((await namesOf(bookshopCopy(), 'migace.yaml')).unchecked).toBe('the file is no snippet of the project');
        expect((await namesOf(temporaryFolder(), NEW, text)).unchecked).toBe('the folder is no project');
    });

    // M8.5-AC-03
    test('is not there for an archived snippet, and no state is built for it: the reason says that it is archived', async () => {
        const folder = bookshopCopy();
        fs.mkdirSync(path.join(folder, 'archive/2026'), { recursive: true });
        const [first] = fs.readdirSync(path.join(folder, 'migrations')).filter(name => name.endsWith('.migql.yaml')).sort();
        fs.renameSync(path.join(folder, 'migrations', first), path.join(folder, 'archive/2026', first));

        const found = await namesOf(folder, `archive/2026/${first}`);

        expect(found.unchecked).toBe('the snippet is archived');
        expect(found.findings).toEqual([]);
        expect(fs.existsSync(path.join(folder, STATE_FOLDER))).toBe(false);
    });

    // M8.5-AC-03
    test('is not there for a snippet file outside the folder of the snippets, and no state is built for it: the reason names the folder', async () => {
        const folder = bookshopCopy();
        fs.mkdirSync(path.join(folder, 'drafts'));
        fs.writeFileSync(path.join(folder, 'drafts/idea.migql.yaml'), snippet(part('add-note', 'do: alter table orders add column note varchar(200)')));

        const found = await namesOf(folder, 'drafts/idea.migql.yaml');

        expect(found.unchecked).toBe('the file is outside migrations/, the folder of the snippets of the project');
        expect(found.findings).toEqual([]);
        expect(fs.existsSync(path.join(folder, STATE_FOLDER))).toBe(false);
    });
});

// M8.2-AC-08
describe('Switching the names off', () => {
    const text = snippet(part('fill', 'do: update order_items set quantity = 1'));
    const projects = () => new ProjectsOfAnEditor(PGLITE, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() });

    test('with editor.schema-state: off nothing is built and nothing is checked', async () => {
        const folder = bookshopCopy();
        fs.appendFileSync(path.join(folder, 'migace.yaml'), '\neditor:\n  schema-state: off\n');

        const found = await namesOf(folder, NEW, text);

        expect(found).toMatchObject({ unchecked: 'the setting editor.schema-state is off', off: true, before: [], findings: [] });
        expect(fs.existsSync(path.join(folder, STATE_FOLDER))).toBe(false);
    });

    test('when building the state takes longer than the limit, the names are off until the editor is started again, and the reason says so', async () => {
        const folder = bookshopCopy();
        fs.appendFileSync(path.join(folder, 'migace.yaml'), '\neditor:\n  schema-state-seconds: 7\n');
        const asked: number[] = [];
        const names = new NamesOfAnEditor(PGLITE, projects(), {
            memory: () => 0,
            timer: seconds => {
                asked.push(seconds);
                return { expired: Promise.resolve(), stop: () => undefined };
            },
        });
        opened.push(names);

        const late = await namesOf(folder, NEW, text, names);
        const again = await namesOf(folder, NEW, text, names);

        expect(late).toMatchObject({
            unchecked: 'building the schema took longer than 7 seconds, the limit of editor.schema-state-seconds. Names are not checked until the editor is started again.', off: true,
        });
        expect(again.unchecked).toBe(late.unchecked);
        expect(asked).toEqual([7]);
        // Another editor, or the next start, tries again.
        expect((await namesOf(folder, NEW, text)).unchecked).toBeUndefined();
    });

    test('when the language server uses more memory than the limit, the names are off and the database is closed', async () => {
        const folder = bookshopCopy();
        fs.appendFileSync(path.join(folder, 'migace.yaml'), '\neditor:\n  schema-state-memory: 900\n');
        let used = 899;
        let alive = 0;
        const counted = (database: Database): Database => {
            alive++;
            return { ...database, close: () => (alive--, database.close()) };
        };
        const counting = { ...PGLITE, create: async () => counted(await PGLITE.create()), restore: async (files: Uint8Array) => counted(await PGLITE.restore!(files)) };
        const names = new NamesOfAnEditor(counting, projects(), { memory: () => used });
        opened.push(names);

        const within = await namesOf(folder, NEW, text, names);
        used = 901;
        const above = await namesOf(folder, NEW, text, names);
        used = 100;
        const later = await namesOf(folder, NEW, text, names);

        expect(within.unchecked).toBeUndefined();
        expect(alive).toBe(0);
        expect(above).toMatchObject({
            unchecked: 'the language server uses more than 900 MB of memory, the limit of editor.schema-state-memory. Names are not checked until the editor is started again.', off: true,
            before: [], findings: [],
        });
        expect(later.unchecked).toBe(above.unchecked);
    });
});

describe('What stands in the way of the state before a snippet', () => {
    const text = snippet(part('add-note', 'do: alter table orders add column note varchar(200)'));
    const dump = (folder: string) => path.join(folder, 'baselines/1.0.0/1.0.0.sql');

    test('a baseline that cannot be loaded: the reason names the file, and the line where PostgreSQL stopped', async () => {
        const copied = bookshopCopy();
        fs.appendFileSync(dump(copied), '\nCOPY public.orders (id) FROM stdin;\n1\n\\.\n');
        const broken = bookshopCopy();
        const lines = fs.readFileSync(dump(broken), 'utf8').split('\n').length;
        fs.appendFileSync(dump(broken), '\nALTER TABLE public.no_such_table ADD COLUMN a integer;\n');

        expect((await namesOf(copied, NEW, text)).unchecked).toBe('the baseline 1.0.0/1.0.0.sql cannot be loaded: mig test says why');
        expect((await namesOf(broken, NEW, text)).unchecked).toBe(`the baseline 1.0.0/1.0.0.sql:${lines + 1} cannot be loaded: relation "public.no_such_table" does not exist`);
    });

    test('a baseline without a ledger', async () => {
        const folder = bookshopCopy();
        fs.writeFileSync(dump(folder), 'CREATE TABLE public.orders (id bigint NOT NULL);\n');

        expect((await namesOf(folder, NEW, text)).unchecked).toBe('the baseline 1.0.0 has no ledger');
    });

    test('what the commands refuse about the baselines is the reason', async () => {
        const folder = bookshopCopy();
        fs.writeFileSync(path.join(folder, 'baselines/stray.sql'), 'select 1;\n');

        expect((await namesOf(folder, NEW, text)).unchecked).toBe('baselines/stray.sql is not in a folder. Every baseline is a folder of its own in baselines/.');
    });

    test('a defect is no reason: it is passed on', async () => {
        const folder = bookshopCopy();
        const broken = { ...PGLITE, create: () => Promise.reject(new Error('no database today')) };
        const names = new NamesOfAnEditor(broken, new ProjectsOfAnEditor(PGLITE, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() }));
        opened.push(names);

        await expect(namesOf(folder, NEW, text, names)).rejects.toThrow('no database today');
    });
});

// M8.2-AC-07
describe('With rolling upgrades, a released snippet of the bookshop', () => {
    test('meets what the releases have done that its release builds on, directly and over others, and nothing of what is not released', async () => {
        const folder = bookshopCopy();
        fs.appendFileSync(path.join(folder, 'migace.yaml'), '\nha:\n  enabled: true\n');

        // The repair is of the release 1.2.1, which builds on 1.1.1 and 1.2.0, which build on 1.1.0.
        const found = await namesOf(folder, 'migrations/20260622-0900-repair-order-status.migql.yaml');

        expect(found.unchecked).toBeUndefined();
        // M8.5-AC-02: the part has a condition about the structure, and the note says what the editor took.
        expect(found.shown).toEqual(['6:5-11 note: The condition of this part holds in the state before it: the part runs here.']);
        expect([...found.before[0]!.keys()]).toEqual(expect.arrayContaining(['order_status', 'review']));
        expect(found.columns(0, 'customer')).toContain('loyalty_level');
        expect(found.columns(0, 'customer')).not.toContain('email');
    });
});

// M8.2-AC-09
describe('The names again, with the state in memory', () => {
    const text = (column: string) => snippet(part('add', `do: alter table orders add column ${column} varchar(200)`), part('fill', `do: update orders set ${column} = 'x'`));

    test('ask the ledger of the state once, and not again for every edit', async () => {
        const folder = bookshopCopy();
        let asked = 0;
        const counted = (database: Database): Database => ({ ...database, query: (sql, parameters) => {
            asked += sql.includes('part_run') ? 1 : 0;
            return database.query(sql, parameters);
        } });
        const projects = new ProjectsOfAnEditor(PGLITE, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() });
        const names = new NamesOfAnEditor({ ...PGLITE, create: async () => counted(await PGLITE.create()) }, projects, { memory: () => 0 });
        opened.push(names);

        await namesOf(folder, NEW, text('note'), names);
        const afterTheFirst = asked;
        const again = await namesOf(folder, NEW, text('remark'), names);

        expect(again.from).toBe('memory');
        expect(again.columns(1, 'orders')).toContain('remark');
        expect(afterTheFirst).toBeGreaterThan(0);
        expect(asked).toBe(afterTheFirst);
    });

    test('are worked out before anybody else reads the project: an edit does not wait for the compile of the project', async () => {
        const folder = bookshopCopy();
        const projects = new ProjectsOfAnEditor(PGLITE, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() });
        const order: string[] = [];
        // The run of the parts of the snippet ends when its transaction is taken back.
        const watched = (database: Database): Database => ({ ...database, send: (sql, onNotice) => {
            if (sql === 'rollback') {
                order.push('names');
            }
            return database.send(sql, onNotice);
        } });
        const names = new NamesOfAnEditor({ ...PGLITE, create: async () => watched(await PGLITE.create()) }, projects, { memory: () => 0 });
        opened.push(names);
        const race = async (column: string) => {
            order.length = 0;
            const worked = namesOf(folder, NEW, text(column), names);
            // Somebody else wants the project right behind: the compile of the project for its findings.
            await Promise.resolve();
            const other = projects.exclusive(() => Promise.resolve(order.push('other')));
            await Promise.all([worked, other]);
            return order.filter((each, index) => order.indexOf(each) === index);
        };

        // While the state is built, which takes seconds, the others go on.
        expect(await race('note')).toEqual(['other', 'names']);
        // With the state in memory the names take a moment, and are there first.
        expect(await race('remark')).toEqual(['names', 'other']);
    });

    test('are shown before anybody else reads the project, when the state is in memory', async () => {
        const folder = bookshopCopy();
        const projects = new ProjectsOfAnEditor(PGLITE, { env: {}, home: temporaryFolder(), platform: 'linux', temporary: temporaryFolder() });
        const names = new NamesOfAnEditor(PGLITE, projects, { memory: () => 0 });
        opened.push(names);
        const file = path.join(folder, NEW);
        fs.writeFileSync(file, text('note'));
        const race = async () => {
            const order: string[] = [];
            const worked = names.of(folder, file, () => undefined, async found => {
                // Showing takes a moment too.
                await new Promise(resolve => setTimeout(resolve, 20));
                order.push(`shown from ${found.from}`);
            });
            await Promise.resolve();
            const other = projects.exclusive(() => Promise.resolve(order.push('other')));
            const [found] = await Promise.all([worked, other]);
            return { order, found };
        };

        expect((await race()).order).toEqual(['other', 'shown from built']);
        const again = await race();
        expect(again.order).toEqual(['shown from memory', 'other']);
        expect(again.found.from).toBe('memory');
        // What is not checked is shown too, once.
        const shown: string[] = [];
        await names.of(folder, path.join(folder, 'migace.yaml'), () => undefined, found => Promise.resolve(void shown.push(found.unchecked ?? '')));
        expect(shown).toEqual(['the file is no snippet of the project']);
    });
});

// The owner, 24 December 2026: text that stays unchecked is grey.
describe('What is grey in a snippet', () => {
    const range = (line: number) => ({ start: { line, character: 2 }, end: { line: line + 1, character: 30 } });
    const parts = [range(3), range(5), range(7)];
    const lines = (found: Parameters<typeof greyOf>[0], text?: string) => greyOf(found, text).map(each => `${each.range.start.line}:${each.range.start.character}-${each.range.end.line}:${each.range.end.character} ${each.message}`);

    test('each part that the run did not reach, as a hint that editors show grey and list nowhere', () => {
        const found = { before: [], parts, findings: [], reached: [true, false, false] };

        expect(lines(found, 'any')).toEqual(['5:2-6:30 The names of this part are not checked.', '7:2-8:30 The names of this part are not checked.']);
        expect(greyOf(found, 'any')[0]).toMatchObject({ severity: 4, tags: [1], source: 'MIG-Ace names' });
        expect(lines({ before: [], parts, findings: [] }, 'any')).toEqual([]);
    });

    test('the whole text of a snippet whose names are not checked at all, with the reason as a sentence; nothing without a text', () => {
        const found = { before: [], parts: [], findings: [], unchecked: 'the baseline 1.2.0 has run this snippet' };

        expect(lines(found, 'migration: a\nparts:\n  - p:')).toEqual(['0:0-2:6 The names of this snippet are not checked: the baseline 1.2.0 has run this snippet.']);
        expect(lines(found, undefined)).toEqual([]);
    });

    test('names that are switched off leave the text as it is', () => {
        expect(lines({ before: [], parts, findings: [], unchecked: 'the setting editor.schema-state is off', off: true, reached: [false, false, false] }, 'any')).toEqual([]);
    });
});

// The owner, 24 December 2026: "changing snippet before can introduce error in the snippet after. But LS can't flag
// these errors for closed or inactive files, right? Java LS should actually be able to do this. Maybe we also can?"
describe('What an edit does to the snippets behind it', () => {
    const LATER = 'migrations/20261207-0900-later.migql.yaml';
    const LAST = 'migrations/20261208-0900-last.migql.yaml';
    const named = (name: string, uid: string, ...parts: string[][]) => snippet(...parts).replace('20261206-0900-order-note', name).replace(/uid: \S+/, `uid: ${uid}`);
    const ADD_NOTE = snippet(part('add-note', 'do: alter table orders add column note varchar(200)'));

    /** The bookshop with a new snippet that adds the column note, one behind it with the parts that are given, and a last one that changes rows. */
    function bookshopWithThree(...later: string[][]): string {
        const folder = bookshopCopy();
        fs.writeFileSync(path.join(folder, NEW), ADD_NOTE);
        fs.writeFileSync(path.join(folder, LATER), named('20261207-0900-later', '01JG000000000000000000000A', ...later));
        fs.writeFileSync(path.join(folder, LAST), named('20261208-0900-last', '01JG000000000000000000000B', part('tidy', "do: update orders set status = 'tidy' where status is null")));
        return folder;
    }

    /** The edited snippet with a text, and then what that does to the snippets behind it: the findings by the file, and the files that were looked at. */
    async function behindOf(folder: string, text: string, names = editor()) {
        const absolute = path.join(folder, NEW);
        const texts = (file: string) => (file === absolute ? text : undefined);
        await names.of(folder, absolute, texts);
        const found = await names.behind(folder, absolute, texts);
        return found && {
            files: found.files.map(file => path.relative(folder, file).split(path.sep).join('/')),
            shown: Object.fromEntries([...found.findings].map(([file, findings]) => [path.relative(folder, file).split(path.sep).join('/'),
                findings.map(each => `${each.range.start.line + 1}:${each.range.start.character + 1}-${each.range.end.character + 1} ${['', 'error', 'warning', 'note'][each.severity]}: ${each.message}`)])),
        };
    }

    test('a part of a later snippet that the edit breaks is an error at its name, in the file of that snippet', async () => {
        const folder = bookshopWithThree(part('fill-note', "do: update orders set note = 'none'"));

        const found = await behindOf(folder, snippet(part('add-note', 'do: alter table orders add column remark varchar(200)')));

        expect(found).toEqual({
            files: [LATER, LAST],
            shown: { [LATER]: ['5:29-33 error: The table orders has no column note when this part runs.'] },
        });
    });

    test('the names of a snippet say whether anything stands behind it: behind the newest snippet nobody has to walk', async () => {
        const folder = bookshopWithThree(part('fill-note', "do: update orders set note = 'none'"));
        const names = editor();

        const first = await names.of(folder, path.join(folder, NEW), () => undefined);
        const last = await names.of(folder, path.join(folder, LAST), () => undefined);

        expect([first.followed, last.followed]).toEqual([true, false]);
    });

    test('an edit that breaks nothing finds nothing, and names the snippets behind it: what was found there before goes', async () => {
        const folder = bookshopWithThree(part('fill-note', "do: update orders set note = 'none'"));

        expect(await behindOf(folder, ADD_NOTE)).toEqual({ files: [LATER, LAST], shown: {} });
    });

    test('the snippets behind it are read as they are typed, too', async () => {
        const folder = bookshopWithThree(part('fill-note', "do: update orders set note = 'none'"));
        const names = editor();
        const [edited, later] = [path.join(folder, NEW), path.join(folder, LATER)];
        const typed = named('20261207-0900-later', '01JG000000000000000000000A', part('fill-note', "do: update orders set nte = 'none'"));
        const texts = (file: string) => (file === edited ? ADD_NOTE : file === later ? typed : undefined);
        await names.of(folder, edited, texts);

        const found = await names.behind(folder, edited, texts);

        expect(found!.findings.get(later)!.map(each => `${each.range.start.character}-${each.range.end.character} ${each.message}`)).toEqual(['28-31 The table orders has no column nte when this part runs. Did you mean note?']);
    });

    test('a later part that fails for another reason than a name is an error at the part, with what PostgreSQL said', async () => {
        const folder = bookshopWithThree(part('add-remark', 'do: alter table orders add column remark varchar(200)'));

        const found = await behindOf(folder, snippet(part('add-remark-first', 'do: alter table orders add column remark text')));

        expect(found!.shown).toEqual({ [LATER]: ['4:5-15 error: This part fails in the database of the editor: column "remark" of relation "orders" already exists'] });
    });

    test('a later part that is not run here ends the walk without a word: its own file says why', async () => {
        const folder = bookshopWithThree(part('tune', 'native:', '  oracle: alter table orders move online'), part('fill-note', "do: update orders set nte = 'none'"));

        expect((await behindOf(folder, ADD_NOTE))!.shown).toEqual({});
    });

    test('when the edited snippet itself fails, nothing behind it is known, and nothing is said there', async () => {
        const folder = bookshopWithThree(part('fill-note', "do: update orders set note = 'none'"));

        expect((await behindOf(folder, snippet(part('add-note', 'do: alter table ordrs add column remark varchar(200)'))))!.shown).toEqual({});
    });

    test('without the state of the edited snippet in memory nothing is worked out, and for a file whose names are not checked neither', async () => {
        const folder = bookshopWithThree(part('fill-note', "do: update orders set note = 'none'"));
        const absolute = path.join(folder, NEW);

        const fresh = editor();
        expect(await fresh.behind(folder, absolute, () => undefined)).toBeUndefined();
        // And nothing was tried that keeps the names of the snippet from being worked out afterwards.
        expect((await fresh.of(folder, absolute, () => undefined)).unchecked).toBeUndefined();
        const names = editor();
        await names.of(folder, absolute, () => undefined);
        expect(await names.behind(folder, path.join(folder, 'migace.yaml'), () => undefined)).toBeUndefined();
        expect(await names.behind(temporaryFolder(), absolute, () => undefined)).toBeUndefined();
        // What the commands refuse about the project is no defect here: the names of the snippet say it.
        fs.writeFileSync(path.join(folder, 'baselines/stray.sql'), 'select 1;\n');
        expect(await names.behind(folder, absolute, () => undefined)).toBeUndefined();
    });
});

