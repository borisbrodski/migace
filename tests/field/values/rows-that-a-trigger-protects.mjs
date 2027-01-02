// rows-that-a-trigger-protects.mjs — a book that is archived may not change: a trigger of schema/ gives back null, and PostgreSQL leaves the row
// as it is without an error. Or it raises one. Or a rule does nothing in place of the update. Then the values of a column move to another.
//   [V=18] MIG= RUNNER= node rows-that-a-trigger-protects.mjs [part of a name]
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `prot-${process.pid}`);
const table = column => `create table book (id bigint primary key, archived boolean not null, ${column} varchar(40));\n`;
const trigger = body => `create function keep_archived() returns trigger language plpgsql as $$ begin if old.archived then ${body}; end if; return new; end $$;\ncreate trigger keep_archived before update on book for each row execute function keep_archived();\n`;
const guards = {
    'the trigger gives back null': { schema: trigger('return null') },
    'the trigger raises an error': { schema: trigger("raise exception 'book % is archived', old.id") },
    'a trigger of the host gives back null': { host: trigger('return null') },
    'a rule of the host does nothing instead': { host: 'create rule keep_archived as on update to book where old.archived do instead nothing' },
};
const data = "testdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n";
const changes = {
    'fill and drop in one release': { parts: '  - add:\n      do: alter table book add column code varchar(40)\n\n  - fill:\n      do: update book set code = isbn\n\n  - gone:\n      do: alter table book drop column isbn\n' },
    'a rename in two phases': { ha: true, parts: '  - ren:\n      column-rename: { table: book, from: isbn, to: code }\n      new-column:\n        - alter table book add column code varchar(40)\n' },
};
const red = out => out.split('\n').filter(line => /✗|ERROR|error:/.test(line)).slice(0, 3).map(line => line.trim()).join(' | ').slice(0, 420);

await server.up();
try {
    for (const [change, { parts, ha = false }] of Object.entries(changes)) {
        for (const [guard, { schema = '', host }] of Object.entries(guards)) {
            const title = `${change}, ${guard}`;
            if (!title.includes(wanted)) { continue; }
            const p = new Project('bookshop', { ha });
            try {
                p.schema(table('isbn') + schema).baseline('1.0.0').release('1.0.0', { prove: false });
                p.schema(table('code') + schema);
                p.snippet('20280101-0900', 'change', parts, { data });
                const proof = p.mig('test');
                p.release('1.1.0', { prove: false });
                const c = await new Customer(server, p, title).install('1.0.0', "insert into book values (1, false, 'a'), (2, true, 'b'), (3, true, 'c')");
                if (host) { await c.sql(host); }
                const said = [];
                for (const word of ha ? ['start', 'finish'] : ['migrate']) { const r = await c.command(word, '1.1.0'); said.push(`${word} ${r.code}${r.code ? ` ${r.short.slice(0, 330)}` : ''}`); if (r.code) { break; } }
                const columns = (await c.sql("select string_agg(attname, ',' order by attnum) from pg_attribute where attrelid = 'book'::regclass and attnum > 2 and not attisdropped")).trim();
                const rows = (await c.sql(`select string_agg(id || '=' || ${columns.split(',').map(each => `coalesce(${each}, '-')`).join(" || '/' || ")}, ' ' order by id) from book`)).trim();
                const lost = !columns.includes('isbn') && rows !== '1=a 2=b 3=c';
                console.log(`${lost ? '✗ LOST' : rows === '1=a 2=b 3=c' && !columns.includes('isbn') ? '✔' : '○ stops'} ${title}\n      proof ${proof.code ? `RED ${red(proof.out)}` : 'green'}; ${said.join('; ')}\n      (${columns}) ${rows}`);
                if (!lost && columns.includes('isbn') && columns.includes('code')) {
                    await server.psql(c.db, 'update book set code = isbn where code is distinct from isbn');
                    const again = await c.command('finish', '1.1.0');
                    console.log(`      as the message says, "make them the same", then finish: ${again.code}`);
                    await server.psql(c.db, 'alter table book disable trigger keep_archived; update book set code = isbn where code is distinct from isbn; alter table book enable trigger keep_archived');
                    const third = await c.command(ha ? 'finish' : 'migrate', '1.1.0');
                    console.log(`      the same with the trigger switched off: ${third.code}; ${third.code ? '' : (await c.sql("select string_agg(id || '=' || coalesce(code, '-'), ' ' order by id) from book")).trim()}`);
                }
            } catch (error) {
                console.log(`?? ${title}: ${error.message.replaceAll('\n', ' ').slice(0, 350)}`);
            } finally {
                p.done();
            }
        }
    }
} finally {
    await server.down();
}
