import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { writeScript } from '@openbrod/migace-postgresql';
import { ADMINISTRATOR_TEXTS } from '../../src/constructs/administrator-texts.js';
import { projectWith } from '../plan/project-folder.js';
import { createScriptDatabase, planOf, scriptOf, scriptWith } from './support.js';

const { bookshop, run, runFailing, rows } = createScriptDatabase();

/** What a run leaves in the ledger, without times and numbers of runs. */
const ledger = async () => ({
    parts: await rows('select snippet_name, part, step, steps, state, sql, checksum from mig_part_run order by id'),
    snippets: await rows('select uid, name, state from mig_snippet order by uid'),
});

/** The script without the comments that describe snippets and parts. */
const withoutDescriptions = (script: string) => script.split('\n').filter(line => !/^-- (snippet|part) |^--( {3}.*)?$/.test(line)).join('\n');

const ADD_COLUMN = ADMINISTRATOR_TEXTS['alter-table-add-column'];
const UPDATE = ADMINISTRATOR_TEXTS.update;

const DESCRIBED = {
    '20260302-0900-a': ['doc: |', '  Adds the column a.', '', '  Customers keep their rows.', 'parts:',
        '  - add:', '      doc: Adds a; takes a short lock on customer.', '      do: alter table customer add column a integer',
        '  - fill:', '      doc: |', '        Fills a.', '        Reads the whole table.', '      do: update customer set a = 1'],
};

/** The lines of the script from the first line that contains the text, and the given number of lines after it. */
function linesFrom(script: string, text: string, count: number): string[] {
    const lines = script.split('\n');
    const start = lines.findIndex(line => line.includes(text));
    expect(start).toBeGreaterThan(-1);
    return lines.slice(start, start + count);
}

