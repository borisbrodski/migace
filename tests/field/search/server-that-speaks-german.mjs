// server-that-speaks-german.mjs — lc_messages of the server is German. Nothing of MIG-Ace may hang on the English words of PostgreSQL: a lock that is
// not free, a part that fails, an index without blocking writes that fails half-way, a phase that is refused, a dry run, the check. Each situation
// is played on two databases of one server, one with English messages and one with German ones; what has to be the same is compared.
//   [V=18] MIG= RUNNER= node server-that-speaks-german.mjs [part of a name]
import { Customer, Project } from '../stories/book.mjs';
import { run, Server } from './play.mjs';

const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `germ-${process.pid}`);
const pause = ms => new Promise(done => setTimeout(done, ms));
const table = more => `create table book (id bigint primary key, title varchar(40)${more});\n`;
const unique = `${table(', pages integer')}create unique index book_title on book (title);\n`;
const parts = '  - pages:\n      do: alter table book add column pages integer\n\n  - title:\n      do: create unique index concurrently book_title on book (title)\n';
const rename = '  - ren:\n      column-rename: { table: book, from: title, to: name }\n      new-column:\n        - alter table book add column name varchar(40)\n';
const data = 'testdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n';
const good = "insert into book values (1, 'a'), (2, 'b')", twice = "insert into book values (1, 'a'), (2, 'a')";
const stories = {
    'goes': { rows: good, steps: [['status'], ['migrate'], ['migrate'], ['check']] },
    'an index fails at the rows, is repaired and run again': { rows: twice, steps: [['migrate'], ['status'], ['check', '1.0.0'], ['sql', "update book set title = 'b' where id = 2"], ['migrate'], ['check']] },
    'a lock is not free, for a while': { rows: good, hold: 6, steps: [['migrate'], ['check']] },
    'a lock is not free, and two tries are allowed': { rows: good, hold: 12, more: ['--param', 'lock_attempts=2', '--param', 'lock_pause=1s'], steps: [['migrate'], ['status'], ['wait'], ['migrate'], ['check']] },
    'an empty database without the word for it': { empty: true, steps: [['migrate'], ['status'], ['check']] },
    'a rename in two phases, the rows differ': { ha: true, rows: good, steps: [['finish'], ['start'], ['sql', "set session_replication_role = replica; update book set title = 'x' where id = 1"], ['finish'], ['sql', "update book set name = title where id = 1"], ['finish'], ['check']] },
};
await server.up();
let bad = 0;
try {
    await run('podman', ['exec', server.box, 'sh', '-c', 'localedef -i de_DE -c -f UTF-8 de_DE.UTF-8']);
    await run('podman', ['restart', '-t', '5', server.box]);
    for (let i = 0; i < 40; i++) { await pause(500); await server.address(); if ((await server.psql('postgres', 'select 1')).code === 0) { break; } }
    for (const [name, story] of Object.entries(stories).filter(([each]) => each.includes(wanted))) {
        const p = new Project('bookshop', { ha: story.ha === true });
        try {
            p.schema(table('')).baseline('1.0.0').release('1.0.0', { prove: false });
            p.schema(story.ha ? 'create table book (id bigint primary key, name varchar(40));\n' : unique);
            p.snippet('20280101-0900', 'change', story.ha ? rename : parts, { data });
            p.release('1.1.0', { prove: false });
            for (const by of ['runner', 'psql']) {
                const seen = {};
                for (const language of ['C', 'de_DE.UTF-8']) {
                    const c = new Customer(server, p, name);
                    await server.sql('postgres', `create database ${c.db}`);
                    await server.sql('postgres', `alter database ${c.db} set lc_messages = '${language}'`);
                    if (!story.empty) { const first = await c.command('migrate', '1.0.0', { install: true }); if (first.code) { throw new Error(first.short); } await c.sql(story.rows); }
                    const held = story.hold && server.psql(c.db, `begin; lock table book in access share mode; select pg_sleep(${story.hold}); commit`);
                    await pause(held ? 400 : 0);
                    const said = [], words = [];
                    for (const [word, what] of story.steps) {
                        if (word === 'sql') { const r = await server.psql(c.db, what); said.push(`sql ${r.code}`); continue; }
                        if (word === 'wait') { await held; continue; }
                        // status and check are of the runner alone.
                        const r = await c.command(word, what ?? '1.1.0', { by: ['status', 'check'].includes(word) ? 'runner' : by, ...(by === 'runner' && !['status', 'check'].includes(word) ? { more: story.more ?? [] } : {}) });
                        said.push(`${word} ${r.code}`); words.push(r.out);
                    }
                    await held;
                    const ledger = (await server.psql(c.db, "select string_agg(outcome, ',' order by id) from mig_run")).out.trim().replace(/^(ERROR|FEHLER)[^]*/, 'none');
                    const states = (await server.psql(c.db, "select string_agg(indexrelid::regclass || ' ' || indisvalid, ',' order by 1) from pg_index where indrelid = 'book'::regclass")).out.trim().replace(/^(ERROR|FEHLER)[^]*/, 'none');
                    // The sentences of MIG-Ace, without numbers and times: those that one language has and the other has not.
                    const own = new Set(words.join('\n').split('\n').map(line => line.replace(/^psql:[^ ]* *(NOTICE|HINWEIS|ERROR|FEHLER|WARNING|WARNUNG): */, '').replace(/\d+/g, '#').replace(/c#/g, 'DB').trim()).filter(line => line && !/jdbc:|process #|s#:/.test(line)));
                    seen[language] = { key: `${said.join(', ')} | runs ${ledger} | indexes ${states}`, own, german: /[äöüß]|konnte|Schlüssel|existiert/.test(words.join('\n')) };
                }
                const [english, german] = Object.values(seen), same = english.key === german.key; bad += same ? 0 : 1;
                const only = (a, b) => [...a.own].filter(line => !b.own.has(line)).map(line => line.slice(0, 190));
                console.log(`${same ? '✔' : '✗'} ${name}, by ${by}: ${same ? english.key : `English: ${english.key}\n      German: ${german.key}`}\n      German words seen: ${german.german}; lines only in English: ${only(english, german).slice(0, 5).join(' ¦ ') || 'none'}\n      lines only in German: ${only(german, english).slice(0, 5).join(' ¦ ') || 'none'}`);
            }
        } catch (error) {
            console.log(`?? ${name}: ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
        } finally {
            p.done();
        }
    }
} finally {
    await server.down();
}
console.log(`${bad} with a difference`);
