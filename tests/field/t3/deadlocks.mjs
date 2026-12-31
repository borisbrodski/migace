// deadlocks.mjs — an application whose transactions change several rows, while a phase start copies or fills the same table in portions.
//
//   RELEASES=<tree>/releases node deadlocks.mjs <from> <to> <table> <ascending|cart> [rows] [sessions]
//   PAUSE_MS=<n>   each session rests so long after a transaction; default 0
//   LOCK_TIMEOUT=<limit>   the parameter lock_timeout of the script, such as 300ms
//
// First a control of the same length without a migration, then start and finish under the same load. "ascending" changes
// the rows of a transaction in the order of their ids, "cart" in the order in which somebody put them into a cart.
// Each statement changes a column that both releases have. Prints one line of JSON.
import pg from 'pg';
import { Server, migrate } from '../search/play.mjs';
import { config, said } from '../tree/checks.mjs';

const [from, to, table, order, rowsText = '200000', sessionsText = '8'] = process.argv.slice(2);
const rows = Number(rowsText), sessions = Number(sessionsText), ROWS_OF_A_TRANSACTION = 3, PAUSE = Number(process.env.PAUSE_MS ?? 0);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const FILL = {
    book: `insert into book (id, title, author, price_cents, stock) select i, 'book ' || i, 'author ' || i, 100, 5 from generate_series(1, ${rows}) i`,
    customer: `insert into customer (id, name, email, created_at, loyalty_level) select i, 'customer ' || i, 'c' || i || '@example.org', now(), 'GOLD' from generate_series(1, ${rows}) i`,
};
const CHANGE = { book: 'update book set stock = stock + 1 where id = $1', customer: "update customer set loyalty_level = 'SILVER' where id = $1" };

const server = new Server(Number(process.env.POSTGRESQL ?? 18), `deadlocks-${process.pid}`);
await server.up();
try {
    const database = 'shop';
    await server.sql('postgres', `create database ${database}`);
    const install = await migrate(server, database, { upgrade: from, install: true });
    if (install.code !== 0) { throw new Error(install.out); }
    await server.sql(database, `${FILL[table]}; analyze ${table}`);
    let moment = 'control', over = false;
    const count = {};
    const note = (what, ms) => { count[moment] ??= { transactions: 0, longest: 0, errors: {} }; const one = count[moment]; one.transactions++; one.longest = Math.max(one.longest, ms); if (what) { one.errors[what] = (one.errors[what] ?? 0) + 1; } };
    const session = async () => {
        const db = new pg.Client({ ...config(server, database), application_name: 'shop' });
        await db.connect();
        while (!over) {
            const ids = Array.from({ length: ROWS_OF_A_TRANSACTION }, () => 1 + Math.floor(Math.random() * rows)), begun = Date.now();
            if (order === 'ascending') { ids.sort((a, b) => a - b); }
            let failed;
            try {
                await db.query('begin');
                for (const id of ids) { await db.query(CHANGE[table], [id]); await wait(2); }
                await db.query('commit');
            } catch (error) { failed = `${error.code} ${error.message}`; await db.query('rollback'); }
            note(failed, Date.now() - begun);
            if (PAUSE > 0) { await wait(PAUSE); }
        }
        await db.end();
    };
    const all = Promise.all(Array.from({ length: sessions }, session));
    await wait(5000);
    const result = { from, to, table, order, rows, sessions, postgresql: server.version };
    for (const phase of ['start', 'finish']) {
        moment = phase;
        result[phase] = [];
        // A host does what the page says after a failure: the same command again.
        for (let i = 0; i < 10; i++) {
            const run = await migrate(server, database, { upgrade: to, phase, params: process.env.LOCK_TIMEOUT ? { lock_timeout: process.env.LOCK_TIMEOUT } : {} });
            result[phase].push({ code: run.code, ms: run.ms, ...(run.code === 0 ? {} : { said: said(run.out).slice(-600) }) });
            if (run.code === 0) { break; }
        }
        if (result[phase].at(-1).code !== 0) { break; }
    }
    moment = 'after'; await wait(2000); over = true; await all;
    result.deadlocks = Number(await server.sql(database, 'select deadlocks from pg_stat_database where datname = current_database()'));
    console.log(JSON.stringify({ ...result, count }));
} finally { await server.down(); }
