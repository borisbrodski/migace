// trigger-behind-the-mirror.mjs — a trigger of the application, or of the host, corrects the value of a column before it is written.
// The column gets another name in a rolling upgrade. PostgreSQL fires the triggers of a table in the order of their names,
// so one called "book_clean" works before "mig_sync_…", and one called "tidy" behind it. Which value is there after finish?
//   [V=18] MIG= RUNNER= node trigger-behind-the-mirror.mjs
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const server = new Server(Number(process.env.V ?? 18), `tidy-${process.pid}`);
const table = column => `create table book (id bigint primary key, ${column} varchar(20));\n`;
const clean = (name, column) => `create function ${name}_it() returns trigger language plpgsql as $$ begin new.${column} := lower(new.${column}); return new; end $$;\ncreate trigger ${name} before insert or update on book for each row execute function ${name}_it();\n`;
// A function that works for both names, as the page on rolling upgrades asks for: it reads the row as JSON.
const both = name => `create function ${name}_it() returns trigger language plpgsql as $$ begin if to_jsonb(new) ? 'isbn' then new.isbn := lower(new.isbn); end if; if to_jsonb(new) ? 'code' then new.code := lower(new.code); end if; return new; end $$;\ncreate trigger ${name} before insert or update on book for each row execute function ${name}_it();\n`;
// A trigger of the host knows the old name only, so what the new version writes (row 4) stays as it was written.
const wantedOf = owner => `1=a2 2=b 3=c 4=${owner === 'host' ? 'D' : 'd'}`;

await server.up();
try {
    for (const owner of ['host', 'application']) {
        for (const name of ['book_clean', 'tidy']) {
            const p = new Project('bookshop', { ha: true });
            p.schema(table('isbn') + (owner === 'application' ? both(name) : '')).baseline('1.0.0').release('1.0.0', { prove: false });
            p.schema(table('code') + (owner === 'application' ? both(name) : ''));
            p.mig('make', '--batch', '--no-llm');
            const folder = path.join(p.home, 'migrations');
            for (const each of fs.readdirSync(folder)) {
                const file = path.join(folder, each);
                fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^ *todo:.*\n(?: {8,}.*\n)*/gm, ''));
            }
            const proof = p.mig('test');
            p.release('1.1.0', { prove: false });
            const c = await new Customer(server, p, name).install('1.0.0', "insert into book values (1, 'a'), (2, 'b')");
            if (owner === 'host') { await c.sql(clean(name, 'isbn')); }
            const dryStart = await c.command('start', '1.1.0', { dry: true });
            const start = await c.command('start', '1.1.0');
            const old = await server.psql(c.db, "insert into book (id, isbn) values (3, 'C'); update book set isbn = 'A2' where id = 1");
            const neu = await server.psql(c.db, "insert into book (id, code) values (4, 'D')");
            const between = (await c.sql("select string_agg(id || '=' || coalesce(isbn, '-') || '/' || coalesce(code, '-'), ' ' order by id) from book")).trim();
            const finish = await c.command('finish', '1.1.0');
            const column = finish.code ? 'isbn' : 'code';
            const last = (await c.sql(`select string_agg(id || '=' || coalesce(${column}, '-'), ' ' order by id) from book`)).trim();
            const hint = dryStart.out.split('\n').filter(line => line.includes(name)).map(line => line.trim().slice(0, 260)).join(' | ');
            console.log(`${last === wantedOf(owner) && !finish.code ? '✔' : '✗'} trigger of the ${owner}, "${name}": proof ${proof.code}${proof.code ? ` ${proof.out.split('\n').filter(line => /✗|ERROR/.test(line)).slice(0, 2).join(' | ').slice(0, 300)}` : ''}; start ${start.code}; writes ${old.code}/${neu.code}${old.code || neu.code ? ` ${(old.out + neu.out).slice(0, 200)}` : ''}\n      between (old/new): ${between}; finish ${finish.code}${finish.code ? ` ${finish.short.slice(0, 260)}` : ''}; after: ${last}\n      dry run of start: ${hint || 'says nothing of it'}`);
            p.done();
        }
    }
} finally {
    await server.down();
}
