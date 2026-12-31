import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, test } from 'vitest';
import { PGLITE } from '@openbrod/migace-postgresql';
import { COMMANDS } from '../src/main.js';
import { makeCommand } from '../src/make-command.js';
import { bookshopCopy, mig } from './support.js';

const RELEASES = ['1.1.0', '1.1.1', '1.2.0', '1.2.1'];
const TABLES = 'schema/101-generated.sql';
const INDEXES = 'schema/102-indexes.sql';

const edit = (folder: string, file: string, change: (text: string) => string) =>
    fs.writeFileSync(path.join(folder, file), change(fs.readFileSync(path.join(folder, file), 'utf8')));
const replaced = (text: string, from: string | RegExp, to: string) => {
    expect(text).toMatch(from);
    return text.replace(from, to);
};

/** The bookshop as a project with rolling upgrades, in which every release can be running and a rolling upgrade is proven from 1.2.1 on. */
function rollingBookshop(): string {
    const folder = bookshopCopy();
    fs.appendFileSync(path.join(folder, 'migace.yaml'), 'ha:\n  enabled: true\n  baseline: 1.2.1\n');
    for (const release of RELEASES) {
        edit(folder, `releases/${release}.yaml`, text => replaced(text, /^based-on:/m, 'ha-relevant: true\nbased-on:'));
    }
    return folder;
}

/** mig make on a day, with uids of its own for that day. */
function makeOn(day: Date, mark: string) {
    let count = 0;
    const make = makeCommand(PGLITE, { now: () => day, uid: () => `01REF${mark}${String(++count).padStart(26 - 5 - mark.length, '0')}` });
    return (folder: string) => mig(['make'], { cwd: folder, commands: [...COMMANDS.filter(command => command.name !== 'make'), make], env: { NO_COLOR: '1' } });
}

const run = (args: string[], folder: string) => mig(args, { cwd: folder, env: { NO_COLOR: '1' } });
/** The lines of the walks of a proof, each without its time. */
const walks = (stdout: string) => stdout.split('\n').filter(line => line.startsWith('ha ')).map(line => line.replace(/ in \d+\.\d s/, '').replace(/ +(ok|FAILED)$/, ': $1'));
const failed = (stdout: string) => stdout.split('\n').filter(line => / FAILED$/.test(line) || line.includes('✗'));
const snippets = (folder: string) => fs.readdirSync(path.join(folder, 'migrations')).sort();

/** `book` gets a column that may be empty and that refers to a new table, with an index: what a new optional `@ManyToOne` of an entity is in the schema. */
function addReference(folder: string, table: string, more: string): void {
    edit(folder, TABLES, text => replaced(text, /(create table book \([^;]*?)( {2}primary key \(id\),\n)([^;]*?)\n\);\n/,
        `create table ${table} (\n  id   bigint       not null,\n  name varchar(100) not null,\n  primary key (id)\n);\n\n$1  ${table}_id bigint,\n$2$3,\n  constraint fk_book_${table} foreign key (${table}_id) references ${table} (id)\n);\n`));
    edit(folder, INDEXES, text => `${text}create index ix_book_${table} on book (${table}_id);\n${more}`);
}

