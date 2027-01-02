// the-host-replicates.mjs — a host set up something that the developer never sees: a publication for logical replication, a replica identity,
// a clustered index, a storage setting. Then the column behind it gets another name, with and without rolling upgrades.
// Both versions write at every stage, and what the host set is read before and after.
//   [V=18] MIG= RUNNER= node the-host-replicates.mjs [part of a name]
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Customer, Project } from '../stories/book.mjs';
import { Server } from './play.mjs';

const schema = column => `create table book (id bigint primary key, ${column} varchar(20) not null, pages integer, constraint book_isbn_key unique (${column}));\ncreate index book_pages on book (pages);\n`;
const host = {
    'nothing (the measure)': '',
    'a publication of the table': 'create publication p for table book',
    'a publication of all tables': 'create publication p for all tables',
    'a publication of the schema': 'create publication p for tables in schema public',
    'a publication with a list of columns': 'create publication p for table book (id, isbn)',
    'a publication with a condition on the column': "create publication p for table book where (isbn <> 'x') with (publish = 'insert')",
    'replica identity by the unique rule of the column': 'alter table book replica identity using index book_isbn_key; create publication p for table book',
    'replica identity full': 'alter table book replica identity full; create publication p for table book',
    'clustered by the unique rule of the column': 'alter table book cluster on book_isbn_key',
    'fillfactor of the index of the column': 'alter index book_isbn_key set (fillfactor = 70)',
    'fillfactor and autovacuum of the table': 'alter table book set (fillfactor = 80, autovacuum_vacuum_scale_factor = 0.01)',
    'an event trigger that keeps a log': "create schema admin; create table admin.log (at timestamptz default now(), tag text); create function admin.note() returns event_trigger language plpgsql as $f$ begin insert into admin.log (tag) values (tg_tag); end $f$; create event trigger note on ddl_command_end execute function admin.note()",
};
const setup = `select concat_ws('; ',
  'identity ' || (select relreplident::text from pg_class where oid = 'book'::regclass) || coalesce(' ' || (select indexrelid::regclass::text from pg_index where indrelid = 'book'::regclass and indisreplident), ''),
  'clustered ' || coalesce((select indexrelid::regclass::text from pg_index where indrelid = 'book'::regclass and indisclustered), '-'),
  'table ' || coalesce((select reloptions::text from pg_class where oid = 'book'::regclass), '-'),
  'index ' || coalesce((select reloptions::text from pg_class where oid = to_regclass('book_isbn_key')), '-'),
  'published ' || coalesce((select string_agg(tablename || ' ' || (select string_agg(replace(n::text, 'isbn', 'code'), ',' order by replace(n::text, 'isbn', 'code')) from unnest(attnames) n) || coalesce(' where ' || rowfilter, ''), ', ' order by tablename) from pg_publication_tables where tablename = 'book'), '-'))`;
const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `host-${process.pid}`);
await server.up();
const firstError = out => (/ERROR: +(.*)/.exec(out)?.[1] ?? out.trim()).slice(0, 230);

try {
    for (const ha of [false, true]) {
        const p = new Project('bookshop', { ha });
        p.schema(schema('isbn')).baseline('1.0.0').release('1.0.0', { prove: false });
        p.schema(schema('code'));
        p.mig('make', '--batch', '--no-llm');
        const folder = path.join(p.home, 'migrations');
        for (const name of fs.readdirSync(folder)) {
            const file = path.join(folder, name);
            fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^ *todo:.*\n(?: {8,}.*\n)*/gm, ''));
        }
        console.log(`#### ${ha ? 'rolling' : 'plain'}; the proof: ${p.mig('test').code}`);
        p.release('1.1.0', { prove: false });
        for (const [name, sql] of Object.entries(host).filter(([each]) => each.includes(wanted))) {
            const said = [];
            const c = await new Customer(server, p, name).install('1.0.0', "insert into book values (1, 'a', 10), (2, 'b', 20)");
            const write = async (who, column, id) => {
                for (const text of [`insert into book (id, ${column}, pages) values (${id}, 'n${id}', 1)`, `update book set ${column} = ${column} || '+' where id = 1`, `delete from book where id = ${id}`]) {
                    const r = await server.psql(c.db, text);
                    if (/ERROR/.test(r.out)) { said.push(`${who}: "${text.split(' ')[0]}" is refused: ${firstError(r.out)}`); }
                }
            };
            if (sql) {
                const r = await server.psql(c.db, sql);
                if (/ERROR/.test(r.out)) { console.log(`?? ${name}: the host cannot set it: ${firstError(r.out)}`); continue; }
            }
            await write('before', 'isbn', 10);
            const first = (await c.sql(setup)).trim();
            let stopped = false;
            for (const word of ha ? ['start', 'finish'] : ['migrate']) {
                const run = await c.command(word, '1.1.0');
                if (run.code) { said.push(`${word} STOPS: ${run.short.slice(0, 420)}`); stopped = true; break; }
                if (word === 'start') { await write('between, old version', 'isbn', 11); await write('between, new version', 'code', 12); }
            }
            if (stopped) { await write('after the stop, old version', 'isbn', 13); } else { await write('after', 'code', 14); }
            const last = (await c.sql(setup)).trim();
            const plain = text => text.replaceAll('isbn,', 'code,').replaceAll('isbn}', 'code}').replaceAll('isbn)', 'code)').replaceAll('(isbn', '(code');
            if (plain(first) !== plain(last)) { said.push(`was: ${first}\n      is:  ${last}`); }
            console.log(`${said.length ? '✗' : '✔'} ${name}${said.map(each => `\n      ${each}`).join('')}`);
        }
        p.done();
    }
} finally {
    await server.down();
}
