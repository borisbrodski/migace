// history-by-position.mjs — a trigger of schema/ keeps every old row: "insert into book_history select old.*". It writes by position.
// A new column stands in the middle in schema/ (Hibernate writes the columns in the order of the alphabet) and at the end in an upgraded
// database; after a rename in two phases the renamed one stands at the end too. What does the proof say, and what is in the history?
//   [V=18] MIG= RUNNER= node history-by-position.mjs [part of a name]
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `histo-${process.pid}`);
const trigger = body => `create function keep_book() returns trigger language plpgsql as $$ begin ${body}; return new; end $$;\ncreate trigger keep_book after update on book for each row execute function keep_book();\n`;
const byPosition = trigger('insert into book_history select old.*');
const tables = (book, history) => `create table book (id bigint primary key, ${book});\ncreate table book_history (id bigint, ${history});\n`;
const T = 'varchar(40)';
// [schema of 1.0.0, schema of 1.1.0, rows of 1.0.0, a change by the new version, the columns that are read from the history]
const cases = {
    'a column more, in the middle of both tables': [tables(`author ${T}, title ${T}`, `author ${T}, title ${T}`), tables(`author ${T}, language ${T}, title ${T}`, `author ${T}, language ${T}, title ${T}`), "(1, 'Ada', 'Engines')", "update book set language = 'en' where id = 1; update book set title = 'Engines 2' where id = 1", "author || '/' || coalesce(language, '-') || '/' || title"],
    'a column more, only the history is new': [`create table book (id bigint primary key, author ${T}, title ${T});\n`, tables(`author ${T}, language ${T}, title ${T}`, `author ${T}, language ${T}, title ${T}`), "(1, 'Ada', 'Engines')", "update book set language = 'en' where id = 1; update book set title = 'Engines 2' where id = 1", "author || '/' || coalesce(language, '-') || '/' || title"],
    'the history is new, and the types differ': [`create table book (id bigint primary key, author ${T}, title ${T});\n`, tables(`author ${T}, pages integer, title ${T}`, `author ${T}, pages integer, title ${T}`), "(1, 'Ada', 'Engines')", "update book set title = 'Engines 2' where id = 1", "author || '/' || coalesce(pages::text, '-') || '/' || title"],
    'the middle column gets another name in both': [tables(`author ${T}, title ${T}`, `author ${T}, title ${T}`), tables(`writer ${T}, title ${T}`, `writer ${T}, title ${T}`), "(1, 'Ada', 'Engines')", "update book set title = 'Engines 2' where id = 1", "writer || '/' || title"],
    'the middle column gets another name in the table only': [tables(`author ${T}, title ${T}`, `author ${T}, title ${T}`), tables(`writer ${T}, title ${T}`, `author ${T}, title ${T}`), "(1, 'Ada', 'Engines')", "update book set title = 'Engines 2' where id = 1", "author || '/' || title"],
};

await server.up();
try {
    for (const ha of [false, true]) {
        for (const [name, [before, after, row, change, read]] of Object.entries(cases).filter(([each]) => each.includes(wanted))) {
            const p = new Project('bookshop', { ha });
            if (ha) { p.write('migace.yaml', `${p.read('migace.yaml').trimEnd()}\n`); }
            try {
                p.schema(before + (before.includes('book_history') ? byPosition : '')).baseline('1.0.0').release('1.0.0', { prove: false });
                p.schema(after + byPosition);
                const make = p.mig('make', '--batch', '--no-llm');
                const folder = path.join(p.home, 'migrations');
                for (const each of fs.readdirSync(folder)) {
                    const file = path.join(folder, each);
                    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^ *todo:.*\n(?: {8,}.*\n)*/gm, ''));
                }
                const proof = p.mig('test');
                const lines = proof.out.split('\n').filter(line => /✗|ERROR|warning|keep_book|order|position/i.test(line)).slice(0, 4).map(line => line.trim()).join(' | ').slice(0, 500);
                console.log(`== ${ha ? 'rolling' : 'plain'}, ${name}\n   make ${make.code}; proof ${proof.code ? 'RED' : 'green'}${lines ? `: ${lines}` : ', says nothing'}`);
                p.release('1.1.0', { prove: false });
                const c = await new Customer(server, p, name).install('1.0.0', `insert into book values ${row}`);
                let stopped = '';
                for (const word of ha ? ['start', 'finish'] : ['migrate']) {
                    const said = await c.command(word, '1.1.0');
                    if (said.code) { stopped = `${word} STOPS: ${said.short.slice(0, 250)}`; break; }
                }
                if (stopped) { console.log(`   ${stopped}`); continue; }
                const fresh = await new Customer(server, p, name).install('1.1.0', `insert into book values ${/language|pages/.test(after) ? "(1, 'Ada', null, 'Engines')" : row}`);
                for (const [who, at] of [['upgraded', c], ['new', fresh]]) {
                    const said = await server.psql(at.db, change);
                    const history = (await at.sql(`select coalesce(string_agg(${read}, ', '), 'empty') from book_history`)).trim();
                    console.log(`   ${who}: change ${said.code ? `REFUSED ${said.out.trim().slice(0, 160)}` : 'ok'}; the history says ${history}`);
                }
            } catch (error) {
                console.log(`   ${error.message.slice(0, 400)}`);
            } finally {
                p.done();
            }
        }
    }
} finally {
    await server.down();
}
