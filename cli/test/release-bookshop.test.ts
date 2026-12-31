import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import { PGLITE } from '@openbrod/migace-postgresql';
import { COMMANDS } from '../src/main.js';
import { releaseCommand } from '../src/release-command.js';
import { BOOKSHOP, bookshopCopy, mig } from './support.js';

const MIGRATIONS = fs.readdirSync(path.join(BOOKSHOP, 'migrations')).sort();
const file = (slug: string) => MIGRATIONS.find(name => name.endsWith(`-${slug}.migql.yaml`))!;
const STATUS = file('order-status');
const REASON = 'Status values were matched exactly; now case and spaces are ignored';
const VIEWS = 'schema/110-views.sql';
const FUNCTIONS = 'schema/120-functions.sql';
const bookshop = (name: string) => fs.readFileSync(path.join(BOOKSHOP, name), 'utf8');

/**
 * The functions of the bookshop as every release so far shipped them. The trigger that keeps the total of an order
 * ran refresh_order_total(), which multiplied a quantity and a price as integers (M7.28-AC-07). The corrected
 * function has another name, and is in schema/ and in no release yet, like the snippet customer-email.
 */
function releasedFunctions(): string {
    const today = bookshop(FUNCTIONS);
    const corrected = today.indexOf('-- The correction, under a new name');
    const trigger = today.indexOf('create trigger trg_order_item_total');
    expect([today.indexOf('create function refresh_order_total()') >= 0, corrected >= 0, trigger > corrected]).toEqual([true, true, true]);
    // Without the comment that says why the function is still there, without the corrected function, and with the trigger on the function of then.
    const released = today.slice(today.indexOf('create function refresh_order_total()'), corrected) + today.slice(trigger).replace('execute function sum_order_total()', 'execute function refresh_order_total()');
    expect(released).not.toContain('sum_order_total');
    return released;
}

/**
 * The views and functions that the bookshop had up to 1.1.1, which are those of its baseline 1.0.0: the totals of the
 * orders without the day of the last order, no view of the best customers, and no procedure that cancels open orders,
 * since the table of the statuses came with 1.2.0.
 */
function objectsBefore(): Record<string, string> {
    const views = bookshop(VIEWS);
    const functions = releasedFunctions();
    const before = {
        [VIEWS]: views.slice(0, views.indexOf('-- Built on v_order_totals')).replace('sum(o.total_cents) as total_cents,\n         max(o.created_at)  as last_order_at\n', 'sum(o.total_cents) as total_cents\n').trimEnd() + '\n',
        [FUNCTIONS]: functions.slice(0, functions.indexOf('-- Called by a nightly job')).trimEnd() + '\n',
    };
    expect(before[VIEWS]).not.toContain('last_order_at');
    expect(before[VIEWS].match(/create view/g)).toHaveLength(1);
    expect(before[FUNCTIONS]).toContain('create trigger');
    expect(before[FUNCTIONS]).not.toContain('create procedure');
    return before;
}

/**
 * The history of the bookshop, as the website tells it, made again with `mig release`:
 * 1.1.0, the hotfix 1.1.1 on the 1.1 line, 1.2.0 on the main line, and 1.2.1 after the merge of the 1.1 line,
 * which corrects the released snippet order-status. The snippet customer-email is not released yet.
 * The views and functions of today came with 1.2.0.
 */
