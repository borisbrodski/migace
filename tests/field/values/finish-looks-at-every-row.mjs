// finish-looks-at-every-row.mjs — since 9ff06c15 finish compares the two columns of a rename before it drops the old one.
// One: the host follows the message after a stop. Two: a million rows, and an application that reads and writes all the time: how long does
// its longest statement wait during finish?
//   [ROWS=1000000] MIG= RUNNER= node finish-looks-at-every-row.mjs
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const ROWS = Number(process.env.ROWS ?? 1000000);
const server = new Server(Number(process.env.V ?? 18), `look-${process.pid}`);
const schema = column => `create table book (id bigint primary key, ${column} varchar(40), note varchar(200));\n`;
const pause = ms => new Promise(done => setTimeout(done, ms));

await server.up();
try {
    const p = new Project('bookshop', { ha: true });
    p.schema(schema('isbn')).baseline('1.0.0').release('1.0.0', { prove: false });
    p.schema(schema('code'));
    p.mig('make', '--batch', '--no-llm');
    const folder = path.join(p.home, 'migrations');
    for (const each of fs.readdirSync(folder)) {
        const file = path.join(folder, each);
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^ *todo:.*\n(?: {8,}.*\n)*/gm, ''));
    }
    p.release('1.1.0', { prove: false });

    const a = await new Customer(server, p, 'a').install('1.0.0', "insert into book values (1, 'a'), (2, 'b')");
    await a.command('start', '1.1.0');
    await server.psql(a.db, "set session_replication_role = replica; insert into book (id, isbn) values (3, 'c'); update book set isbn = 'a2' where id = 1");
    const stop = await a.command('finish', '1.1.0');
    console.log(`the stop: ${stop.code}\n   ${stop.short.slice(0, 900)}`);
    console.log(`   check of 1.0.0 ${(await a.command('check', '1.0.0')).code}, of 1.1.0 ${(await a.command('check', '1.1.0')).code}`);
    await a.sql('update book set code = isbn where code is distinct from isbn');
    console.log(`   update code = isbn, then finish: ${(await a.command('finish', '1.1.0')).code}; ${(await a.sql("select string_agg(id || '=' || code, ' ' order by id) from book")).trim()}`);

    const b = await new Customer(server, p, 'b').install('1.0.0', `insert into book select n, 'isbn ' || n, repeat('x', 150) from generate_series(1, ${ROWS}) n`);
    console.log(`${ROWS} rows; start ${(await b.command('start', '1.1.0')).code}`);
    const waits = [];
    let on = true;
    const user = async write => {
        // One session for the whole time, as an application has; each answer carries its own duration.
        while (on) {
            const id = 1 + Math.floor(Math.random() * ROWS);
            const t = Date.now();
            const said = await server.psql(b.db, write ? `update book set note = 'n' where id = ${id}` : `select id from book where id = ${id}`);
            waits.push({ write, at: t, ms: Date.now() - t, bad: said.code !== 0 });
            await pause(20);
        }
    };
    const users = [user(true), user(true), user(false)];
    await pause(4000);
    const began = Date.now();
    const finish = await b.command('finish', '1.1.0');
    const ended = Date.now();
    await pause(1500);
    on = false;
    await Promise.all(users);
    const longest = (from, to, write) => Math.max(0, ...waits.filter(w => w.write === write && w.at + w.ms >= from && w.at <= to).map(w => w.ms));
    console.log(`finish ${finish.code} in ${ended - began} ms; the longest write before ${longest(0, began - 1, true)} ms, during ${longest(began, ended, true)} ms; the longest read before ${longest(0, began - 1, false)} ms, during ${longest(began, ended, false)} ms; refused ${waits.filter(w => w.bad).length} of ${waits.length}`);
    const t0 = Date.now();
    await b.sql("select count(*) from book where code is distinct from note");
    console.log(`(a count over the table alone takes ${Date.now() - t0} ms)`);
    p.done();
} finally {
    await server.down();
}
