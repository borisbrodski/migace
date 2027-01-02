// written-while-the-trigger-is-away.mjs — CHANGE=drop (a proven one): "isbn" goes in finish, and the trigger that named "price, isbn" names "price"
// afterwards, with "-- @migace phase finish" (TAG=yes) or without. CHANGE=wider (refused by the proof): a rolling upgrade: the new version serves and writes while the phase finish runs. A part of finish gives
// price a wider type; the trigger of schema/ "after update of price" writes the history of every price. The run takes it away before the part and
// brings it back at its end. Behind the part stands another one that takes its time. Is every price that the application wrote in the history?
//   [V=18] [ROWS=200000] MIG= RUNNER= node written-while-the-trigger-is-away.mjs
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const server = new Server(Number(process.env.V ?? 18), `away-${process.pid}`), rows = Number(process.env.ROWS ?? 200000);
const fn = "create function keep_price() returns trigger language plpgsql as $$ begin insert into price_history (book_id, now_is) values (new.id, new.price); return null; end $$;\n";
const drop = (process.env.CHANGE ?? 'drop') === 'drop', tag = process.env.TAG === 'yes' ? '-- @migace phase finish\n' : '';
const schema = (type, when, index = '') => drop ? dropped(type === 'integer', when) : `create table book (id bigint primary key, price ${type} not null, title varchar(40));\n${index}create table price_history (book_id bigint, now_is bigint);\n${fn}create trigger keep_price after update ${when} execute function keep_price();\n`;
const dropped = (old, when) => `create table book (id bigint primary key, price bigint not null, title varchar(40)${old ? ', isbn varchar(40)' : ''});\ncreate table price_history (book_id bigint, now_is bigint);\n${fn}${old ? '' : tag}create trigger keep_price after update ${old ? when.replace('of price', 'of price, isbn') : when} execute function keep_price();\n`;
const triggers = { 'after update of price': 'of price on book for each row', 'the measure: a trigger that names no column': 'on book for each row' };
const tails = { 'nothing behind it': ['', ''], 'an update of many rows behind it': ["\n  - titles:\n      phase: finish\n      do: update book set title = upper(title) where title is not null\n      batch: 2000 by id\n", ''] };
const pause = ms => new Promise(done => setTimeout(done, ms));

await server.up();
try {
    for (const [name, when] of Object.entries(triggers)) {
        for (const [tail, [more, index]] of Object.entries(tails)) {
            const p = new Project('bookshop', { ha: true });
            try {
                p.schema(schema('integer', when)).baseline('1.0.0').release('1.0.0', { prove: false });
                p.schema(schema('bigint', when, index));
                p.snippet('20280101-0900', 'change', `${drop ? '  - gone:\n      phase: finish\n      do: alter table book drop column isbn\n' : '  - wider:\n      phase: finish\n      do: alter table book alter column price type bigint\n'}${more}`, { data: 'testdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n' });
                const proof = p.mig('test');
                p.release('1.1.0', { prove: false });
                const c = await new Customer(server, p, name).install('1.0.0', `insert into book (id, price, title) select i, 1, 'title ' || i from generate_series(1, ${rows}) i`);
                const start = await c.command('start', '1.1.0');
                // Each write is a transaction of its own, one after the other; written keeps what was committed.
                await c.sql('create table written (price bigint)');
                let over = false;
                const writer = (async () => {
                    let n = 100, failed = 0;
                    while (!over) { const r = await server.psql(c.db, Array.from({ length: 20 }, () => { n += 1; return `begin; update book set price = ${n} where id = 7; insert into written values (${n}); commit; select pg_sleep(0.005);`; }).join('\n')); failed += r.code ? 1 : 0; }
                    return { n: n - 100, failed };
                })();
                await pause(700);
                const began = Date.now(), finish = await c.command('finish', '1.1.0'), ms = Date.now() - began;
                await pause(500); over = true;
                const w = await writer;
                const lost = (await c.sql('select count(*) from written w where not exists (select 1 from price_history h where h.now_is = w.price)')).trim(), all = (await c.sql('select count(*) from written')).trim();
                const word = finish.out.split('\n').filter(line => /keep_price/.test(line)).map(line => line.trim().slice(0, 240)).join(' | ');
                console.log(`${lost === '0' ? '✔' : '✗'} ${name}, ${tail}: proof ${proof.code ? 'RED' : 'green'}, start ${start.code}, finish ${finish.code} in ${ms} ms; ${all} prices written (${w.failed} batches with an error), ${lost} NOT in the history\n      ${word || 'the run says nothing about the trigger'}${proof.code ? `\n      ${proof.out.split('\n').filter(line => /✗/.test(line)).slice(0, 2).join(' | ').slice(0, 300)}` : ''}`);
            } catch (error) {
                console.log(`?? ${name}, ${tail}: ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
            } finally {
                p.done();
            }
        }
    }
} finally {
    await server.down();
}
