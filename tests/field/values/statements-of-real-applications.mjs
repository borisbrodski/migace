// statements-of-real-applications.mjs — between start and finish of a rename (customer.mail becomes email, unique) the applications write in every
// form that PostgreSQL has: on conflict with each name, merge, copy, a list of rows, update from another table, a chain of with, a view that can be
// written, returning, a value set to empty, a swap of two values in one statement. The old version knows mail alone, the new one email alone.
// The measure is the same statement in a table that has one column. Is the result the same, in both columns, and after finish?
// OWN=yes: a trigger of the host writes the column in capitals as well, whichever of the two a statement names.
//   [V=18] [OWN=yes] MIG= RUNNER= node statements-of-real-applications.mjs [part of a name]
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '', version = Number(process.env.V ?? 18);
const server = new Server(version, `real-${process.pid}`);
const table = column => `create table customer (id bigint primary key, name varchar(40), ${column} varchar(60), constraint uq_${column} unique (${column}));\n`;
const rows = column => `insert into customer (id, name, ${column}) values (1, 'Anna', 'a@x'), (2, 'Ben', 'b@x'), (3, 'Cem', null)`;
// Each with $ for the column that the version knows.
const statements = {
    'on conflict on the column, do update': "insert into customer (id, name, $) values (9, 'Anna 2', 'a@x') on conflict ($) do update set name = excluded.name, $ = excluded.$ || '+'",
    'on conflict on the column, do nothing': "insert into customer (id, name, $) values (9, 'Anna 2', 'a@x'), (10, 'Dora', 'd@x') on conflict ($) do nothing",
    'on conflict on the key, the column from excluded': "insert into customer (id, name, $) values (1, 'Anna', 'new@x'), (11, 'Eva', 'e@x') on conflict (id) do update set $ = excluded.$",
    'on conflict on the key, a condition on the column': "insert into customer (id, name, $) values (1, 'Anna', 'c@x') on conflict (id) do update set $ = excluded.$ where customer.$ is distinct from excluded.$",
    'on conflict without a target': "insert into customer (id, name, $) values (12, 'F', 'b@x') on conflict do nothing",
    'merge': "merge into customer c using (values (1::bigint, 'm1@x'), (20::bigint, 'm20@x'), (2::bigint, null)) as n (id, v) on c.id = n.id when matched and n.v is null then delete when matched then update set $ = n.v when not matched then insert (id, name, $) values (n.id, 'merged', n.v)",
    'update from a list': "update customer c set $ = n.v from (values (1::bigint, 'u1@x'), (2::bigint, 'u2@x')) as n (id, v) where c.id = n.id",
    'set to empty, and an empty one filled': "update customer set $ = case when $ is null then 'filled@x' end where id in (1, 3)",
    'a chain of with': "with gone as (delete from customer where id = 1 returning $) insert into customer (id, name, $) select 30, 'moved', $ || '.old' from gone",
    'two updates of one row in one transaction': "update customer set $ = 'one@x' where id = 1; update customer set $ = 'two@x' where id = 1",
    'an update that sets the same value': "update customer set $ = $, name = 'same' where id = 1",
    'a list of rows': "insert into customer (id, name, $) select i, 'n' || i, 'n' || i || '@x' from generate_series(40, 60) i",
    'copy': "copy customer (id, name, $) from stdin\n;\n70\tCopied\tcopy@x\n71\tNone\t\\N\n\\.\n",
    'a cursor': "do $b$ declare c cursor for select id from customer where $ is not null for update; begin for r in c loop update customer set $ = 'cur' || r.id || '@x' where current of c; end loop; end $b$",
    'a value that the unique rule refuses': "insert into customer (id, name, $) values (80, 'twice', 'a@x')",
    'a swap in one statement': "update customer set $ = case id when 1 then 'b2@x' else 'a2@x' end where id in (1, 2)",
};
// A host whose trigger knows both names at every time; a column that is not there is left alone.
const own = process.env.OWN !== 'yes' ? '' : "create function capitals() returns trigger language plpgsql as $f$ declare j jsonb := to_jsonb(new); k text; begin foreach k in array array['mail', 'email'] loop if j ->> k is not null then j := jsonb_set(j, array[k], to_jsonb(upper(j ->> k))); end if; end loop; new := jsonb_populate_record(new, j); return new; end $f$; create trigger set_capitals before insert or update on customer for each row execute function capitals();";
const all = column => `select coalesce(string_agg(id || '/' || name || '/' || coalesce(${column}, '-'), ' ' order by id), 'nothing') from customer`;
const p = new Project('bookshop', { ha: true });
p.schema(table('mail')).baseline('1.0.0').release('1.0.0', { prove: false });
p.schema(table('email'));
p.snippet('20280101-0900', 'ren', '  - ren:\n      column-rename: { table: customer, from: mail, to: email }\n      new-column:\n        - alter table customer add column email varchar(60)\n        - alter table customer add constraint uq_email unique (email)\n', { data: 'testdata:\n  - table: customer\n    fill: all\n  - table: customer\n    fill: required\n' });
const proof = p.mig('test'); p.release('1.1.0', { prove: false });
console.log(`proof ${proof.code ? `RED ${proof.out.split('\n').filter(line => /✗|ERROR|error/.test(line)).slice(0, 2).join(' | ').slice(0, 260)}` : 'green'}`);
await server.up();
let bad = 0;
try {
    for (const [name, text] of Object.entries(statements).filter(([each]) => each.includes(wanted))) {
        const seen = {};
        for (const column of ['mail', 'email']) {
            const sql = text.replaceAll('$b$', '<b>').replaceAll('$', column).replaceAll('<b>', '$b$');
            const word = r => r.code ? `refused: ${/(duplicate key|null value|ON CONFLICT[^\n]*|[^\n]*)/i.exec(r.out.replace(/^.*ERROR: */s, ''))?.[1].slice(0, 90)}` : 'goes';
            // The measure: a table with this one column, as the version would find it without an upgrade.
            const one = new Customer(server, p, name); await server.sql('postgres', `create database ${one.db}`); await one.sql(`${table(column)}${rows(column)}`); if (own) { await one.sql(own); }
            if (own) { await one.sql(`update customer set ${column} = ${column}`); }
            const first = await server.psql(one.db, sql), expected = `${word(first)}; ${(await one.sql(all(column))).trim()}`;
            const c = await new Customer(server, p, name).install('1.0.0', rows('mail'));
            if (own) { await c.sql(own); } const start = await c.command('start', '1.1.0');
            const r = await server.psql(c.db, sql), got = `${word(r)}; ${(await c.sql(all(column))).trim()}`, other = (await c.sql(all(column === 'mail' ? 'email' : 'mail'))).trim();
            const finish = await c.command('finish', '1.1.0'), end = finish.code ? finish.short.slice(0, 200) : (await c.sql(all('email'))).trim();
            const right = expected.slice(expected.indexOf(';') + 2), good = !start.code && !finish.code && got === expected && other === right && end === right; bad += good ? 0 : 1;
            seen[column] = good ? `✔ ${word(r)}` : `✗\n         expected ${expected}\n         got      ${got}\n         the other column ${other}\n         after finish (${finish.code}) ${end}`;
            await server.sql('postgres', `drop database ${one.db}`); await server.sql('postgres', `drop database ${c.db}`);
        }
        console.log(`${name}\n      the old version ${seen.mail}\n      the new version ${seen.email}`);
    }
} finally {
    await server.down();
    p.done();
}
console.log(`${bad} not as with one column`);
