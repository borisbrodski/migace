// rows-that-pass-the-trigger.mjs — between the phases of a rename a trigger of MIG-Ace keeps the two columns the same. PostgreSQL does not fire
// an ordinary trigger for rows that arrive by logical replication, in a session with session_replication_role = replica, or where a load
// switched the triggers off. What is in the table after finish?
//   [V=18] MIG= RUNNER= node rows-that-pass-the-trigger.mjs
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Customer, Project } from '../stories/book.mjs';
import { run, Server } from '../search/play.mjs';

const server = new Server(Number(process.env.V ?? 18), `pass-${process.pid}`);
const firstError = out => (/ERROR: +(.*)/.exec(out)?.[1] ?? '').slice(0, 200);
const pause = ms => new Promise(done => setTimeout(done, ms));
const rows = "insert into book (id, isbn) values (3, 'c'); update book set isbn = 'a2' where id = 1";
const wanted = '1=a2 2=b 3=c';

async function restartWithLogical() {
    await server.sql('postgres', "alter system set wal_level = 'logical'");
    await run('podman', ['restart', '-t', '5', server.box]);
    for (let i = 0; i < 40; i++) { await pause(500); await server.address(); if ((await server.psql('postgres', 'select 1')).code === 0) { return; } }
    throw new Error('the server does not come back');
}

const ways = {
    'an ordinary session (the measure)': { write: c => server.psql(c.db, rows) },
    'logical replication from the head office': {
        before: async c => {
            await server.sql('postgres', `create database head_${c.db}`);
            await server.sql(`head_${c.db}`, "create table book (id bigint primary key, isbn varchar(20)); insert into book values (1, 'a'), (2, 'b'); create publication p for table book");
            await server.sql(`head_${c.db}`, `select pg_create_logical_replication_slot('s_${c.db}', 'pgoutput')`);
            await server.sql(c.db, `create subscription s connection 'dbname=head_${c.db} user=postgres' publication p with (create_slot = false, slot_name = 's_${c.db}', copy_data = false)`);
        },
        write: async c => { const r = await server.psql(`head_${c.db}`, rows); await pause(5000); return r; },
        log: async () => [...new Set((await run('podman', ['logs', '--tail', '40', server.box])).out.split('\n').filter(line => /ERROR/.test(line)).map(line => firstError(line)))].join(' | '),
        after: c => server.psql(c.db, 'alter subscription s disable; alter subscription s set (slot_name = none); drop subscription s'),
    },
    'a load with session_replication_role = replica': { write: c => server.psql(c.db, `set session_replication_role = replica; ${rows}`) },
    'a load that switches the triggers off and on': { write: c => server.psql(c.db, `alter table book disable trigger user; ${rows}; alter table book enable trigger user`) },
    'replication, and the host made the trigger "always"': {
        between: async c => {
            const trigger = (await c.sql("select tgname from pg_trigger where tgrelid = 'book'::regclass and tgname like 'mig_sync%'")).trim();
            await c.sql(`alter table book enable always trigger "${trigger}"`);
        },
        write: c => server.psql(c.db, `set session_replication_role = replica; ${rows}`),
    },
};

await server.up();
try {
    await restartWithLogical();
    for (const mandatory of [false, true]) {
        const schema = column => `create table book (id bigint primary key, ${column} varchar(20)${mandatory ? ' not null' : ''});\n`;
        const p = new Project('bookshop', { ha: true });
        p.schema(schema('isbn')).baseline('1.0.0').release('1.0.0', { prove: false });
        p.schema(schema('code'));
        p.mig('make', '--batch', '--no-llm');
        const folder = path.join(p.home, 'migrations');
        for (const name of fs.readdirSync(folder)) {
            const file = path.join(folder, name);
            fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^ *todo:.*\n(?: {8,}.*\n)*/gm, ''));
        }
        console.log(`#### the column is ${mandatory ? 'mandatory' : 'one that may be empty'}; the proof: ${p.mig('test').code}`);
        p.release('1.1.0', { prove: false });
        for (const [name, way] of Object.entries(ways)) {
            const c = await new Customer(server, p, name).install('1.0.0', "insert into book values (1, 'a'), (2, 'b')");
            await way.before?.(c);
            const start = await c.command('start', '1.1.0');
            await way.between?.(c);
            const write = await way.write(c);
            const between = (await c.sql("select string_agg(id || '=' || coalesce(isbn, '-') || '/' || coalesce(code, '-'), ' ' order by id) from book")).trim();
            const refused = firstError(write.out) || await way.log?.() || '';
            const dry = await c.command('finish', '1.1.0', { dry: true });
            const finish = await c.command('finish', '1.1.0');
            await way.after?.(c);
            const column = finish.code ? 'isbn' : 'code';
            const last = (await c.sql(`select string_agg(id || '=' || coalesce(${column}, '-'), ' ' order by id) from book`)).trim();
            const check = (await c.command('check', '1.1.0')).code;
            console.log(`${last === wanted ? '✔' : '✗'} ${name}: start ${start.code}; between (old/new): ${between}${refused ? `; refused: ${refused}` : ''}\n      dry run of finish ${dry.code}${/differ|trigger|replica/i.test(dry.out) ? ' (says something)' : ', says nothing'}; finish ${finish.code}${finish.code ? ` ${finish.short.slice(0, 250)}` : ''}; check ${check}; after: ${last}`);
        }
        p.done();
    }
} finally {
    await server.down();
}
