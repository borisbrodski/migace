// backup-while-it-runs.mjs — the nightly backup meets an upgrade. pg_dump takes its snapshot at a moment in the middle of a run: in a data part that
// works in portions, in the copy of a rename, between two parts, while an index is built without blocking writes. The run goes on and ends. Then the
// backup is restored into a new database, as after a disaster, and the same script is run there. Is it the same database as the one that went
// through, is every row changed exactly once, and what does the check say before it?
//   [V=18] [ROWS=150000] [MOMENTS=6] MIG= RUNNER= node backup-while-it-runs.mjs
import { Customer, Project } from '../stories/book.mjs';
import { run, Server } from './play.mjs';

const rows = Number(process.env.ROWS ?? 150000), moments = Number(process.env.MOMENTS ?? 6);
const server = new Server(Number(process.env.V ?? 18), `bkup-${process.pid}`), pause = ms => new Promise(done => setTimeout(done, ms));
const table = (column, more = '') => `create table book (id bigint primary key, ${column} varchar(40), price bigint not null${more});\n`;
const p = new Project('bookshop', { ha: true });
p.schema(table('title')).baseline('1.0.0').release('1.0.0', { prove: false });
p.schema(`${table('name', ', pages integer')}create index book_price on book (price);\n`);
// The price is raised by one: a row that is changed twice, or not at all, shows it.
p.snippet('20280101-0900', 'change', `  - price:\n      do: update book set price = price + 1 where id > 0\n      batch: 2000 by id\n\n  - ren:\n      column-rename: { table: book, from: title, to: name }\n      new-column:\n        - alter table book add column name varchar(40)\n\n  - index:\n      do: create index concurrently book_price on book (price)\n\n  - pages:\n      do: alter table book add column pages integer\n`, { data: 'testdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n' });
const proof = p.mig('test');
p.release('1.1.0', { prove: false });
console.log(`proof ${proof.code ? `RED ${proof.out.split('\n').filter(line => /✗|ERROR/.test(line)).slice(0, 2).join(' | ').slice(0, 300)}` : 'green'}`);
await server.up();
let bad = 0;
try {
    const fill = `insert into book select i, 'title ' || i, 100 from generate_series(1, ${rows}) i`;
    const sum = async db => (await server.sql(db, "select md5(string_agg(id || name || price || coalesce(pages::text, '-'), ',' order by id)) || ' ' || count(*) || ' min ' || min(price) || ' max ' || max(price) from book")).trim();
    const shape = async db => (await server.sql(db, "select (select string_agg(attname || ' ' || atttypid::regtype, ', ' order by attname) from pg_attribute where attrelid = 'book'::regclass and attnum > 0 and not attisdropped) || '; ' || (select string_agg(indexrelid::regclass || ' ' || indisvalid, ', ' order by indexrelid::regclass::text) from pg_index where indrelid = 'book'::regclass) || '; triggers ' || (select count(*) from pg_trigger where not tgisinternal)")).trim();
    // How long a start takes, for the choice of the moments.
    const measure = await new Customer(server, p, 'measure').install('1.0.0', fill); let began = Date.now(); const m1 = await measure.command('start', '1.1.0'); const whole = Date.now() - began; const m2 = await measure.command('finish', '1.1.0');
    const right = await sum(measure.db), form = await shape(measure.db);
    console.log(`the measure: start ${m1.code} in ${whole} ms, finish ${m2.code}; ${right.slice(33)}; ${form}`);
    for (let i = 0; i < moments; i++) {
        const c = await new Customer(server, p, `moment ${i}`).install('1.0.0', fill), at = Math.round(whole * (0.35 + 0.6 * i / moments));
        began = Date.now();
        const going = c.command('start', '1.1.0').then(r => ({ ...r, ms: Date.now() - began }));
        await pause(at);
        const dump = await run('podman', ['exec', server.box, 'pg_dump', '-U', 'postgres', '-Fc', '-f', `/tmp/b${i}.dump`, c.db]), dumped = Date.now() - began;
        const start = await going, finish = await c.command('finish', '1.1.0');
        const live = await sum(c.db) === right && await shape(c.db) === form;
        const r = new Customer(server, p, `restored ${i}`);
        await server.sql('postgres', `create database ${r.db}`);
        const restore = await run('podman', ['exec', server.box, 'pg_restore', '-U', 'postgres', '-d', r.db, `/tmp/b${i}.dump`]);
        const state = (await server.sql(r.db, "select (select coalesce(string_agg(outcome, ',' order by id), '-') from mig_run) || '; parts ' || (select count(*) from mig_part_run) || '; price raised ' || (select count(*) from book where price > 100)")).trim();
        const checks = [(await r.command('check', '1.0.0')).code, (await r.command('check', '1.1.0')).code];
        const again = await r.command('start', '1.1.0'), end = again.code ? { code: '-' } : await r.command('finish', '1.1.0');
        const good = again.code === 0 && end.code === 0 && await sum(r.db) === right && await shape(r.db) === form;
        bad += good && live ? 0 : 1;
        console.log(`${good && live ? '✔' : '✗'} at ${at} of ${start.ms} ms (dump ${dump.code}, until ${dumped} ms): the live one start ${start.code}, finish ${finish.code}, ${live ? 'right' : 'WRONG'}\n      restored ${restore.code}${restore.code ? ` ${restore.out.trim().slice(0, 200)}` : ''}: ${state}; check of 1.0.0 ${checks[0]}, of 1.1.0 ${checks[1]}; start ${again.code}${again.code ? ` ${again.short.slice(0, 300)}` : ''}, finish ${end.code}; ${good ? 'the same as the live one' : again.code ? '' : `${(await sum(r.db)).slice(33)}; ${await shape(r.db)}`}`);
        await server.sql('postgres', `drop database ${r.db}`); await server.sql('postgres', `drop database ${c.db}`);
    }
} finally {
    await server.down();
    p.done();
}
console.log(`${bad} wrong`);
