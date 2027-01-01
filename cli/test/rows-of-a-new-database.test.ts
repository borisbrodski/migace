import { describe, expect, test } from 'vitest';
import type { Plan } from '@openbrod/migace-core';
import { fixedInserts, missingRowsText } from '../src/rows-of-a-new-database.js';

const plan = (...parts: Array<[snippet: string, part: string, ...sql: string[]]>): Plan => ({
    ledgerPrefix: 'mig_', install: [], objects: [], extensions: [], findings: [],
    snippets: parts.map(([name, part, ...sql], index) => ({ uid: `UID${index}`, name, slug: name, writes: [],
        parts: [{ name: part, checksum: 'v1:x', verifyBefore: [], verifyAfter: [], steps: sql.map(each => ({ sql: each, outsideTransaction: false })) }] })),
});

// M7.39-AC-12: a part inserts the rows of a new table, the author forgets schema/, and the upgraded database has rows that a new one lacks.
describe('The parts that insert rows with fixed values', () => {
    test('are those whose statement is an insert with values, each with its table, as written or in quotes', () => {
        expect(fixedInserts(plan(
            ['20260518-1000-order-status', 'add-statuses', "insert into order_status (id, code, label) values\n    (1, 'OPEN', 'Open'),\n    (2, 'PAID', 'Paid')"],
            ['20260601-0900-genre', 'add-genres', `INSERT INTO "Genre Of A Book" (id) VALUES (1)`],
        ))).toEqual([
            { table: 'order_status', snippet: '20260518-1000-order-status', part: 'add-statuses' },
            { table: 'Genre Of A Book', snippet: '20260601-0900-genre', part: 'add-genres' },
        ]);
    });

    test('are not those that copy rows from a query, change rows, or do something else; and a table is named once, with its first part', () => {
        expect(fixedInserts(plan(
            ['a', 'copy', 'insert into shipment (order_id) select id from orders'],
            ['a', 'change', "update order_status set label = 'x' where id = 1"],
            ['a', 'table', 'create table genre (id bigint primary key)'],
            ['b', 'first', 'insert into genre (id) values (1)'],
            ['c', 'second', 'insert into genre (id) values (2)'],
        ))).toEqual([{ table: 'genre', snippet: 'b', part: 'first' }]);
    });
});

describe('What mig test says of such a table that a new database has without rows', () => {
    test('names the table, the part, what differs between the two databases, the way out and the page', () => {
        expect(missingRowsText({ table: 'genre', snippet: '20260601-0900-genre', part: 'add-genres' }, 'schema')).toBe(
            'warning: 20260601-0900-genre, part add-genres inserts rows into genre, and a database that is installed new has no row there: schema/ makes the table and not its rows. '
            + 'An installation that is upgraded has the rows, and a new one does not. Write the same insert into a file of schema/, behind the table. '
            + 'See https://migace.openbrod.org/docs/first-run/#rows-a-new-database-needs');
    });
});
