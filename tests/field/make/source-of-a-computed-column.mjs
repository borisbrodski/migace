// source-of-a-computed-column.mjs — "twice" is computed from "price". Both go in one release, or the price gets a wider type.
// What does mig make write, is it proven, and is the order by hand?
//   MIG= RUNNER= node source-of-a-computed-column.mjs
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const server = new Server(Number(process.env.V ?? 18), `soac-${process.pid}`);
const table = (type, kind = 'stored') => `create table book (id bigint primary key${type ? `, price ${type}, twice bigint generated always as (price * 2) ${kind}` : ''}, title varchar(40));\n`;
const red = out => out.split('\n').filter(line => /✗|ERROR|error:|Proven/.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 300);
const gone = "  - twice-gone:\n      do: alter table book drop column twice\n\n  - price-gone:\n      do: alter table book drop column price\n";
const wider = kind => `  - twice-gone:\n      do: alter table book drop column twice\n\n  - price-wider:\n      do: alter table book alter column price type bigint\n\n  - twice-again:\n      native:\n        postgresql: alter table book add column twice bigint generated always as (price * 2) ${kind}\n`;
const stories = {
    'both go': [table('integer'), table(null), gone],
    'both go, a virtual one': [table('integer', 'virtual'), table(null), gone],
    'the source gets wider': [table('integer'), table('bigint'), wider('stored')],
    'the source of a virtual one gets wider': [table('integer', 'virtual'), table('bigint', 'virtual'), wider('virtual')],
};
await server.up();
try {
    for (const ha of [false, true]) {
        for (const [name, [before, after, hand]] of Object.entries(stories)) {
            const p = new Project('bookshop', { ha });
            try {
                p.schema(before).baseline('1.0.0').release('1.0.0', { prove: false });
                p.schema(after);
                const make = p.mig('make', '--batch', '--no-llm');
                const folder = path.join(p.home, 'migrations');
                const files = fs.readdirSync(folder);
                const text = files.map(each => fs.readFileSync(path.join(folder, each), 'utf8')).join('\n');
                const parts = text.split('\n').filter(line => /^ *(do|todo|postgresql|phase):/.test(line)).map(line => line.trim().slice(0, 190));
                console.log(`== ${ha ? 'rolling' : 'plain'}, ${name}\n   make ${make.code}:\n      ${parts.join('\n      ')}\n   its proof: ${red(p.mig('test').out)}`);
                for (const each of files) { fs.rmSync(path.join(folder, each)); }
                p.snippet('20280101-0900', 'hand', hand, { data: 'testdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n' });
                const proof = p.mig('test');
                console.log(`   by hand: ${red(proof.out)}`);
                if (!proof.code) {
                    p.release('2.0.0', { prove: false });
                    const c = await new Customer(server, p, name).install('1.0.0', "insert into book (id, price, title) values (1, 3, 'a')");
                    const said = [];
                    for (const word of ha ? ['start', 'finish'] : ['migrate']) { said.push(`${word} ${(await c.command(word, '2.0.0')).code}`); }
                    console.log(`   on a server: ${said.join(', ')}; ${(await c.sql('select to_jsonb(book) from book')).trim()}`);
                }
            } catch (error) {
                console.log(`   ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
            } finally {
                p.done();
            }
        }
    }
} finally {
    await server.down();
}
