import { afterEach, describe, expect, test } from 'vitest';
import type { Database } from '@openbrod/migace-core';
import { PGLITE, readNames, readObjects } from '../src/index.js';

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

// M8.5-AC-05, M8.5-AC-06
describe('What a schema has besides its tables and columns, read from a database', () => {
    const SHOP = `
        create table customer (id bigint primary key, name varchar(100) not null, email varchar(255) constraint uq_customer_email unique, level varchar(10) not null default 'NEW');
        create table orders (id bigint generated always as identity primary key, customer_id bigint not null constraint fk_orders_customer references customer,
            total_cents bigint not null constraint ck_orders_total check (total_cents >= 0), doubled bigint generated always as (total_cents * 2) stored not null, note text);
        create index ix_orders_customer on orders (customer_id);
        create sequence invoice_number;
        create view v_orders as select id from orders;
        create table mig_meta (key text primary key, value text not null);
        create index mig_ix on mig_meta (value);
    `;

    test('the constraints of each table by their names, the indexes with their tables, and the sequences; nothing of the ledger', async () => {
        const objects = await readObjects(await databaseWith(SHOP), 'public', 'mig_');

        expect([...objects.constraints]).toEqual([
            ['customer', ['customer_pkey', 'uq_customer_email']],
            ['orders', ['ck_orders_total', 'fk_orders_customer', 'orders_pkey']],
        ]);
        expect([...objects.indexes]).toEqual([['customer_pkey', 'customer'], ['ix_orders_customer', 'orders'], ['orders_pkey', 'orders'], ['uq_customer_email', 'customer']]);
        // The sequence behind an identity column belongs to its column: no statement names it.
        expect(objects.sequences).toEqual(['invoice_number']);
    });

    test('the columns of each table that a row must give: mandatory, without a default, not an identity and not computed', async () => {
        const objects = await readObjects(await databaseWith(SHOP), 'public', 'mig_');

        expect([...objects.mandatory]).toEqual([['customer', ['id', 'name']], ['orders', ['customer_id', 'total_cents']]]);
    });

    test('an empty schema has none of them', async () => {
        const objects = await readObjects(await databaseWith('select 1'), 'public', 'mig_');

        expect([[...objects.constraints], [...objects.indexes], objects.sequences, [...objects.mandatory]]).toEqual([[], [], [], []]);
    });
});
