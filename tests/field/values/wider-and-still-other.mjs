// wider-and-still-other.mjs — a change of a type that looks like a wider one, or like the same in another dress, and changes values all the same.
// What does mig make write, does it ask, is it proven, and what is in the rows afterwards?
//   [V=18] MIG= RUNNER= node wider-and-still-other.mjs [part of a name]
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `wider-${process.pid}`);
// from, to, a value that shows it
const changes = [
    ['integer', 'real', '16777217'], ['integer', 'double precision', '2147483647'], ['integer', 'numeric', '7'],
    ['bigint', 'double precision', '9007199254740993'], ['bigint', 'real', '9007199254740993'], ['bigint', 'numeric', '9007199254740993'],
    ['real', 'double precision', '0.1'], ['real', 'numeric', '0.12345679'], ['double precision', 'numeric', '0.12345678901234568'],
    ['numeric(20,4)', 'double precision', '1234567890123456.7891'], ['numeric(20,4)', 'real', '1234567.8901'],
    ['json', 'jsonb', `'{"b": 1, "a": 1, "a": 2}'`], ['jsonb', 'json', `'{"b": 1}'`], ['text', 'jsonb', `'{"b":1,  "a":2}'`],
    ['char(5)', 'varchar(5)', "'ab'"], ['char(5)', 'text', "'ab   '"], ['varchar(5)', 'char(5)', "'ab'"], ['varchar(5)', 'char(10)', "'ab '"],
    ['time with time zone', 'time', "'12:00+05'"], ['date', 'timestamp', "'2026-01-02'"], ['date', 'timestamptz', "'2026-01-02'"],
    ['inet', 'cidr', "'10.0.0.1/24'"], ['cidr', 'inet', "'10.0.0.0/24'"], ['timestamp(6)', 'timestamp(3)', "'2026-01-02 03:04:05.123456'"],
    ['text', 'bytea', "'a\\134b'"], ['uuid', 'varchar(36)', "'A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11'"], ['boolean', 'integer', 'true'], ['boolean', 'varchar(5)', 'true'],
];
const red = out => out.split('\n').filter(line => /✗|ERROR|error:/.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 220);

await server.up();
const count = {};
try {
    for (const [from, to, value] of changes) {
        const name = `${from} to ${to}`;
        if (!name.includes(wanted)) { continue; }
        const p = new Project('bookshop');
        try {
            p.schema(`create table book (id bigint primary key, v ${from});\n`).baseline('1.0.0').release('1.0.0', { prove: false });
            p.schema(`create table book (id bigint primary key, v ${to});\n`);
            const make = p.mig('make', '--batch', '--no-llm');
            const folder = path.join(p.home, 'migrations');
            const files = fs.readdirSync(folder).filter(each => each.endsWith('.yaml'));
            const text = files.map(each => fs.readFileSync(path.join(folder, each), 'utf8')).join('');
            const todo = (/^ *todo: *(.*(?:\n {8,}.*)*)/m.exec(text)?.[1] ?? '').replace(/\s+/g, ' ').slice(0, 260);
            const does = text.split('\n').filter(line => /alter (table|column)|using/.test(line) && !/todo/.test(line)).map(line => line.trim()).join(' ').slice(0, 130);
            const notes = make.out.split('\n').filter(line => /^ *!/.test(line)).map(line => line.trim()).join(' ').slice(0, 160);
            for (const each of files) { const file = path.join(folder, each); fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^ *todo:.*\n(?: {8,}.*\n)*/gm, '')); }
            const proof = p.mig('test');
            let rows = '', same = false;
            if (/\?\s*$/m.test(text) && proof.code) { rows = 'nothing to run: the statement is left to the developer'; } else {
                p.release('1.1.0', { prove: false });
                const c = await new Customer(server, p, name).install('1.0.0', `insert into book values (1, ${value})`);
                const before = (await c.sql('select v::text from book')).replace(/\n$/, '');
                const said = await c.command('migrate', '1.1.0');
                const after = (await c.sql('select v::text from book')).replace(/\n$/, '');
                same = before === after;
                rows = said.code ? `run ${said.code} ${said.short.slice(0, 160)}` : `[${before}] is now [${after}]`;
            }
            const mark = todo || notes ? (same ? 'asks' : 'asks') : rows.startsWith('[') && !same ? '✗ SILENT' : 'silent, the same value';
            count[mark] = (count[mark] ?? 0) + 1;
            console.log(`${mark}: ${name}: ${rows}; proof ${proof.code ? `RED ${red(proof.out)}` : 'green'}${todo ? `\n      todo: ${todo}` : ''}${notes ? `\n      ${notes}` : ''}${mark.startsWith('✗') ? `\n      ${does}` : ''}`);
        } catch (error) {
            console.log(`?? ${name}: ${error.message.replaceAll('\n', ' ').slice(0, 250)}`);
        } finally {
            p.done();
        }
    }
} finally {
    await server.down();
}
console.log(JSON.stringify(count));
