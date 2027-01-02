// trigger-of-one-column.mjs — a history of the price: the trigger of schema/ is tied to the column, by "update of price", by "when (old.price is
// distinct from new.price)" or by a look in its body. The column gets another name in a rolling upgrade. Between the phases the old version
// writes "price" and the new one "amount". Is every change in the history, before, between and after?
//   [V=18] MIG= RUNNER= node trigger-of-one-column.mjs [part of a name]
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `tone-${process.pid}`);
const tables = column => `create table book (id bigint primary key, ${column} integer not null, title varchar(40));\ncreate table price_history (id bigint generated always as identity primary key, book_id bigint not null, was integer, now integer);\n`;
const body = column => `insert into price_history (book_id, was, now) values (old.id, old.${column}, new.${column}); return new;`;
const fn = (name, text) => `create function ${name}() returns trigger language plpgsql as $$ begin ${text} end $$;\n`;
const kinds = {
    'update of the column': column => `${fn(`keep_${column}`, body(column))}create trigger keep_${column} after update of ${column} on book for each row execute function keep_${column}();\n`,
    'when the column differs': column => `${fn(`keep_${column}`, body(column))}create trigger keep_${column} after update on book for each row when (old.${column} is distinct from new.${column}) execute function keep_${column}();\n`,
    'a look in the body': column => `${fn(`keep_${column}`, `if old.${column} is distinct from new.${column} then insert into price_history (book_id, was, now) values (old.id, old.${column}, new.${column}); end if; return new;`)}create trigger keep_${column} after update on book for each row execute function keep_${column}();\n`,
    'update of the column, the trigger keeps its name': column => `${fn(`keep_${column}`, body(column))}create trigger keep_it after update of ${column} on book for each row execute function keep_${column}();\n`,
};
const red = out => out.split('\n').filter(line => /✗|ERROR|error:|warning/.test(line)).slice(0, 3).map(line => line.trim()).join(' | ').slice(0, 600);

await server.up();
try {
    for (const [name, kind] of Object.entries(kinds).filter(([each]) => each.includes(wanted))) {
        const p = new Project('bookshop', { ha: true });
        try {
            p.schema(tables('price') + kind('price')).baseline('1.0.0').release('1.0.0', { prove: false });
            p.schema(tables('amount') + kind('amount'));
            p.mig('make', '--batch', '--no-llm');
            const folder = path.join(p.home, 'migrations');
            for (const each of fs.readdirSync(folder)) {
                const file = path.join(folder, each);
                fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^ *todo:.*\n(?: {8,}.*\n)*/gm, ''));
            }
            const proof = p.mig('test');
            console.log(`== ${name}\n   proof ${proof.code ? 'RED' : 'green'}: ${red(proof.out) || 'says nothing'}`);
            p.release('1.1.0', { prove: false });
            const c = await new Customer(server, p, name).install('1.0.0', "insert into book values (1, 10, 'a')");
            const write = async (who, column, value) => {
                await c.sql('delete from price_history');
                const said = await server.psql(c.db, `update book set ${column} = ${value} where id = 1`);
                const rows = (await c.sql("select coalesce(string_agg(was || '->' || now, ', '), 'NOTHING') from price_history")).trim();
                console.log(`   ${who} writes ${value}: ${said.code ? `REFUSED ${said.out.trim().slice(0, 140)}` : ''}history: ${rows}`);
            };
            await write('before, 1.0.0', 'price', 11);
            await c.sql('delete from price_history');
            const start = await c.command('start', '1.1.0');
            console.log(`   start ${start.code}${start.code ? ` ${start.short.slice(0, 260)}` : ''}; the run itself wrote ${(await c.sql('select count(*) from price_history')).trim()} rows into the history`);
            if (start.code) { continue; }
            console.log(`   triggers between: ${(await c.sql("select string_agg(tgname, ', ' order by tgname) from pg_trigger where tgrelid = 'book'::regclass and not tgisinternal")).trim()}`);
            await write('between, 1.0.0', 'price', 12);
            await write('between, 1.1.0', 'amount', 13);
            const finish = await c.command('finish', '1.1.0');
            console.log(`   finish ${finish.code}${finish.code ? ` ${finish.short.slice(0, 260)}` : ''}`);
            if (!finish.code) { await write('after, 1.1.0', 'amount', 14); }
        } catch (error) {
            console.log(`   ${error.message.slice(0, 400)}`);
        } finally {
            p.done();
        }
    }
} finally {
    await server.down();
}
