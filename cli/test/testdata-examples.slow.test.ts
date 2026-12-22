import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, test } from 'vitest';
import type { DatabaseRow } from '@openbrod/migace-core';
import { statementsOf } from '@openbrod/migace-migql';
import { loadStatements, PGLITE } from '@openbrod/migace-postgresql';
import { unreleasedBookshop, mig, temporaryFolder } from './support.js';

const edit = (folder: string, file: string, change: (text: string) => string) =>
    fs.writeFileSync(path.join(folder, file), change(fs.readFileSync(path.join(folder, file), 'utf8')));

/** Runs mig test on the copy and asks the migrated baseline 1.0.0. */
async function proven(folder: string, ...queries: string[]): Promise<{ code: number, stdout: string, answers: DatabaseRow[][] }> {
    const dumps = temporaryFolder();
    const { code, stdout } = await mig(['test', '--dump', dumps], { cwd: folder });
    const database = await PGLITE.create();
    try {
        await loadStatements(database, statementsOf(fs.readFileSync(path.join(dumps, '1.0.0.sql'), 'utf8')).map(each => ({ ...each, file: '1.0.0.sql' })));
        const answers: DatabaseRow[][] = [];
        for (const query of queries) {
            answers.push(await database.query(query));
        }
        return { code, stdout, answers };
    } finally {
        await database.close();
    }
}

/** The status of the test row 'shipped ' of testdata-before: the rows of the baseline have small keys, test rows large ones. */
const TEST_ROW_STATUS = "select o.status, s.code from public.orders o join public.order_status s on s.id = o.status_id where o.status = 'shipped ' and o.id > 1000";

/** The bookshop as at release 1.2.0: without the repair, which the page describes as the next step. */
function releaseOneTwo(): string {
    const folder = unreleasedBookshop();
    fs.rmSync(path.join(folder, 'migrations/20260622-0900-repair-order-status.migql.yaml'));
    return folder;
}

// M5.3-AC-31
describe('The examples of the page Test data, on the bookshop', () => {
    test('the two rows of review: one with every column, one with the mandatory columns only', async () => {
        const { code, answers } = await proven(unreleasedBookshop(), 'select stars, review_text from public.review order by stars');

        expect(code).toBe(0);
        expect(answers[0]).toEqual([{ stars: 1, review_text: null }, { stars: 5, review_text: 'Could not put it down.' }]);
    });

    test('the chain of maria, first_order and the order item', async () => {
        const folder = unreleasedBookshop();
        fs.writeFileSync(path.join(folder, 'migrations/20261101-0900-loyal-customers.migql.yaml'), [
            'migration: 20261101-0900-loyal-customers', 'uid: 01JG0000000000000000000096', 'parts:', '  - gold:', "      do: update customer set loyalty_level = 'GOLD' where id = 0",
            '', 'testdata:',
            '  - table: customer', '    as: maria', '    fill: all', "    row: { name: 'Maria Example', loyalty_level: 'GOLD' }",
            '  - table: orders', '    as: first_order', '    fill: all', "    row: { customer_id: maria.id, status: 'SHIPPED' }",
            '  - table: order_item', '    fill: all', '    row: { order_id: first_order.id, quantity: 2 }', '',
        ].join('\n'));

        const { code, answers } = await proven(folder,
            "select c.name, o.status, i.quantity from public.order_item i join public.orders o on o.id = i.order_id join public.customer c on c.id = o.customer_id where c.name = 'Maria Example'");

        expect(code).toBe(0);
        expect(answers[0]).toEqual([{ name: 'Maria Example', status: 'SHIPPED', quantity: 2 }]);
    });

    test('the two rows of testdata-before with untidy status values', async () => {
        const folder = unreleasedBookshop();
        edit(folder, 'migrations/20260518-1000-order-status.migql.yaml', text => text.replace("row: { status: 'no idea' }", "row: { status: 'Paid' }"));

        const { code, answers } = await proven(folder, "select o.status, s.code from public.orders o join public.order_status s on s.id = o.status_id where o.status in ('shipped ', 'Paid') order by o.status");

        expect(code).toBe(0);
        expect(answers[0]).toEqual(expect.arrayContaining([{ status: 'Paid', code: 'PAID' }, { status: 'shipped ', code: 'SHIPPED' }]));
    });
});

// M5.3-AC-09
describe('A second run and an install', () => {
    test('insert no test row', async () => {
        const dumps = temporaryFolder();
        await mig(['test', '--dump', dumps], { cwd: unreleasedBookshop() });
        const count = async (dump: string) => {
            const database = await PGLITE.create();
            try {
                await loadStatements(database, statementsOf(fs.readFileSync(path.join(dumps, dump), 'utf8')).map(each => ({ ...each, file: dump })));
                return (await database.query('select count(*)::integer as rows from public.review'))[0].rows;
            } finally {
                await database.close();
            }
        };

        expect(await count('1.0.0.sql')).toBe(2);
        expect(await count('install.sql')).toBe(0);
    });
});

// M5.3-AC-32
describe('The story of the page Fixing mistakes', () => {
    const wrong = (text: string) => text.replace(/where s\.code = upper\(trim\(o\.status\)\)\)/, 'where s.code = o.status)');
    const checked = (text: string) => text.replace("      expect-rows: { at-least: 0, at-most: 1000 }\n      verify-after:\n",
        "      expect-rows: { at-least: 0, at-most: 1000 }\n      verify-after:\n        - none: orders.status_id = 5 and upper(trim(orders.status)) in ('OPEN', 'PAID', 'SHIPPED', 'CANCELLED')\n");

    test('with the wrong form, the row \'shipped \' of testdata-before ends as UNKNOWN and the proof passes: the mistake is silent', async () => {
        const folder = releaseOneTwo();
        edit(folder, 'migrations/20260518-1000-order-status.migql.yaml', wrong);

        const { code, answers } = await proven(folder, TEST_ROW_STATUS);

        expect(code).toBe(0);
        expect(answers[0]).toEqual([{ status: 'shipped ', code: 'UNKNOWN' }]);
    });

    test('with a verify-after, the proof fails for the wrong form and passes for the corrected one', async () => {
        const wrongForm = releaseOneTwo();
        edit(wrongForm, 'migrations/20260518-1000-order-status.migql.yaml', text => checked(wrong(text)));
        const corrected = releaseOneTwo();
        edit(corrected, 'migrations/20260518-1000-order-status.migql.yaml', checked);

        const failing = await mig(['test'], { cwd: wrongForm });
        const passing = await mig(['test'], { cwd: corrected });

        expect(failing.code).toBe(1);
        expect(failing.stdout).toContain('verify-after is not true: none: orders.status_id = 5 and upper(trim(orders.status))');
        expect(passing.code).toBe(0);
    });
});

// M5.3-AC-33
describe('A broken copy of the bookshop without the entry fill: all of review', () => {
    test('fails with the report of the coverage rule', async () => {
        const folder = unreleasedBookshop();
        edit(folder, 'migrations/20260309-1400-review-table.migql.yaml', text => text.replace(/ {2}- table: review\n {4}fill: all\n {4}row: \{[^}]*\}\n/, ''));

        const { code, stdout } = await mig(['test'], { cwd: folder });

        expect(code).toBe(1);
        expect(stdout).toContain([
            '  ✗ review has no row with a value in every column',
            '    missing: review_text',
            '    Add a testdata entry with "fill: all" to 20260309-1400-review-table.',
        ].join('\n'));
    });
});
