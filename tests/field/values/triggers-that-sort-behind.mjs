// triggers-that-sort-behind.mjs — since bd006598 the trigger of a rename is called "~mig_sync_…" and fires behind those of the application. A name can
// still sort behind it: "~z", a name in Cyrillic, one with an umlaut. Of the product, and of the host, whom no proof knows. Does the run stop before it
// changes anything, and where the host makes the trigger between the phases, are the values right?
//   [V=18] MIG= RUNNER= node triggers-that-sort-behind.mjs
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const server = new Server(Number(process.env.V ?? 18), `behi-${process.pid}`);
const schema = column => `create table customer (id bigint primary key, name varchar(40), ${column} varchar(40));\n`;
const fn = column => `create function small_${column}() returns trigger language plpgsql as $$ begin new.${column} := lower(new.${column}); return new; end $$;\n`;
const trigger = (name, column) => `create trigger "${name}" before insert or update on customer for each row execute function small_${column}();\n`;
const rename = '  - ren:\n      column-rename: { table: customer, from: mail, to: email }\n      new-column:\n        - alter table customer add column email varchar(40)\n';
const data = "testdata:\n  - table: customer\n    fill: all\n  - table: customer\n    fill: required\n";
await server.up();
try {
    for (const who of ['product', 'host, before the start', 'host, between the phases']) {
        for (const name of ['trg_small', '~z_small', 'übersetzt', 'имя', 'Z'.repeat(63)]) {
            const p = new Project('bookshop', { ha: true }), own = who === 'product';
            try {
                p.schema(schema('mail') + (own ? fn('mail') + trigger(name, 'mail') : '')).baseline('1.0.0').release('1.0.0', { prove: false });
                p.schema(schema('email') + (own ? fn('mail') + fn('email') + trigger(name, 'email') : ''));
                p.snippet('20280101-0900', 'ren', rename, { data });
                const proof = p.mig('test');
                p.release('1.1.0', { prove: false });
                const c = await new Customer(server, p, who).install('1.0.0', "insert into customer values (1, 'Anna', 'anna@example.com')");
                if (who.includes('before')) { await c.sql(fn('mail') + trigger(name, 'mail')); }
                const dry = await c.command('start', '1.1.0', { dry: true }), start = await c.command('start', '1.1.0');
                const said = [`proof ${proof.code ? `RED ${proof.out.split('\n').filter(line => /✗|ERROR/.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 220)}` : 'green'}`, `start ${start.code}${start.code ? ` (dry run ${dry.code}) ${start.short.slice(0, 330)}` : ''}`];
                if (start.code) {
                    said.push(`columns now ${(await c.sql("select string_agg(attname, ',') from pg_attribute where attrelid = 'customer'::regclass and attnum > 2 and not attisdropped")).trim()}`);
                } else {
                    if (who.includes('between')) { await c.sql(fn('mail') + trigger(name, 'mail')); }
                    const old = await server.psql(c.db, "insert into customer (id, name, mail) values (2, 'Ben', 'Ben@Example.com'); update customer set mail = 'Anna2@Example.com' where id = 1");
                    const rows = (await c.sql("select string_agg(mail || '/' || coalesce(email, 'EMPTY'), ' ' order by id) from customer")).trim(), differ = (await c.sql('select count(*) from customer where mail is distinct from email')).trim();
                    const finish = await c.command('finish', '1.1.0');
                    said.push(`writes ${old.code ? old.out.trim().slice(0, 120) : 'go'}, ${rows}, ${differ} differ`, `finish ${finish.code}${finish.code ? ` ${finish.short.slice(0, 260)}` : ''}`);
                }
                console.log(`== ${who}, "${name.slice(0, 12)}"\n      ${said.join('\n      ')}`);
            } catch (error) {
                console.log(`?? ${who}, "${name.slice(0, 12)}": ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
            } finally {
                p.done();
            }
        }
    }
} finally {
    await server.down();
}
