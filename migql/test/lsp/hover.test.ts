import { describe, test } from 'vitest';
import { expectHover } from 'langium/test';
import { ADMINISTRATOR_TEXTS } from '../../src/constructs/administrator-texts.js';
import { createMigql, lines } from '../support.js';

const { services, parse } = createMigql();
const hover = expectHover(services.migql);

let count = 0;
function at(text: string, expected: string | RegExp | undefined) {
    return hover({
        text,
        index: 0,
        hover: expected,
        parseOptions: { documentUri: `file:///hover-${++count}/20260302-0900-x.migql.yaml` },
    });
}

const NAME = 'migration: 20260302-0900-x';

describe('Hover', () => {
    test('a name in a condition shows its definition', async () => {
        await at(lines(NAME, 'let:', '  has_old_status: column orders.status exists', 'when: not has_<|>old_status'),
            '```migql\nhas_old_status: column orders.status exists\n```');
    });

    // M8.1-AC-06
    test('the name of a part shows the PostgreSQL statement that will run, and what it does to the database, for administrators', async () => {
        await at(lines(NAME, 'parts:', '  - fill-<|>ship-by:', '      do: |', '        update orders',
            '        set ship_by = cast(created_at as date) + days(3)', '        where ship_by is null'),
        '```sql\nupdate orders set ship_by = cast(created_at as date) + make_interval(days => 3) where ship_by is null;\n```'
            + `\n\n**For administrators**\n\n${ADMINISTRATOR_TEXTS.update}`);
    });

    // M8.1-AC-06
    test('a part of native SQL, which no construct describes, shows its statement alone', async () => {
        await at(lines(NAME, 'parts:', '  - an<|>alyze:', '      native:', '        postgresql: analyze orders'), '```sql\nanalyze orders;\n```');
    });

    test('a reference to a part shows the statement of that part', async () => {
        await parse(lines('migration: 20260518-1000-order-status', 'parts:', '  - link-status:', '      do: delete from orders'));

        await at(lines('repair: 20260622-0900-repair-order-status', 'when: ran order-status.link-<|>status from 1.2.0'),
            `\`\`\`sql\ndelete from orders;\n\`\`\`\n\n**For administrators**\n\n${ADMINISTRATOR_TEXTS.delete}`);
    });

    test('a part that is not generated yet says so', async () => {
        await at(lines(NAME, 'parts:', '  - ens<|>ure:', '      column-ensure: { table: orders, column: shipped_at, type: bit(3) }'),
            '"column-ensure" knows the details of varchar, char, numeric, time and timestamp only, not of bit(3).');
    });

    test('a key shows what it is for', async () => {
        // M4.7-AC-05
        await at(lines(NAME, 'parts:', '  - p:', '      do: delete from t', '      bat<|>ch: 20000 by id'),
            /^Runs a data statement in portions/);
        await at(lines(NAME, 'parts:', '  - p:', '      do: delete from t', '      expect-<|>rows: 0..50'),
            /^How many rows the statement may change/);
        await at(lines(NAME, 'parts:', '  - p:', '      do: delete from t', '      verify-<|>after: true'),
            /^Fails the part after it ran if the condition is not true/);
        // M4.5-AC-04
        await at(lines(NAME, 'parts:', '  - p:', '      former-<|>names: link-staus', '      do: delete from t'), /^The names that the part had before/);
        await at(lines(NAME, 'former-<|>names: [order-state]', 'parts:', '  - p:', '      do: delete from t'), /^The names that the part had before/);
        // M5.6-AC-01
        await at(lines(NAME, 'd<|>oc: Adds the note.', 'parts:', '  - p:', '      do: delete from t'), /^What the snippet or the part is for, written for the administrator/);
        await at(lines(NAME, 'parts:', '  - p:', '      d<|>oc: Removes old rows.', '      do: delete from t'), /^What the snippet or the part is for, written for the administrator/);
    });

    // M3.2-AC-24
    test('the key of an action shows its description', async () => {
        await at(lines(NAME, 'parts:', '  - p:', '      column-set-<|>not-null: { table: customer, column: loyalty_level }'),
            /^\*\*column-set-not-null\*\*\n\nMakes a column mandatory without blocking the table while its rows are read\.\n\n## Result/);
    });

    test('a parameter of an action shows its description, on one line and in a block', async () => {
        await at(lines(NAME, 'parts:', '  - p:', '      column-rename: { table: customer, fr<|>om: mail, to: email }'),
            '**from** of column-rename\n\nThe name the column has now.');
        await at(lines(NAME, 'parts:', '  - p:', '      constraint-add-foreign-key:', '        name: fk', '        table: review', '        col<|>umns: book_id', '        references: book'),
            '**columns** of constraint-add-foreign-key\n\nThe column that points to the other table, or a list of columns: `[book_id, currency]`.');
    });
});

// M7.5-AC-11
describe('Hover on a function', () => {
    test('shows what the function does', async () => {
        await at(lines(NAME, 'parts:', '  - p:', '      do: update t set a = coal<|>esce(b, 1)'), '**coalesce**\n\ncoalesce(value, …): the first value that is not null.\n\nAliases: nvl, ifnull');
    });

    test('on an alias names the main function', async () => {
        await at(lines(NAME, 'parts:', '  - p:', '      do: update t set a = N<|>VL(b, 1)'), '**nvl** is an alias of **coalesce**\n\ncoalesce(value, …): the first value that is not null.');
    });

    test('on a function without an alias has no line of aliases', async () => {
        await at(lines(NAME, 'parts:', '  - p:', '      do: update t set a = tr<|>im(b)'), '**trim**\n\ntrim(text): the text without spaces at its start and its end.');
    });
});