// M7.32-AC-22: the most ordinary change of a Hibernate project, three times in the life of one table.
test('a new reference as mig make writes it is proven without an edit; then a rename of a column of the same table in the next release; then a second reference two releases later: each with the walks from every release before', async () => {
    const folder = rollingBookshop();
    // The snippet that the bookshop has behind its last release goes into a release of its own.
    expect(await run(['release', '1.3.0', '--ha-relevant'], folder)).toMatchObject({ code: 0 });

    // A new table and a reference to it from book.
    addReference(folder, 'supplier', '');
    const before = snippets(folder);
    const made = await makeOn(new Date(2026, 11, 6, 9, 5), 'A')(folder);
    expect(made.code, made.stdout + made.stderr).toBe(0);
    expect(snippets(folder).length).toBeGreaterThan(before.length);
    const first = await run(['test'], folder);
    expect(failed(first.stdout), first.stdout).toEqual([]);
    expect(first.code).toBe(0);
    expect(walks(first.stdout).filter(line => line.includes('proven from'))).toEqual(['ha 1.2.1   proven from 1.2.1: ok', 'ha 1.3.0   proven from 1.3.0: ok']);
    expect(await run(['release', '1.4.0', '--ha-relevant'], folder)).toMatchObject({ code: 0 });

    // The next release renames a column of book.
    edit(folder, TABLES, text => replaced(text, '  stock       integer       not null,\n', '  in_stock    integer       not null,\n'));
    fs.writeFileSync(path.join(folder, 'migrations/20261210-0900-book-in-stock.migql.yaml'), ['migration: 20261210-0900-book-in-stock', 'uid: 01REFRENAME000000000000001',
        'parts:', '  - rename-stock:', '      column-rename: { table: book, from: stock, to: in_stock }', '      new-column:', '        - alter table book add column in_stock integer not null',
        'testdata:', '  - table: book', '    fill: all', ''].join('\n'));
    const second = await run(['test'], folder);
    expect(failed(second.stdout), second.stdout).toEqual([]);
    expect(second.code).toBe(0);
    expect(walks(second.stdout).filter(line => line.includes('proven from'))).toEqual(['ha 1.2.1   proven from 1.2.1: ok', 'ha 1.3.0   proven from 1.3.0: ok', 'ha 1.4.0   proven from 1.4.0: ok']);
    expect(await run(['release', '1.5.0', '--ha-relevant'], folder)).toMatchObject({ code: 0 });
    expect(await run(['release', '1.6.0', '--ha-relevant'], folder)).toMatchObject({ code: 0 });

    // Two releases later, a second reference from the same table.
    addReference(folder, 'publisher', '');
    const madeAgain = await makeOn(new Date(2026, 11, 20, 9, 5), 'B')(folder);
    expect(madeAgain.code, madeAgain.stdout + madeAgain.stderr).toBe(0);
    const third = await run(['test'], folder);
    expect(failed(third.stdout), third.stdout).toEqual([]);
    expect(third.code).toBe(0);
    // The release 1.6.0 changed nothing and has the script of 1.5.0: one walk is the walk from both.
    expect(walks(third.stdout).filter(line => line.includes('proven from'))).toEqual(['1.2.1', '1.3.0', '1.4.0', '1.5.0'].map(release => `ha ${release}   proven from ${release}: ok`));
}, 900_000);

// M7.32-AC-20: the finding of the tester. With the foreign key in the phase finish, a walk wrote a row of book between
// the phases with a made-up number in the new column, and the phase finish failed at that row, which MIG-Ace made itself.
test('a reference whose foreign key comes in the phase finish: the row that a walk writes between the phases refers to a row of the new table, and the phase finish finds every row in order', async () => {
    const folder = rollingBookshop();
    addReference(folder, 'supplier', '');
    fs.writeFileSync(path.join(folder, 'migrations/20261001-0900-book-supplier.migql.yaml'), ['migration: 20261001-0900-book-supplier', 'uid: 01REFFINISH000000000000001', 'parts:',
        '  - add-supplier:', '      do: create table supplier (id bigint not null, name varchar(100) not null, primary key (id))',
        '  - add-column:', '      do: alter table book add column supplier_id bigint',
        '  - add-index:', '      do: create index ix_book_supplier on book (supplier_id)',
        '  - add-key:', '      do: alter table book add constraint fk_book_supplier foreign key (supplier_id) references supplier (id)', '      phase: finish',
        'testdata:', '  - table: supplier', '    fill: all', '  - table: book', '    fill: all', '  - table: book', '    fill: required', ''].join('\n'));

    const proven = await run(['test'], folder);

    expect(failed(proven.stdout), proven.stdout).toEqual([]);
    expect(proven.code).toBe(0);
    expect(walks(proven.stdout).filter(line => line.includes('proven from'))).toEqual(['ha 1.2.1   proven from 1.2.1: ok']);
}, 600_000);

