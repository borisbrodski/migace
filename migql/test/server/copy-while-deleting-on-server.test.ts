import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { describe, expect, test } from 'vitest';
import { useServer } from './support.js';

const { bookshop, connect } = useServer();

const PAGE = fs.readFileSync(fileURLToPath(new URL('../../../website/src/pages/docs/moving-columns.md', import.meta.url)), 'utf8');
/** The copy as the page *Moving columns* has it, which is the form that `mig make` proposes. */
const COPY = /^ {8}postgresql: (insert into shipment \(order_id, ship_by\) select id, ship_by from orders where ship_by is not null for key share)$/m.exec(PAGE)?.[1] ?? '';
const WITHOUT_THE_LOCK = COPY.replace(/ for key share$/, '');

/** A schema of its own with a hundred orders, each with a day, and the table that gets the days and refers to the orders. */
async function shop(database: string): Promise<pg.Client[]> {
    const sessions = [await connect(database), await connect(database), await connect(database)];
    await sessions[0].query(`
        create schema moving;
        create table moving.orders (id bigint primary key, ship_by date);
        create table moving.shipment (order_id bigint primary key references moving.orders, ship_by date);
        insert into moving.orders select n, date '2027-01-01' + n::integer from generate_series(1, 100) n`);
    for (const session of sessions) {
        await session.query('set search_path to moving');
    }
    return sessions;
}

/**
 * Runs the copy while another session deletes the order 50: the delete is made and not yet committed when the copy
 * starts, and is committed when the copy waits for that order. So the copy has read the order and finds it gone.
 */
async function copyWhileAnOrderIsDeleted(database: string, copy: string): Promise<{ failure?: string, shipments: number, ofTheDeleted: number }> {
    const [application, migration, watcher] = await shop(database);
    await application.query('begin');
    await application.query('delete from orders where id = 50');
    const copied = migration.query(copy).then(() => undefined, (error: Error) => error.message);
    while (Number((await watcher.query("select count(*) as waiting from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'")).rows[0].waiting) === 0) {
        await new Promise(done => setTimeout(done, 20));
    }
    await application.query('commit');
    const failure = await copied;
    const [{ shipments, deleted }] = (await watcher.query('select count(*)::integer as shipments, count(*) filter (where order_id = 50)::integer as deleted from shipment')).rows;
    return { ...(failure === undefined ? {} : { failure }), shipments, ofTheDeleted: deleted };
}

// M7.40-AC-08: found by the tester on 1 January 2027, on a server with 100,000 orders and five deletes a second.
describe('The copy of a moved column while the application deletes a row that the copy has read', () => {
    test('the page has the copy with the lock on the rows that it reads', () => {
        expect(COPY).toMatch(/ for key share$/);
    });

    test('without the lock it stops at the foreign key of the new table, with a message that reads like wrong data, and copies nothing', async () => {
        const result = await copyWhileAnOrderIsDeleted(await bookshop(), WITHOUT_THE_LOCK);

        expect(result.failure).toContain('violates foreign key constraint "shipment_order_id_fkey"');
        expect(result).toMatchObject({ shipments: 0 });
    });

    test('with the lock it goes through: every order that is there has its row, and the deleted one has none', async () => {
        expect(await copyWhileAnOrderIsDeleted(await bookshop(), COPY)).toEqual({ shipments: 99, ofTheDeleted: 0 });
    });
});
