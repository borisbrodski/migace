// written-while-finish-looks.mjs — finish counts the rows in which the two columns of a rename differ, and takes the lock of the table after it.
// A replicated write that is open during the count and commits while finish waits for the lock: is its value kept?
//   [PLAYS=5] [V=18] MIG= RUNNER= node written-while-finish-looks.mjs
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const PLAYS = Number(process.env.PLAYS ?? 5);
const server = new Server(Number(process.env.V ?? 18), `while-${process.pid}`);
const schema = column => `create table book (id bigint primary key, ${column} varchar(40));\n`;
const pause = ms => new Promise(done => setTimeout(done, ms));
// One transaction, as the worker of a subscription makes it: it writes the old column without the trigger, and ends as soon as
// somebody waits for the table ("commit when finish waits"), or after a fixed time.
const writer = until => `set session_replication_role = replica; begin; update book set isbn = 'a2' where id = 1; insert into book (id, isbn) values (3, 'c'); ${until}; commit`;
const untilSomebodyWaits = "do $$ begin for i in 1..2000 loop perform pg_sleep(0.005); perform pg_stat_clear_snapshot(); exit when exists (select 1 from pg_locks where not granted and relation = 'book'::regclass); end loop; end $$";
const stories = { 'commits as soon as finish waits': untilSomebodyWaits, 'commits three seconds later': 'select pg_sleep(3)' };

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
    for (const [name, until] of Object.entries(stories)) {
        const seen = {};
        for (let i = 0; i < PLAYS; i++) {
            const c = await new Customer(server, p, name).install('1.0.0', "insert into book values (1, 'a'), (2, 'b')");
            await c.command('start', '1.1.0');
            const writing = server.psql(c.db, writer(until));
            await pause(400);
            const finish = await c.command('finish', '1.1.0');
            const wrote = await writing;
            const column = finish.code ? 'isbn' : 'code';
            const rows = (await c.sql(`select string_agg(id || '=' || coalesce(${column}, '-'), ' ' order by id) from book`)).trim();
            const what = `the writer ${wrote.code ? 'was REFUSED' : 'committed'}; finish ${finish.code}${finish.code ? (/differ/.test(finish.out) ? ' (the columns differ)' : ` ${finish.short.slice(0, 200)}`) : ''}; ${column}: ${rows}`;
            seen[what] = (seen[what] ?? 0) + 1;
        }
        for (const [what, times] of Object.entries(seen)) { console.log(`${/=a2 2=b 3=c/.test(what) ? '✔' : '✗'} ${name}, ${times} of ${PLAYS}: ${what}`); }
    }
    p.done();
} finally {
    await server.down();
}
