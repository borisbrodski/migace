// prepared-transaction-in-the-way.mjs — an application with XA (two databases in one transaction) leaves a prepared transaction behind: no session
// belongs to it, and it keeps its locks also over a restart of the server. An upgrade comes to the table. What does the run say while it waits,
// does the host learn what to end, and does the run go on afterwards?
//   [V=18] MIG= RUNNER= node prepared-transaction-in-the-way.mjs
import { Customer, Project } from '../stories/book.mjs';
import { run, Server } from '../search/play.mjs';

const server = new Server(Number(process.env.V ?? 18), `prep-${process.pid}`);
const pause = ms => new Promise(done => setTimeout(done, ms));
const table = more => `create table book (id bigint primary key, title varchar(40)${more});\n`;
const stories = {
    'a column more': { after: table(', pages integer'), parts: '  - add:\n      do: alter table book add column pages integer\n' },
    'an index without blocking writes': { after: `${table('')}create index book_title on book (title);\n`, parts: '  - add:\n      do: create index concurrently book_title on book (title)\n' },
    'a data part that changes the same row': { after: table(''), parts: "  - up:\n      do: update book set title = upper(title)\n" },
};

await server.up();
try {
    await server.sql('postgres', "alter system set max_prepared_transactions = 10");
    await run('podman', ['restart', '-t', '5', server.box]);
    for (let i = 0; i < 40; i++) { await pause(500); await server.address(); if ((await server.psql('postgres', 'select 1')).code === 0) { break; } }
    for (const [name, { after, parts }] of Object.entries(stories)) {
        for (const holder of ['a prepared transaction', 'an ordinary session (the measure)']) {
            const p = new Project('bookshop');
            try {
                p.schema(table('')).baseline('1.0.0').release('1.0.0', { prove: false });
                p.schema(after);
                p.snippet('20280101-0900', 'change', parts, { data: 'testdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n' });
                p.release('1.1.0', { prove: false });
                const c = await new Customer(server, p, name).install('1.0.0', "insert into book values (1, 'a'), (2, 'b')");
                const prepared = holder.startsWith('a prepared');
                let session;
                if (prepared) {
                    await c.sql(`begin; update book set title = 'x' where id = 1; prepare transaction 'order-${c.db}'`);
                } else {
                    session = server.psql(c.db, "set application_name = 'bookshop-web'; begin; update book set title = 'x' where id = 1; select pg_sleep(20); commit");
                    await pause(500);
                }
                const began = Date.now();
                const upgrade = c.command('migrate', '1.1.0', { more: ['--param', 'lock_report=2'] }).then(r => ({ ...r, ms: Date.now() - began }));
                await pause(prepared ? 15000 : 12000);
                const done = await Promise.race([upgrade, pause(50).then(() => null)]);
                if (prepared) { await server.psql(c.db, `commit prepared 'order-${c.db}'`); }
                const r = done ?? await upgrade;
                await session;
                const waits = [...new Set(r.out.split('\n').filter(line => /wait|lock|session|transaction/i.test(line) && !/Takes an|Changes rows|Builds/.test(line)).map(line => line.trim().replace(/\d\d:\d\d:\d\d\S*/g, '').slice(0, 330)))];
                const rows = (await c.sql("select string_agg(id || '=' || title, ' ' order by id) from book")).trim();
                console.log(`== ${name}, ${holder}: ${done ? `ENDED before the way was free` : 'waited until the way was free'}; code ${r.code} after ${Math.round(r.ms / 1000)} s; ${rows}\n      ${waits.slice(0, 4).join('\n      ') || 'NO WORD about a wait'}`);
            } catch (error) {
                console.log(`?? ${name}, ${holder}: ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
            } finally {
                p.done();
            }
        }
    }
} finally {
    await server.down();
}
