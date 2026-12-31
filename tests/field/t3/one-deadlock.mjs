// one-deadlock.mjs — one transaction of the application changes two customers while start fills a column in portions: who is the victim?
//
//   RELEASES=<tree>/releases node one-deadlock.mjs
//
// The application changes the customer 1000 and later the customer 1. The data part "fill" of 2.2.0 locks the customers
// from the first to the last and comes to the customer 1000 in between. PostgreSQL ends the session that has waited for a second (deadlock_timeout)
// when the circle is closed: the migration when the application comes back early, the application when it comes back late.
import pg from 'pg';
import { Server, migrate } from '../search/play.mjs';
import { config, said } from '../tree/checks.mjs';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const server = new Server(Number(process.env.POSTGRESQL ?? 18), `one-${process.pid}`);
await server.up();
try {
    for (const [name, pause] of [['the application comes back after 0.3 s', 300], ['the application comes back after 1.5 s', 1500]]) {
        const database = `shop${pause}`;
        await server.sql('postgres', `create database ${database}`);
        await migrate(server, database, { upgrade: '2.1.0', install: true });
        await server.sql(database, "insert into customer (id, name, created_at, loyalty_level) select i, 'customer ' || i, now(), 'GOLD' from generate_series(1, 1000) i");
        const shop = new pg.Client(config(server, database));
        await shop.connect();
        await shop.query('begin');
        await shop.query("update customer set loyalty_level = 'SILVER' where id = 1000");
        const start = migrate(server, database, { upgrade: '2.2.0', phase: 'start' });
        for (;;) { // until the part waits for the row
            const [{ n }] = (await server.json(database, "select count(*)::int as n from pg_stat_activity where application_name like 'migace-%' and wait_event_type = 'Lock' and wait_event = 'transactionid'"));
            if (n > 0) { break; }
            await wait(20);
        }
        await wait(pause);
        let application = 'committed';
        try { await shop.query("update customer set loyalty_level = 'SILVER' where id = 1"); await shop.query('commit'); } catch (error) { application = `${error.code} ${error.message}`; await shop.query('rollback'); }
        await shop.end();
        const run = await start;
        console.log(`PostgreSQL ${server.version}, ${name}:\n  application: ${application}\n  start: code ${run.code}: ${said(run.out).split('\n').filter(line => /FAILED|^Done|^Stopped/.test(line)).join(' / ').slice(0, 400)}`);
        console.log(`  the same start again: code ${(await migrate(server, database, { upgrade: '2.2.0', phase: 'start' })).code}`);
    }
} finally { await server.down(); }