// M5.6-AC-05
describe('The descriptions in the script', () => {
    test('stand before the first statement of the snippet and of each part: the name, then the doc, one comment line per line', async () => {
        const script = await scriptWith({
            '20260302-0900-a': ['doc: |', '  Adds the note of an order.', '  Old orders keep no note.', 'parts:',
                '  - add-note:', '      doc: Adds the column; takes a short lock on orders.', '      do: alter table customer add column note text',
                '  - fill:', '      do: update customer set note = \'\''],
        });

        expect(linesFrom(script, '-- snippet 20260302-0900-a', 4)).toEqual([
            '-- snippet 20260302-0900-a',
            '--   Adds the note of an order.',
            '--   Old orders keep no note.',
            expect.stringMatching(/^select pg_temp\.migace_known\('UID1'/),
        ]);
        expect(linesFrom(script, '-- part add-note', 4)).toEqual([
            '-- part add-note',
            '--   Adds the column; takes a short lock on orders.',
            `--   ${ADD_COLUMN}`,
            expect.stringMatching(/^select pg_temp\.migace_begin\('UID1', '20260302-0900-a', 'add-note'/),
        ]);
        expect(linesFrom(script, '-- part fill', 3)).toEqual([
            '-- part fill',
            `--   ${UPDATE}`,
            expect.stringMatching(/^select pg_temp\.migace_begin\('UID1', '20260302-0900-a', 'fill'/),
        ]);
    });

    // M6.5-AC-25
    test('of a part end with the text for administrators of its construct, unless the doc has that text already, also over several lines', async () => {
        const [first, ...rest] = ADD_COLUMN.split('. ');
        const script = await scriptWith({
            '20260302-0900-a': ['parts:',
                '  - short:', '      doc: Adds the column a.', '      do: alter table customer add column a integer',
                '  - full:', '      doc: |', `        Adds the column b. ${ADD_COLUMN}`, '      do: alter table customer add column b integer',
                '  - wrapped:', '      doc: |', '        Adds the column c.', `        ${first}.`, `        ${rest.join('. ')}`, '      do: alter table customer add column c integer',
                '  - native:', '      doc: Adds the column d.', '      native:', '        postgresql: alter table customer add column d integer'],
        });

        expect(linesFrom(script, '-- part short', 4)).toEqual(['-- part short', '--   Adds the column a.', `--   ${ADD_COLUMN}`, expect.stringMatching(/^select pg_temp\.migace_begin/)]);
        expect(linesFrom(script, '-- part full', 3)).toEqual(['-- part full', `--   Adds the column b. ${ADD_COLUMN}`, expect.stringMatching(/^select pg_temp\.migace_begin/)]);
        expect(linesFrom(script, '-- part wrapped', 5)).toEqual(['-- part wrapped', '--   Adds the column c.', `--   ${first}.`, `--   ${rest.join('. ')}`, expect.stringMatching(/^select pg_temp\.migace_begin/)]);
        expect(linesFrom(script, '-- part native', 3)).toEqual(['-- part native', '--   Adds the column d.', expect.stringMatching(/^select pg_temp\.migace_begin/)]);
    });

    // M6.5-AC-25
    test('change no checksum and not the format of the script', async () => {
        const plain = await planOf(projectWith({ '20260302-0900-a': ['parts:', '  - p:', '      do: alter table customer add column a integer'] }));
        const described = await planOf(projectWith({ '20260302-0900-a': ['parts:', '  - p:', '      doc: Adds the column a.', '      do: alter table customer add column a integer'] }));

        expect(described.snippets[0].parts[0].checksum).toBe(plain.snippets[0].parts[0].checksum);
        expect(writeScript(described)).toContain('-- @migace script format=3\n');
    });

    test('come once for each snippet and part, as the first lines of its first statement', async () => {
        const script = await scriptWith({
            '20260302-0900-a': ['parts:', '  - p:', '      do: alter table customer add column a integer', '  - q:', '      retired: Not needed.', '      do: delete from customer'],
            '20260303-0900-b': ['retired: Replaced.', 'parts:', '  - r:', '      do: delete from customer'],
        });
        const lines = script.split('\n');
        const comments = lines.map((line, index) => [line, lines[index - 1]]).filter(([line]) => /^-- (snippet|part) /.test(line));

        expect(comments.map(([line]) => line)).toEqual(['-- snippet 20260302-0900-a', '-- part p', '-- part q', '-- snippet 20260303-0900-b']);
        // Before them stands the end of the statement before, or the line that names what the statement belongs to.
        expect(comments.map(([, before]) => before.replace(/".*"/, '"…"'))).toEqual([';', '-- @migace label="…"', ';', ';']);
    });
});

// M5.6-AC-06
describe('A script with descriptions', () => {
    test('runs as the same script without them: the same notices and the same ledger', async () => {
        const script = await scriptWith(DESCRIBED);
        expect(withoutDescriptions(script)).not.toBe(script);

        await bookshop();
        const described = { notices: await run(script), ledger: await ledger() };
        await bookshop();
        const plain = { notices: await run(withoutDescriptions(script)), ledger: await ledger() };

        expect(described).toEqual(plain);
        expect(described.notices).toContain('20260302-0900-a, part fill: done');
    });
});

// M5.6-AC-09
describe('The statement in the ledger', () => {
    test('is the statement only, without the comments of the script', async () => {
        await bookshop();
        await run(await scriptWith(DESCRIBED));

        expect((await rows('select part, sql from mig_part_run order by id')).map(row => [row.part, row.sql])).toEqual([
            ['add', 'alter table customer add column a integer'],
            ['fill', 'update customer set a = 1'],
        ]);
    });
});

// M5.6-AC-07
describe('A description that looks like a marker, or like the end of a comment', () => {
    const HOSTILE = ['@migace statement', '-- @migace finally', '*/ select 1; /*', '  -- indented, with dashes', 'Größe der Bestellung – 料金 ✓'];

    test('stays a comment: the script runs, and every text appears in it as written', async () => {
        const script = await scriptWith({ '20260302-0900-a': ['doc: |', ...HOSTILE.map(line => `  ${line}`), 'parts:',
            '  - add:', '      doc: |', ...HOSTILE.map(line => `        ${line}`), '      do: alter table customer add column a integer'] });

        for (const line of HOSTILE) {
            expect(script.split('\n').filter(each => each === `--   ${line}`)).toHaveLength(2);
        }
        await bookshop();
        expect(await run(script)).toEqual(['20260302-0900-a, part add: done', 'Done: 1 step ran.']);
    });

    test('a line break in Windows form, or a carriage return alone, starts a comment line of its own', async () => {
        const plan = await planOf(projectWith({ '20260302-0900-a': ['parts:', '  - add:', '      do: alter table customer add column a integer'] }));
        plan.snippets[0].doc = 'First line.\r\ndrop table customer;\rStill a comment.';
        plan.snippets[0].parts[0].doc = 'One.\r\nTwo.';
        const script = writeScript(plan);

        expect(script).not.toContain('\r');
        expect(script).toContain('-- snippet 20260302-0900-a\n--   First line.\n--   drop table customer;\n--   Still a comment.\n');
        expect(script).toContain('-- part add\n--   One.\n--   Two.\n');
        // Sent as SQL, the second line would drop the table, and the part would fail.
        await bookshop();
        expect(await run(script)).toEqual(['20260302-0900-a, part add: done', 'Done: 1 step ran.']);
    });
});

// M5.6-AC-08
describe('The descriptions of the same project', () => {
    test('give the same script byte for byte, whatever the line endings of the snippet files', async () => {
        const unix = projectWith(DESCRIBED);
        const windows = projectWith(DESCRIBED);
        const file = path.join(windows, '20260302-0900-a.migql.yaml');
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\n/g, '\r\n'));

        expect(await scriptOf(windows)).toBe(await scriptOf(unix));
    });
});

// M5.6-AC-10
describe('The notice of a failed part', () => {
    test('has, after the message of PostgreSQL, a line "About this part:" and the doc of the part', async () => {
        await bookshop();

        const { notices } = await runFailing(await scriptWith({ '20260302-0900-a': ['doc: Not repeated.', 'parts:',
            '  - fill:', '      doc: |', '        Fills the column a.', '        Reads the whole table.', '      do: update customer set no_such_column = 1'] }));

        expect(notices).toContain('20260302-0900-a, part fill: FAILED: column "no_such_column" of relation "customer" does not exist\n' +
            `About this part:\nFills the column a.\nReads the whole table.\n${UPDATE}`);
    });

    // M6.5-AC-25
    test('of a part without doc has the text for administrators of its construct alone', async () => {
        await bookshop();

        const { notices } = await runFailing(await scriptWith({ '20260302-0900-a': ['parts:', '  - fill:', '      do: update customer set no_such_column = 1'] }));

        expect(notices).toContain(`20260302-0900-a, part fill: FAILED: column "no_such_column" of relation "customer" does not exist\nAbout this part:\n${UPDATE}`);
    });

    test('of a native part without doc is the message alone, also after a part with doc', async () => {
        await bookshop();

        const { notices } = await runFailing(await scriptWith({ '20260302-0900-a': ['parts:',
            '  - add:', '      doc: Adds a.', '      do: alter table customer add column a integer',
            '  - fill:', '      native:', '        postgresql: update customer set no_such_column = 1'] }));

        expect(notices).toContain('20260302-0900-a, part fill: FAILED: column "no_such_column" of relation "customer" does not exist');
    });
});
