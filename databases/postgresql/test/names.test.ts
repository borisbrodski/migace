import { afterEach, describe, expect, test } from 'vitest';
import type { Database } from '@openbrod/migace-core';
import { PGLITE, readNames } from '../src/index.js';

const databases: Database[] = [];
afterEach(async () => {
    await Promise.all(databases.splice(0).map(database => database.close()));
});

async function databaseWith(sql: string): Promise<Database> {
    const database = await PGLITE.create();
    databases.push(database);
    await database.send(sql);
    return database;
}

// M8.2-AC-03, M8.2-AC-04
describe('The names of a schema, read from a database', () => {
    test('are its tables with their columns in the order of the table, each with the type as an author writes it', async () => {
        const database = await databaseWith(`
            create table orders (id bigint primary key, total_cents bigint not null, note varchar(200), price numeric(12,2), ship_by date, placed_at timestamp(3) with time zone);
            create table "Customer" (id bigint primary key, "Full Name" text);
        `);

        const names = await readNames(database, 'public', 'mig_');

        expect([...names.keys()]).toEqual(['Customer', 'orders']);
        expect([...names.get('orders')!]).toEqual([
            ['id', 'bigint'], ['total_cents', 'bigint'], ['note', 'character varying(200)'], ['price', 'numeric(12,2)'], ['ship_by', 'date'], ['placed_at', 'timestamp(3) with time zone'],
        ]);
        expect([...names.get('Customer')!]).toEqual([['id', 'bigint'], ['Full Name', 'text']]);
    });

    test('a view and a materialized view are there with their columns: a statement can read them', async () => {
        const database = await databaseWith(`
            create table orders (id bigint primary key, total_cents bigint not null);
            create view v_totals as select id, total_cents * 2 as doubled from orders;
            create materialized view m_totals as select count(*) as orders from orders;
        `);

        const names = await readNames(database, 'public', 'mig_');

        expect([...names.get('v_totals')!]).toEqual([['id', 'bigint'], ['doubled', 'bigint']]);
        expect([...names.get('m_totals')!]).toEqual([['orders', 'bigint']]);
    });

    test('the tables of the ledger, a column that was dropped, and the tables of another schema are left out', async () => {
        const database = await databaseWith(`
            create table orders (id bigint primary key, note text, old_note text);
            alter table orders drop column old_note;
            create table mig_meta (key text primary key, value text);
            create table migration_notes (id bigint);
            create schema archive;
            create table archive.orders_2020 (id bigint);
        `);

        const names = await readNames(database, 'public', 'mig_');

        expect([...names.keys()]).toEqual(['migration_notes', 'orders']);
        expect([...names.get('orders')!.keys()]).toEqual(['id', 'note']);
        expect([...(await readNames(database, 'archive', 'mig_')).keys()]).toEqual(['orders_2020']);
    });

    test('a table without a column, and a schema without a table', async () => {
        const database = await databaseWith('create table empty_one ()');

        expect([...(await readNames(database, 'public', 'mig_'))]).toEqual([['empty_one', new Map()]]);
        expect((await readNames(database, 'nowhere', 'mig_')).size).toBe(0);
    });
});