async function history(): Promise<string> {
    const folder = bookshopCopy();
    const migrations = path.join(folder, 'migrations');
    const releases = path.join(folder, 'releases');
    fs.rmSync(releases, { recursive: true, force: true });
    for (const name of MIGRATIONS) {
        fs.rmSync(path.join(migrations, name));
    }
    const add = (...slugs: string[]) => slugs.forEach(slug => fs.copyFileSync(path.join(BOOKSHOP, 'migrations', file(slug)), path.join(migrations, file(slug))));
    const release = async (version: string, day: Date) => {
        const run = await mig(['release', version], { cwd: folder, commands: [releaseCommand(PGLITE, { now: () => day }), ...COMMANDS.filter(each => each.name !== 'release')] });
        expect(run.stderr).not.toMatch(/: error: |release/);
        expect(run.code).toBe(0);
        return run.stdout;
    };

    const objects = (files: Record<string, string>) => Object.entries(files).forEach(([name, text]) => fs.writeFileSync(path.join(folder, name), text));

    objects(objectsBefore());
    add('customer-loyalty', 'review-table');
    await release('1.1.0', new Date(2026, 2, 20));

    // The 1.1 line: the index is cherry-picked and released as 1.1.1.
    add('orders-customer-index');
    await release('1.1.1', new Date(2026, 3, 2));
    const hotfix = fs.readFileSync(path.join(releases, '1.1.1.yaml'));
    fs.rmSync(path.join(releases, '1.1.1.yaml'));

    // The main line does not know 1.1.1 yet. Its order-status compares the status exactly, which is the mistake.
    objects({ [VIEWS]: bookshop(VIEWS), [FUNCTIONS]: releasedFunctions() });
    add('order-status', 'orders-ship-by', 'book-price-check', 'book-title-search', 'order-total-bigint');
    const corrected = fs.readFileSync(path.join(migrations, STATUS), 'utf8');
    expect(corrected).toContain('where s.code = upper(trim(o.status)))');
    fs.writeFileSync(path.join(migrations, STATUS), corrected.replace('where s.code = upper(trim(o.status)))', 'where s.code = o.status)'));
    await release('1.2.0', new Date(2026, 5, 17));

    // The 1.1 line is merged back. The mistake is corrected with its reason, and a repair snippet is added.
    fs.writeFileSync(path.join(releases, '1.1.1.yaml'), hotfix);
    fs.writeFileSync(path.join(migrations, STATUS), corrected.replace(/^(uid: .*\n)/m, `$1changed: ${REASON}\n`));
    add('repair-order-status');
    const last = await release('1.2.1', new Date(2026, 5, 25));
    expect(last.replace(/^ {2}fingerprint \S+\n/m, '')).toBe([
        'wrote releases/1.2.1.yaml',
        '  builds on 1.1.1 and 1.2.0',
        '  1 new snippet',
        '    20260622-0900-repair-order-status, 1 part',
        '  1 changed snippet',
        '    20260518-1000-order-status, 7 parts',
        `      reason: ${REASON}`,
        `  removed "changed:" from migrations/${STATUS}`,
        '',
    ].join('\n'));

    add('customer-email');
    return folder;
}

// M7.1-AC-27, M7.1-AC-28
describe('The release files of the bookshop', () => {
    test('are what mig release writes for the history of the bookshop, and the snippets are left as the bookshop has them', async () => {
        const folder = await history();
        const made = fs.readdirSync(path.join(folder, 'releases')).sort();

        if (process.env.GENERATOR_TEST === 'generate') {
            fs.rmSync(path.join(BOOKSHOP, 'releases'), { recursive: true, force: true });
            fs.cpSync(path.join(folder, 'releases'), path.join(BOOKSHOP, 'releases'), { recursive: true });
        }

        expect(made).toEqual(['1.1.0.yaml', '1.1.1.yaml', '1.2.0.yaml', '1.2.1.yaml']);
        expect(fs.readdirSync(path.join(BOOKSHOP, 'releases')).sort()).toEqual(made);
        for (const name of made) {
            expect(fs.readFileSync(path.join(BOOKSHOP, 'releases', name), 'utf8'), name).toBe(fs.readFileSync(path.join(folder, 'releases', name), 'utf8'));
        }
        for (const name of MIGRATIONS) {
            expect(fs.readFileSync(path.join(folder, 'migrations', name), 'utf8'), name).toBe(fs.readFileSync(path.join(BOOKSHOP, 'migrations', name), 'utf8'));
        }
    });

    // M7.1-AC-04: two release lines list the cherry-picked snippet, each in its own file, and agree
    test('list the cherry-picked index in 1.1.1 and in 1.2.0, and 1.2.1 builds on both', () => {
        const read = (name: string) => fs.readFileSync(path.join(BOOKSHOP, 'releases', name), 'utf8');
        const index = /^ {2}01JFM8W1Y3A5C7E9G1J3L5N7Q9: .*$/m;

        expect(index.exec(read('1.1.1.yaml'))![0]).toBe(index.exec(read('1.2.0.yaml'))![0]);
        expect(read('1.2.1.yaml')).toContain('\nbased-on: [ 1.1.1, 1.2.0 ]\n');
        expect(read('1.2.1.yaml')).not.toMatch(index);
        expect(read('1.2.1.yaml')).toContain(`\n    reason: ${REASON}\n`);
    });

    test('guard the bookshop: mig compile has no finding, and a new release would list the one snippet that is not released', async () => {
        const folder = bookshopCopy();

        const compiled = await mig(['compile'], { cwd: folder });
        expect(compiled.stderr).not.toMatch(/: error: |release/);
        expect(compiled.code).toBe(0);
        const dry = await mig(['release', '1.3.0', '--dry-run'], { cwd: folder });

        expect(dry.stdout.replace(/^ {2}fingerprint \S+\n/m, '')).toBe('would write releases/1.3.0.yaml\n  builds on 1.2.1\n  1 new snippet\n    20260907-1000-customer-email, 1 part\nNothing was written.\n');
    });
});
