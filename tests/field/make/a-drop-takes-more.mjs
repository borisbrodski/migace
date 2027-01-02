// a-drop-takes-more.mjs — PostgreSQL drops with a column what names it: an index over two columns, a check over two, a partial index.
// schema/ still wants something in its place, or the developer forgot. What does mig make write, and does the proof see what went along?
//   KEEP=1 MIG= node a-drop-takes-more.mjs
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Project } from '../stories/book.mjs';

const table = (columns, rest = '', after = '') => `create table t (id bigint primary key, ${columns}${rest});\n${after}`;
const W = {
    'unique over two, one goes, the other stays unique': [table('a integer, b integer', ', constraint u unique (a, b)'), table('a integer', ', constraint u unique (a)')],
    'unique over two, one goes, no rule is left': [table('a integer, b integer', ', constraint u unique (a, b)'), table('a integer')],
    'an index over two, one goes, an index on the other': [table('a integer, b integer', '', 'create index ix on t (a, b);\n'), table('a integer', '', 'create index ix on t (a);\n')],
    'a check over two, one goes, a check on the other': [table('a integer, b integer', ', constraint k check (a > 0 and b > 0)'), table('a integer', ', constraint k check (a > 0)')],
    'a partial index whose condition goes': [table('a integer, gone boolean', '', 'create unique index ux on t (a) where not gone;\n'), table('a integer', '', 'create unique index ux on t (a);\n')],
    'included columns': [table('a integer, b integer', '', 'create unique index ux on t (a) include (b);\n'), table('a integer', '', 'create unique index ux on t (a);\n')],
};
const interesting = /do:|phase|todo|: \{|postgresql:/;

for (const ha of [false, true]) {
    for (const [name, [before, after]] of Object.entries(W)) {
        const p = new Project('bookshop', { ha });
        try {
            p.schema(before).baseline('1.0.0');
            if (ha) { p.release('1.0.0', { prove: false }); }
            p.schema(after);
            p.mig('make', '--batch', '--no-llm');
            const folder = path.join(p.home, 'migrations');
            const file = path.join(folder, fs.readdirSync(folder).find(each => each.endsWith('.yaml')));
            const text = fs.readFileSync(file, 'utf8');
            const parts = text.slice(text.indexOf('parts:') + 7, text.indexOf('testdata')).split('\n').filter(line => interesting.test(line)).map(line => line.trim().slice(0, 130));
            fs.writeFileSync(file, text.replace(/^ *todo:.*\n(?: {8,}.*\n)*/gm, ''));
            const proof = p.mig('test');
            console.log(`${proof.code ? 'RED   ' : 'proven'} ${ha ? 'rolling' : 'plain'}, ${name}`);
            for (const line of parts) { console.log(`        ${line}`); }
            if (proof.code) { console.log(`        ! ${proof.out.split('\n').filter(line => /✗|ERROR|error:/.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 300)}`); }
        } catch (error) {
            console.log(`${name}: ${error.message.slice(0, 250)}`);
        } finally {
            p.done();
        }
    }
}
