import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, test } from 'vitest';
import { bookshopCopy, mig } from './support.js';

const TABLES = 'schema/101-generated.sql';
const SNIPPET = 'migrations/20270111-0900-stock.migql.yaml';

/** The bookshop with rolling upgrades from 1.2.1, and a check of the stock of a book that comes in the phase finish. */
function withALaterCheck(...before: string[]): string {
    const folder = bookshopCopy();
    fs.appendFileSync(path.join(folder, 'migace.yaml'), 'ha:\n  enabled: true\n  baseline: 1.2.1\n');
    for (const release of ['1.1.0', '1.1.1', '1.2.0', '1.2.1']) {
        const file = path.join(folder, `releases/${release}.yaml`);
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^based-on:/m, 'ha-relevant: true\nbased-on:'));
    }
    const tables = path.join(folder, TABLES);
    const text = fs.readFileSync(tables, 'utf8');
    expect(text).toContain('  constraint ck_book_price check (price_cents >= 0)');
    fs.writeFileSync(tables, text.replace('  constraint ck_book_price check (price_cents >= 0)', '  constraint ck_book_price check (price_cents >= 0),\n  constraint ck_book_stock check (stock >= 0)'));
    fs.writeFileSync(path.join(folder, SNIPPET), ['migration: 20270111-0900-stock', 'uid: 01LATERCHECK00000000000001', 'parts:', ...before,
        '  - stock-not-negative:', '      phase: finish', '      do: alter table book add constraint ck_book_stock check (stock >= 0)', ''].join('\n'));
    return folder;
}

const run = (folder: string) => mig(['test'], { cwd: folder, env: { NO_COLOR: '1' } });
const walks = (stdout: string) => stdout.split('\n').filter(line => line.startsWith('ha ')).map(line => line.replace(/ in \d+\.\d s/, '').replace(/ +(ok|FAILED)$/, ': $1'));

// M7.39-AC-10: the rows of the tests have no stock below zero, so the phase finish of a proof passed, and that of a shop
// in which the older version had booked a return in the meantime stopped at the check.
test('a check of the phase finish that a row of the older version breaks fails the walk: the proof writes such a row between the phases and says the way', async () => {
    const proven = await run(withALaterCheck());

    expect(proven.code, proven.stdout + proven.stderr).toBe(1);
    expect(walks(proven.stdout).filter(line => line.endsWith('FAILED'))).toEqual(['ha 1.2.1   finish: stopped: FAILED']);
    const said = proven.stdout.split('\n');
    const at = said.findIndex(line => line.includes('The proof wrote a row into book between the phases'));
    expect(said.slice(at, at + 3)).toEqual([
        '  The proof wrote a row into book between the phases, as an application of the release 1.2.1 writes them: stock = -1.',
        '  The release 1.2.1 allows that, and the check ck_book_stock refuses it. Such rows are there at an installation when the phase finish begins.',
        '  Convert them once more in the phase finish, in a part before the one that adds the check.',
    ]);
}, 600_000);

test('with the rows converted in the phase finish before the check, the walk is proven', async () => {
    const proven = await run(withALaterCheck('  - stock-of-returns:', '      phase: finish', '      do: update book set stock = 0 where stock < 0'));

    expect(walks(proven.stdout).filter(line => line.includes('proven from')), proven.stdout).toEqual(['ha 1.2.1   proven from 1.2.1: ok']);
    expect(proven.stdout).not.toContain('The proof wrote a row into book');
    expect(proven.code, proven.stderr).toBe(0);
}, 600_000);
