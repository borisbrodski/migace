// what-hangs-on-the-column.mjs — a column goes, gets a wider type or another name, and an object of schema/ that names it goes or changes along.
// Three ways to the release: the proof, the whole run, and start with finish.
//   [ONLY='part of an object'] MIG= RUNNER= node what-hangs-on-the-column.mjs [part of a name]
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `hang-${process.pid}`);
const note = (column, name = 'note_it') => `create function ${name}() returns trigger language plpgsql as $$ begin new.title := coalesce(new.title, 'none'); return new; end $$;\n`;
// Each object for a column of a name; null where the release has no such column any more.
const objects = {
    'a trigger "update of"': column => column ? `${note(column)}create trigger t_note before update of ${column} on book for each row execute function note_it();\n` : '',
    'a trigger with "when"': column => column ? `${note(column)}create trigger t_note before update on book for each row when (old.${column} is distinct from new.${column}) execute function note_it();\n` : '',
    'a view': column => column ? `create view cheap as select id, ${column} from book where ${column} < 10;\n` : 'create view cheap as select id from book;\n',
    'a view over a view': column => column ? `create view cheap as select id, ${column} from book;\ncreate view cheaper as select id, ${column} from cheap where ${column} < 5;\n` : 'create view cheap as select id from book;\n',
    'a function "begin atomic"': column => column ? `create function total() returns bigint language sql begin atomic select sum(${column})::bigint from book; end;\n` : '',
    'a computed column': column => column ? `alter table book add column twice bigint generated always as (${column} * 2) stored;\n` : '',
    'a check over two columns': column => column ? `alter table book add constraint cheap_or_named check (${column} < 100 or title is not null);\n` : '',
    'a partial index': column => column ? `create index book_cheap on book (title) where ${column} < 10;\n` : '',
    'an index on an expression': column => column ? `create index book_price on book ((${column} / 10));\n` : '',
    'a reference from another table': column => column ? `alter table book add constraint u unique (${column});\ncreate table tag (id bigint primary key, p integer, constraint f foreign key (p) references book (${column}));\n` : 'create table tag (id bigint primary key, p integer);\n',
};
const table = (column, type = 'integer') => `create table book (id bigint primary key, ${column ? `${column} ${type}, ` : ''}title varchar(40));\n`;
const changes = {
    'the column goes': [[table('price'), 'price'], [table(null), null]],
    'the column gets a wider type': [[table('price'), 'price'], [table('price', 'bigint'), 'price']],
    'the column gets another name': [[table('price'), 'price'], [table('amount'), 'amount']],
};
const red = out => out.split('\n').filter(line => /✗|ERROR|error:/.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 260);

await server.up();
try {
    for (const ha of [false, true]) {
        for (const [change, [[before, one], [after, two]]] of Object.entries(changes)) {
            for (const [name, object] of Object.entries(objects)) {
                const title = `${ha ? 'rolling' : 'plain'}, ${change}, ${name}`;
                if (!title.includes(wanted) || !(process.env.ONLY ?? name).split('|').some(each => name.includes(each))) { continue; }
                const p = new Project('bookshop', { ha });
                try {
                    p.schema(before + object(one)).baseline('1.0.0').release('1.0.0', { prove: false });
                    p.schema(after + object(two));
                    const make = p.mig('make', '--batch', '--no-llm');
                    const folder = path.join(p.home, 'migrations');
                    const todo = new Set();
                    for (const each of fs.readdirSync(folder)) {
                        const file = path.join(folder, each);
                        const text = fs.readFileSync(file, 'utf8');
                        for (const line of text.split('\n')) { if (/^ *todo:/.test(line)) { todo.add(line.trim().slice(0, 150)); } }
                        fs.writeFileSync(file, text.replace(/^ *todo:.*\n(?: {8,}.*\n)*/gm, ''));
                    }
                    const proof = p.mig('test');
                    p.release('1.1.0', { prove: false });
                    const said = [];
                    for (const words of ha ? [['migrate'], ['start', 'finish']] : [['migrate']]) {
                        const c = await new Customer(server, p, title).install('1.0.0', "insert into book values (1, 3, 'a')");
                        let stop = '';
                        for (const word of words) { const r = await c.command(word, '1.1.0'); if (r.code) { stop = `${word} STOPS ${r.short.split(' | ')[0].slice(0, 200)}`; break; } }
                        said.push(`${words.join('+')}: ${stop || 'goes'}`);
                    }
                    const stops = said.filter(line => line.includes('STOPS')).length;
                    const mark = proof.code === 0 && stops ? '✗✗' : proof.code || stops ? '○' : '✔';
                    console.log(`${mark} ${title}: proof ${proof.code ? `RED ${red(proof.out)}` : 'green'}; ${said.join('; ')}${make.code > 1 ? `; make ${make.code}` : ''}${mark === '✔' || !todo.size ? '' : `\n      ${[...todo].join('\n      ')}`}`);
                } catch (error) {
                    console.log(`?? ${title}: ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
                } finally {
                    p.done();
                }
            }
        }
    }
} finally {
    await server.down();
}
