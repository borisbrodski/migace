// the-time-of-the-last-change.mjs — "updated_at" is set by a trigger for every update, as in most applications. A release changes another column of
// the table. Which rows say afterwards that they were changed today, and does the proof or a dry run say a word?
//   [V=18] MIG= RUNNER= node the-time-of-the-last-change.mjs [part of a name]
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `touch-${process.pid}`);
const trigger = when => `create function touch() returns trigger language plpgsql as $$ begin ${when}new.updated_at := now(); ${when ? 'end if; ' : ''}return new; end $$;\ncreate trigger touch before update on book for each row execute function touch();\n`;
const table = (columns, t = trigger('')) => `create table book (id bigint primary key, ${columns}, updated_at timestamptz not null default now());\n${t}`;
const data = 'testdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n';
const rename = '  - ren:\n      column-rename: { table: book, from: isbn, to: code }\n      new-column:\n        - alter table book add column code varchar(40)\n';
// As the page advises for a trigger that records changes: it leaves a row alone when only the new column changed.
const careful = trigger("if (to_jsonb(new) - 'code') is distinct from (to_jsonb(old) - 'code') or not (to_jsonb(new) ? 'isbn') then ");
const stories = {
    'a rename, without rolling upgrades': { schemas: ['isbn varchar(40)', 'code varchar(40)'], parts: rename },
    'a rename, rolling': { ha: true, schemas: ['isbn varchar(40)', 'code varchar(40)'], parts: rename },
    'a rename, rolling, the trigger as the page advises': { ha: true, trigger: careful, schemas: ['isbn varchar(40)', 'code varchar(40)'], parts: rename },
    'a wider type': { schemas: ['pages integer', 'pages bigint'], parts: '  - t:\n      do: alter table book alter column pages type bigint\n' },
    'a new mandatory column with a default': { schemas: ['isbn varchar(40)', "isbn varchar(40), lang varchar(2) not null default 'en'"], parts: "  - a:\n      do: alter table book add column lang varchar(2) not null default 'en'\n" },
    'a data part': { schemas: ['isbn varchar(40)', 'isbn varchar(40)'], parts: '  - u:\n      do: update book set isbn = upper(isbn) where id = 1\n' },
};
await server.up();
try {
    for (const [name, story] of Object.entries(stories).filter(([each]) => each.includes(wanted))) {
        const p = new Project('bookshop', { ha: story.ha === true });
        try {
            p.schema(table(story.schemas[0], story.trigger)).baseline('1.0.0').release('1.0.0', { prove: false });
            p.schema(table(story.schemas[1], story.trigger));
            p.snippet('20280101-0900', 'change', story.parts, { data });
            const proof = p.mig('test');
            const words = proof.out.split('\n').filter(line => /✗|ERROR|updated_at|touch|fires|trigger/i.test(line)).map(line => line.trim()).slice(0, 2).join(' | ').slice(0, 260);
            p.release('1.1.0', { prove: false });
            const c = await new Customer(server, p, name).install('1.0.0', `insert into book values (1, ${story.schemas[0].startsWith('pages') ? 1 : "'a'"}, '2020-05-01'), (2, ${story.schemas[0].startsWith('pages') ? 2 : "'b'"}, '2021-06-01')`);
            const said = [];
            for (const word of story.ha ? ['start', 'finish'] : ['migrate']) {
                const dry = await c.command(word, '1.1.0', { dry: true });
                const r = await c.command(word, '1.1.0');
                const lines = `${dry.out}\n${r.out}`.split('\n').filter(line => /updated_at|touch|trigger/i.test(line) && !/trigger of MIG-Ace/.test(line));
                said.push(`${word} ${r.code}${lines.length ? ` (${lines[0].trim().slice(0, 160)})` : ''}`);
            }
            const today = (await c.sql("select coalesce(string_agg(id::text, ', ' order by id) filter (where updated_at > now() - interval '1 day'), 'none') from book")).trim();
            console.log(`${today === 'none' ? '✔' : name === 'a data part' && today === '1' ? '✔' : '✗'} ${name}: proof ${proof.code ? 'RED' : 'green'}${words ? `: ${words}` : ', says nothing'}; ${said.join(', ')}; "changed today": ${today}`);
        } catch (error) {
            console.log(`?? ${name}: ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
        } finally {
            p.done();
        }
    }
} finally {
    await server.down();
}
