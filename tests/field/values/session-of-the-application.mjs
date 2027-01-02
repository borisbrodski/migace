// session-of-the-application.mjs — the trigger of a rename (book.worth becomes amount) fires in the session of the application, with its role, its rights
// and its settings. An application that may do little, and one whose settings print values another way, write between start and finish, in very small
// changes too. The measure is the same session and statement in a table with one column. Same outcome, same value in both columns and after finish?
//   [V=18] MIG= RUNNER= node session-of-the-application.mjs [part of a name]
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '', version = Number(process.env.V ?? 18);
const server = new Server(version, `sess-${process.pid}`);
// type: [the value of before, the one that the application writes]
const types = {
    'double precision': ['1', '1.0000000000000002'], real: ['1', '1.0000001'], 'numeric(12,2)': ['1.5', '1.51'], interval: ["'1 day'", "'24 hours'"],
    timestamptz: ["'2027-10-31 00:30:00+00'", "'2027-10-31 01:30:00+00'"], bytea: ["'\\x01'", "'\\x0102'"], money: ["'1.50'::numeric::money", "'1.51'::numeric::money"],
    jsonb: [`'{"a": 1}'`, `'{"a": 1.0}'`], 'varchar(40)': ["'a'", "'A '"], xml: ["'<a/>'::xml", "'<a></a>'::xml"],
};
const all = Object.keys(types), floats = ['double precision', 'real'];
// set: what the session says first; grants: what its role may do with the table, $ is the column that the version knows.
const sessions = {
    'nothing special': { types: all },
    'extra_float_digits 0': { types: floats, set: 'set extra_float_digits = 0' },
    'extra_float_digits -5': { types: floats, set: 'set extra_float_digits = -5' },
    'intervalstyle and datestyle': { types: ['interval', 'timestamptz'], set: "set intervalstyle = 'sql_standard'; set datestyle = 'SQL, DMY'; set timezone = 'Europe/Berlin'" },
    'bytea_output escape': { types: ['bytea'], set: "set bytea_output = 'escape'" },
    'xmloption document': { types: ['xml'], set: 'set xmloption = document' },
    'an empty search_path': { types: all, set: "set search_path = ''" },
    'serializable': { types: ['varchar(40)'], set: "set default_transaction_isolation = 'serializable'" },
    'another meaning of a name in plpgsql': { types: ['varchar(40)'], set: 'set plpgsql.variable_conflict = use_column' },
    'null equals null': { types: ['varchar(40)'], set: 'set transform_null_equals = on' },
    'a role with rights on the table': { types: ['varchar(40)'], role: true, grants: 'select, insert, update' },
    'a role with rights on its columns alone': { types: ['varchar(40)'], role: true, grants: 'select (id, $), insert (id, $), update ($)' },
    'a role, and functions are nobody\'s': { types: ['varchar(40)', 'jsonb'], role: true, grants: 'select, insert, update', hard: true },
};
const table = (type, column) => `create table book (id bigint primary key, ${column} ${type});\n`;
const show = (type, column) => `select string_agg(id || ' ' || coalesce(encode(${type === 'xml' ? `convert_to(${column}::text, 'UTF8')` : type === 'money' ? `convert_to(${column}::numeric::text, 'UTF8')` : type === 'jsonb' || type.startsWith('varchar') ? `convert_to(${column}::text, 'UTF8')` : type.startsWith('numeric') || type === 'interval' ? `convert_to(${column}::text, 'UTF8')` : type === 'bytea' ? column : type === 'real' ? `float4send(${column})` : type === 'timestamptz' ? `timestamptz_send(${column})` : `float8send(${column})`}, 'hex'), '-'), ' | ' order by id) from public.book`;
const word = r => r.code ? `refused: ${(/ERROR: *([^\n]*)/.exec(r.out)?.[1] ?? r.out).slice(0, 110)}` : 'goes';
await server.up();
let bad = 0, played = 0;
try {
    await server.sql('postgres', 'create role shop');
    for (const type of all) {
        const mine = Object.entries(sessions).filter(([name, each]) => each.types.includes(type) && name.includes(wanted));
        if (!mine.length) { continue; }
        const [first, second] = types[type], p = new Project('bookshop', { ha: true });
        try {
            p.schema(table(type, 'worth')).baseline('1.0.0').release('1.0.0', { prove: false });
            p.schema(table(type, 'amount'));
            p.snippet('20280101-0900', 'ren', `  - ren:\n      column-rename: { table: book, from: worth, to: amount }\n      new-column:\n        - alter table book add column amount ${type}\n`, { data: `testdata:\n  - table: book\n    fill: all\n${['interval', 'money', 'xml'].includes(type) ? `    row: { amount: ${{ interval: "'1 day'", money: "'1.50'", xml: "'<a/>'" }[type]} }\n` : ''}  - table: book\n    fill: required\n` });
            const proof = p.mig('test'); p.release('1.1.0', { prove: false });
            console.log(`${type}: proof ${proof.code ? 'RED' : 'green'}`); if (proof.code) { console.log(`${type}: proof RED ${proof.out.split('\n').filter(line => /✗|ERROR|error/.test(line)).slice(0, 2).join(' | ').slice(0, 260)}`); }
            const rows = column => `insert into book (id, ${column}) values (1, ${first}), (2, null), (3, ${first})`;
            for (const [name, session] of mine) {
                for (const column of ['worth', 'amount']) {
                    const rights = session.role ? `grant usage on schema public to shop; grant ${session.grants.replaceAll('$', column)} on book to shop;` : '';
                    const hard = session.hard ? 'alter default privileges revoke execute on functions from public; revoke create on schema public from public;' : '';
                    const write = `${session.set ?? 'select 1'}; ${session.role ? 'set role shop;' : ''} update public.book set ${column} = ${second} where id = 1; update public.book set ${column} = ${second} where id = 2; update public.book set ${column} = null where id = 3; insert into public.book (id, ${column}) values (4, ${second});`;
                    const one = new Customer(server, p, name); await server.sql('postgres', `create database ${one.db}`); await one.sql(`${hard}${table(type, column)}${rows(column)};${rights}`);
                    const r1 = await server.psql(one.db, write), right = (await one.sql(show(type, column))).trim();
                    const c = await new Customer(server, p, name).install('1.0.0', `${hard}${rows('worth')}`);
                    const start = await c.command('start', '1.1.0');
                    if (rights) { await c.sql(rights); }
                    const r2 = await server.psql(c.db, write), both = [(await c.sql(show(type, 'worth'))).trim(), (await c.sql(show(type, 'amount'))).trim()];
                    const finish = await c.command('finish', '1.1.0'), end = finish.code ? finish.short.slice(0, 220) : (await c.sql(show(type, 'amount'))).trim();
                    const good = !start.code && word(r1) === word(r2) && both.every(each => each === right) && end === right; played++; bad += good ? 0 : 1;
                    console.log(good ? `✔ ${type}, ${name}, ${column === 'worth' ? 'old' : 'new'}: ${word(r2)}` : `✗ ${type}, ${name}, ${column === 'worth' ? 'old' : 'new'}: start ${start.code}\n      expected ${word(r1)}; ${right}\n      got      ${word(r2)}; worth ${both[0]}\n               amount ${both[1]}\n      finish ${finish.code} ${end}`);
                    await server.sql('postgres', `drop database ${one.db}`); await server.sql('postgres', `drop database ${c.db}`);
                }
            }
        } catch (error) { console.log(`?? ${type}: ${error.message.replaceAll('\n', ' ').slice(0, 400)}`); } finally { p.done(); }
    }
} finally { await server.down(); }
console.log(`${played} plays, ${bad} not as with one column`);
