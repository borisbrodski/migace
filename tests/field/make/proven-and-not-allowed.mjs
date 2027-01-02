// proven-and-not-allowed.mjs — the proof runs as a superuser; the page of the rights says that no user of MIG-Ace has to be one. Parts and objects that
// PostgreSQL allows a superuser alone: does the build or the proof say so, and what does a host see whose run has the ordinary owner of the schema?
//   [V=18] MIG= RUNNER= node proven-and-not-allowed.mjs [part of a name]
import { Customer, Project } from '../stories/book.mjs';
import { run, Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '', { RUNNER } = process.env;
const server = new Server(Number(process.env.V ?? 18), `righ-${process.pid}`);
const table = 'create table category (id bigint primary key);\ncreate table book (id bigint primary key, title varchar(40), category_id bigint references category (id));\n';
const native = sql => `  - change:\n      native:\n        postgresql: ${sql}\n`;
const fn = more => `create function shout(t text) returns text language sql immutable ${more} as $$ select upper(t) $$;\n`;
const stories = {
    'an ordinary part (the measure)': { part: native('update book set title = upper(title)') },
    'disable trigger user': { part: native('alter table book disable trigger user') },
    'disable trigger all': { part: native('alter table book disable trigger all') },
    'session_replication_role in a do block': { part: '  - change:\n      native:\n        postgresql: |\n          do $$ begin\n            set local session_replication_role = replica;\n            update book set title = upper(title);\n          end $$\n' },
    'a function that is leakproof': { object: fn('leakproof') },
    'a function with "security definer"': { object: fn('security definer') },
    'a function with "set session_replication_role"': { object: "create function quiet() returns void language plpgsql set session_replication_role = 'replica' as $$ begin update book set title = title; end $$;\n" },
    'an event trigger': { object: "create function note_ddl() returns event_trigger language plpgsql as $$ begin end $$;\ncreate event trigger note_ddl on ddl_command_end execute function note_ddl();\n" },
    'a publication for a table': { object: 'create publication books for table book;\n' },
    'a publication for all tables': { object: 'create publication books for all tables;\n' },
    'an extension that is trusted': { object: 'create extension if not exists pg_trgm;\n' },
    'a function that reads a file': { object: "create function read_it() returns text language sql as $$ select pg_read_file('postgresql.conf') $$;\n" },
};
const red = out => out.split('\n').filter(line => /✗|ERROR|error:|warning:|not compared/.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 300);
await server.up();
try {
    await server.sql('postgres', "create role shop_owner login password 'owner'");
    for (const [name, { part, object = '' }] of Object.entries(stories).filter(([each]) => each.includes(wanted))) {
        const p = new Project('bookshop');
        try {
            p.schema(table).baseline('1.0.0').release('1.0.0', { prove: false });
            p.schema(table + (object || 'create function nothing() returns integer language sql as $$ select 1 $$;\n'));
            if (part) { p.snippet('20280101-0900', 'change', part, { data: 'testdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n' }); }
            const proof = p.mig('test'), notes = red(proof.out);
            const said = [];
            try { p.release('1.1.0', { prove: false }); } catch (error) { console.log(`· ${name}: the build refuses it: ${error.message.slice(0, 260)}`); continue; }
            for (const user of ['postgres', 'shop_owner']) {
                const c = new Customer(server, p, name); await server.sql('postgres', `create database ${c.db} owner ${user}`);
                const go = async (word, version, ...more) => run(RUNNER, [word, '--yes', ...more, '--url', server.url(c.db), '--user', user, p.scripts[version]], { env: { MIGACE_PASSWORD: user === 'postgres' ? server.password : 'owner', JAVA_OPTS: '-Xmx200m' } });
                const first = await go('migrate', '1.0.0', '--install');
                if (first.code) { said.push(`${user}: 1.0.0 is not installed ${first.out.slice(-200)}`); continue; }
                await c.sql("insert into category values (1); insert into book values (1, 'a', 1)");
                const dry = await go('migrate', '1.1.0', '--dry-run'), r = await go('migrate', '1.1.0');
                said.push(`${user}: ${r.code ? `STOPS (dry run ${dry.code}) ${r.out.split('\n').filter(line => /FAILED|ERROR|denied|superuser|owner/.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 260)}` : 'goes'}`);
            }
            const gap = !proof.code && said[1]?.includes('STOPS') && said[0].endsWith('goes');
            console.log(`${gap ? '✗' : '✔'} ${name}: proof ${proof.code ? 'RED' : 'green'}${notes ? ` (${notes})` : ''}\n      ${said.join('\n      ')}`);
        } catch (error) {
            console.log(`?? ${name}: ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
        } finally {
            p.done();
        }
    }
} finally {
    await server.down();
}
