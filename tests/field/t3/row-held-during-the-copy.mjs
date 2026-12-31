// row-held-during-the-copy.mjs — a transaction holds one row for some seconds while start changes the table in portions.
//
//   RELEASES=<tree>/releases node row-held-during-the-copy.mjs [seconds]      default 8; the limits of the run are the default ones
//
// The transaction begins when the first rows are changed, so it is not open yet when the part begins.
// Once at the copy of a renamed column (book.author, 2.0.0) and once at a data part with batch (customer.notes, 2.2.0).
import pg from 'pg';
import { Server, ledger, migrate } from '../search/play.mjs';
import { config, said } from '../tree/checks.mjs';

const seconds = Number(process.argv[2] ?? 8), wait = ms => new Promise(resolve => setTimeout(resolve, ms)), ROWS = 400_000;
const CASES = [
    { name: 'the copy of a rename', from: '1.1.0', to: '2.0.0', table: 'book', begun: "select exists (select 1 from pg_attribute where attrelid = 'book'::regclass and attname = 'written_by') and (select (xpath('/row/n/text()', query_to_xml('select count(*) as n from (select 1 from book where written_by is not null limit 1) x', false, true, '')))[1]::text = '1') as yes",
        fill: `insert into book (id, title, author, price_cents, stock) select i, 'book ' || i, 'author ' || i, 100, 5 from generate_series(1, ${ROWS}) i` },
    { name: 'a data part with batch', from: '2.1.0', to: '2.2.0', table: 'customer', begun: "select exists (select 1 from mig_part_run where part = 'fill' and state = 'started') as yes",
        fill: `insert into customer (id, name, created_at, loyalty_level) select i, 'customer ' || i, now(), 'GOLD' from generate_series(1, ${ROWS}) i` },
];
const server = new Server(Number(process.env.POSTGRESQL ?? 18), `row-${process.pid}`);
await server.up();
try {
    for (const one of CASES) {
        const database = `shop_${one.table}`;
        await server.sql('postgres', `create database ${database}`);
        await migrate(server, database, { upgrade: one.from, install: true });
        await server.sql(database, one.fill);
        const shop = new pg.Client(config(server, database)), watcher = new pg.Client(config(server, database));
        await shop.connect(); await watcher.connect();
        let over = false;
        const begun = Date.now(), start = migrate(server, database, { upgrade: one.to, phase: 'start' }).then(run => { over = true; return run; });
        while (!over && !(await watcher.query(one.begun).catch(() => ({ rows: [{}] }))).rows[0].yes) { await wait(5); }
        await shop.query('begin'); await shop.query(`select 1 from ${one.table} where id = ${ROWS} for update`);
        const held = Date.now();
        await Promise.race([wait(seconds * 1000), start]);
        const early = over; await shop.query('commit');
        const run = await start;
        await shop.end(); await watcher.end();
        const words = said(run.out).split('\n').filter(line => /FAILED|^ERROR|wait|lock|^Done|^Stopped/i.test(line) && !/ROW EXCLUSIVE/.test(line));
        console.log(`PostgreSQL ${server.version}, ${one.name}, a row held for ${seconds} s from ${held - begun} ms on: code ${run.code} after ${run.ms} ms${early ? ', while the row was still held' : ''}\n    ${words.slice(0, 5).join('\n    ').slice(0, 900)}`);
        const { runs } = await ledger(server, database);
        console.log(`    ledger: ${runs.at(-1).outcome}; the same start again: ${(await migrate(server, database, { upgrade: one.to, phase: 'start' })).code}`);
    }
} finally { await server.down(); }
