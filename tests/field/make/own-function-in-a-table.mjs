// own-function-in-a-table.mjs — a function of schema/ stands in a table: in a check, in an index, in a computed column, in a default.
// It comes with the table, comes later, changes its body, changes its parameters, or goes. mig make, the proof, and a server with rows.
//   [HA=1] MIG= RUNNER= node own-function-in-a-table.mjs [part of a name]
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const ha = process.env.HA === '1';
const server = new Server(Number(process.env.V ?? 18), `ownf-${process.pid}`);
const fn = (body, name = 'clean', args = 't text') => `create function ${name}(${args}) returns text language sql immutable as $$ select ${body} $$;\n`;
const one = fn('lower(t)'), other = fn('lower(trim(t))');
const table = (rest = '', column = '') => `create table book (id bigint primary key, isbn varchar(40) not null${column}${rest});\n`;
const uses = {
    'a check': [call => table(`, constraint clean_isbn check (isbn = ${call})`)],
    'an index': [call => `${table()}create unique index book_clean on book (${call});\n`],
    'a computed column': [call => table('', `, search text generated always as (${call}) stored`)],
    'a default': [() => `create table book (id bigint primary key, isbn varchar(40) not null default clean('NONE'));\n`],
};
const call = 'clean(isbn)';
const stories = use => ({
    'comes with the function': [table(), one + use(call)],
    'the function was there': [one + table(), one + use(call)],
    'the body changes': [one + use(call), other + use(call)],
    'the function goes with its use': [one + use(call), table()],
    'another function takes its place': [one + use(call), fn('lower(t)', 'tidy') + use(call).replaceAll('clean(', 'tidy(')],
});
const red = out => out.split('\n').filter(line => /✗|ERROR|error:/.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 330);

await server.up();
try {
    for (const [name, [use]] of Object.entries(uses)) {
        for (const [story, [before, after]] of Object.entries(stories(use))) {
            const title = `${name}: ${story}`;
            if (!title.includes(wanted)) { continue; }
            const p = new Project('bookshop', { ha });
            try {
                p.schema(before);
                const base = p.mig('baseline', '1.0.0', '--no-llm');
                if (base.code) { console.log(`?? ${title}: no baseline: ${(red(base.out) || base.out.trim()).slice(0, 260)}`); continue; }
                p.release('1.0.0', { prove: false });
                p.schema(after);
                const make = p.mig('make', '--batch', '--no-llm');
                const folder = path.join(p.home, 'migrations');
                const todo = [];
                for (const each of fs.readdirSync(folder)) {
                    const file = path.join(folder, each);
                    const text = fs.readFileSync(file, 'utf8');
                    todo.push(...text.split('\n').filter(line => /^ *todo:/.test(line)).map(line => line.trim().slice(0, 170)));
                    fs.writeFileSync(file, text.replace(/^ *todo:.*\n(?: {8,}.*\n)*/gm, ''));
                }
                const proof = p.mig('test');
                let customer = '';
                try {
                    p.release('1.1.0', { prove: false });
                    const c = await new Customer(server, p, title).install('1.0.0', "insert into book (id, isbn) values (1, 'a1')");
                    for (const word of ha ? ['start', 'finish'] : ['migrate']) { const r = await c.command(word, '1.1.0'); if (r.code) { customer = `${word} STOPS ${r.short.split(' | ')[0].slice(0, 220)}`; break; } }
                    customer ||= 'goes';
                } catch (error) { customer = `no release: ${error.message.replaceAll('\n', ' ').slice(0, 200)}`; }
                const good = proof.code === 0 && customer === 'goes';
                console.log(`${good ? '✔' : proof.code === 0 ? '✗✗' : '○'} ${title}: make ${make.code}${make.code > 1 ? ` ${red(make.out) || make.out.trim().slice(-220)}` : ''}; proof ${proof.code ? `RED ${red(proof.out)}` : 'green'}; server: ${customer}${good || !todo.length ? '' : `\n      ${todo.join('\n      ')}`}`);
            } catch (error) {
                console.log(`?? ${title}: ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
            } finally {
                p.done();
            }
        }
    }
} finally {
    await server.down();
}
