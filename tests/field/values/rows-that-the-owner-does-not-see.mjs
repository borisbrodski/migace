// rows-that-the-owner-does-not-see.mjs — one table for many tenants, with "force row level security": also the owner of the table sees only
// the rows of the tenant that the session names, and a session that names none sees no row, without an error. The run connects as the owner,
// who is no superuser. Do the data parts, the copy of a rename and the look of finish reach every row?
//   [V=18] MIG= RUNNER= node rows-that-the-owner-does-not-see.mjs [part of a name]
import { Customer, Project } from '../stories/book.mjs';
import { run, Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `unseen-${process.pid}`);
const table = columns => `create table book (id bigint primary key, tenant varchar(10) not null, ${columns});\n`;
const data = "testdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n";
const stories = {
    'a data part in one statement': { columns: ['isbn varchar(40)', 'isbn varchar(40)'], parts: "  - up:\n      do: update book set isbn = upper(isbn) where isbn is not null\n", read: 'isbn', right: '1=A 2=B 3=C' },
    'a data part with batch': { columns: ['isbn varchar(40)', 'isbn varchar(40)'], parts: "  - up:\n      do: update book set isbn = upper(isbn) where isbn is not null\n      batch: 2 by id\n", read: 'isbn', right: '1=A 2=B 3=C' },
    'a column filled from another, which goes': { columns: ['isbn varchar(40)', 'code varchar(40)'], parts: "  - add:\n      do: alter table book add column code varchar(40)\n\n  - fill:\n      do: update book set code = isbn\n\n  - gone:\n      do: alter table book drop column isbn\n", read: 'code', right: '1=a 2=b 3=c' },
    'the same with verify-after on the copy': { columns: ['isbn varchar(40)', 'code varchar(40)'], parts: "  - add:\n      do: alter table book add column code varchar(40)\n\n  - fill:\n      do: update book set code = isbn\n      verify-after:\n        - none: book.code is null and book.isbn is not null\n\n  - gone:\n      do: alter table book drop column isbn\n", read: 'code', right: '1=a 2=b 3=c' },
    'a column that becomes mandatory': { columns: ['isbn varchar(40)', 'isbn varchar(40) not null'], parts: "  - fill:\n      do: update book set isbn = 'none' where isbn is null\n\n  - must:\n      do: alter table book alter column isbn set not null\n", read: 'isbn', right: '1=a 2=b 3=none', empty: true },
    'a rename in two phases': { ha: true, columns: ['isbn varchar(40)', 'code varchar(40)'], parts: "  - ren:\n      column-rename: { table: book, from: isbn, to: code }\n      new-column:\n        - alter table book add column code varchar(40)\n", read: 'code', right: '1=a 2=b 3=c' },
};
const red = out => out.split('\n').filter(line => /✗|ERROR|error:/.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 300);

await server.up();
try {
    await server.sql('postgres', "create role shop login password 'made-up-for-the-play'");
    // What a host can set at the role before the run.
    const settings = { 'enable only': '', 'force': '', 'force, the role has "row_security = off"': 'alter role shop set row_security = off', 'force, the role has "bypassrls"': 'alter role shop reset row_security; alter role shop bypassrls' };
    for (const [setting, sql] of Object.entries(settings)) {
        const force = setting.startsWith('force');
        if (sql) { await server.sql('postgres', sql); }
        for (const [name, story] of Object.entries(stories).filter(([each]) => each.includes(wanted))) {
            const p = new Project('bookshop', { ha: story.ha === true });
            try {
                p.schema(table(story.columns[0])).baseline('1.0.0').release('1.0.0', { prove: false });
                p.schema(table(story.columns[1]));
                p.snippet('20280101-0900', 'change', story.parts, { data });
                const proof = p.mig('test');
                p.release('1.1.0', { prove: false });
                const c = new Customer(server, p, name);
                await server.sql('postgres', `create database ${c.db} owner shop`);
                const command = async (word, version, more = []) => {
                    const said = await run(process.env.RUNNER, [word, '--yes', ...more, '--url', server.url(c.db), '--user', 'shop', p.scripts[version]], { env: { MIGACE_PASSWORD: 'made-up-for-the-play' } });
                    return { code: said.code, short: said.out.split('\n').filter(line => /ERROR|FAILED|row|skipp/i.test(line)).slice(0, 2).join(' | ').slice(0, 300) };
                };
                await server.sql(c.db, 'alter schema public owner to shop');
                const install = await command('migrate', '1.0.0', ['--install']);
                if (install.code) { throw new Error(`install: ${install.short}`); }
                await server.sql(c.db, `insert into book values (1, 'north', 'a'), (2, 'south', 'b'), (3, 'south', ${story.empty ? 'null' : "'c'"})`);
                await server.sql(c.db, `alter table book enable row level security; ${force ? 'alter table book force row level security;' : ''} create policy own on book using (tenant = current_setting('app.tenant', true))`);
                const said = [];
                for (const word of story.ha ? ['start', 'finish'] : ['migrate']) { const r = await command(word, '1.1.0'); said.push(`${word} ${r.code}${r.code ? ` ${r.short}` : ''}`); if (r.code) { break; } }
                const column = (await server.sql(c.db, `select attname from pg_attribute where attrelid = 'book'::regclass and attname = '${story.read}' and not attisdropped`)).trim() || 'isbn';
                const rows = (await server.sql(c.db, `select string_agg(id || '=' || coalesce(${column}, '-'), ' ' order by id) from book`)).trim();
                const good = rows === story.right;
                const stopped = /[1-9] /.test(said.at(-1).replace(/^\w+ /, '').slice(0, 2));
                console.log(`${good ? '✔' : stopped ? '○' : '✗'} ${setting}, ${name}: proof ${proof.code ? `RED ${red(proof.out)}` : 'green'}; ${said.join('; ')}; ${column}: ${rows}${good ? '' : ` in place of ${story.right}`}`);
            } catch (error) {
                console.log(`?? ${name}: ${error.message.replaceAll('\n', ' ').slice(0, 350)}`);
            } finally {
                p.done();
            }
        }
    }
} finally {
    await server.down();
}
