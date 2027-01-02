// triggers-of-every-form.mjs — since dc83d951 a run takes a trigger of schema/ that names a column away before the part that changes it. Triggers in
// forms of real schemas: "when (old.* is distinct from new.*)", two on one column, one on a partitioned table, a constraint trigger, one that a
// view has, one that the host has changed. A column goes or gets a wider type. Is it proven, does the customer get there, does the trigger work?
//   [V=18] MIG= RUNNER= node triggers-of-every-form.mjs [part of a name]
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `form-${process.pid}`);
const fn = "create function note_it() returns trigger language plpgsql as $$ begin insert into log (what) values (tg_name); return null; end $$;\n";
const plain = columns => `create table book (id bigint primary key, ${columns});\n`;
const parts = columns => `create table book (id bigint not null, ${columns}, primary key (id)) partition by range (id);\ncreate table book_1 partition of book default;\n`;
const on = (name, event, more = '') => `create trigger ${name} after ${event} on book for each row ${more}execute function note_it();\n`;
const forms = {
    'the whole row in "when"': { t: on('t_a', 'update', 'when (old.* is distinct from new.*) ') },
    'two triggers on the column': { t: on('t_a', 'update of price') + on('t_b', 'update', 'when (old.price is distinct from new.price) ') },
    'the column and another one': { t: on('t_a', 'update of price, title') , gone: on('t_a', 'update of title') },
    'a partitioned table': { table: parts, t: on('t_a', 'update of price') },
    'a constraint trigger': { t: 'create constraint trigger t_a after update of price on book deferrable initially deferred for each row execute function note_it();\n' },
    'for each statement with "update of"': { t: 'create trigger t_a after update of price on book for each statement execute function note_it();\n' },
    'the host changed the trigger': { t: on('t_a', 'update of price'), host: "drop trigger t_a on book; create trigger t_a after update of price on book for each row when (new.id > 0) execute function note_it()" },
};
const changes = {
    'a wider type': { before: 'price integer, title varchar(40)', after: 'price bigint, title varchar(40)', part: 'alter table book alter column price type bigint', write: "update book set price = price + 1, title = 'n'" },
    'the column goes': { before: 'price integer, title varchar(40)', after: 'title varchar(40)', part: 'alter table book drop column price', gone: true, write: "update book set title = 'n'" },
};
const red = out => out.split('\n').filter(line => /✗|ERROR|error:/.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 300);
await server.up();
try {
    for (const [change, c] of Object.entries(changes)) {
        for (const [form, f] of Object.entries(forms)) {
            const title = `${change}, ${form}`;
            if (!title.includes(wanted)) { continue; }
            const p = new Project('bookshop'), table = f.table ?? plain, log = 'create table log (id bigint generated always as identity primary key, what varchar(40));\n';
            try {
                // Where the column goes, the trigger of the new schema fires for the title.
                const later = !c.gone ? f.t : f.gone ?? f.t.replaceAll('update of price', 'update of title').replaceAll('old.price is distinct from new.price', 'old.title is distinct from new.title');
                p.schema(log + table(c.before) + fn + f.t).baseline('1.0.0').release('1.0.0', { prove: false });
                p.schema(log + table(c.after) + fn + later);
                p.snippet('20280101-0900', 'change', `  - change:\n      do: ${c.part}\n`, { data: 'testdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n' });
                const proof = p.mig('test');
                p.release('1.1.0', { prove: false });
                const customer = await new Customer(server, p, title).install('1.0.0', "insert into book (id, price, title) values (1, 10, 'a')");
                if (f.host) { await customer.sql(f.host); }
                const r = await customer.command('migrate', '1.1.0');
                await customer.sql('delete from log');
                const write = await server.psql(customer.db, c.write);
                const fired = (await customer.sql("select coalesce(string_agg(what, ',' order by what), 'NOTHING') from log")).trim();
                const again = await customer.command('migrate', '1.1.0');
                const good = !proof.code && !r.code && !write.code && fired !== 'NOTHING' && !again.code;
                console.log(`${good ? '✔' : '✗'} ${title}: proof ${proof.code ? `RED ${red(proof.out)}` : 'green'}; migrate ${r.code}${r.code ? ` ${r.short.slice(0, 260)}` : ''}; a write ${write.code ? `FAILS ${write.out.trim().slice(0, 160)}` : 'goes'}, fired: ${fired}`);
            } catch (error) {
                console.log(`?? ${title}: ${error.message.replaceAll('\n', ' ').slice(0, 330)}`);
            } finally {
                p.done();
            }
        }
    }
} finally {
    await server.down();
}
