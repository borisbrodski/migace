// trigger-goes-and-comes-back.mjs — since dc83d951 a run takes a trigger of schema/ that names a column away before the part that changes the column,
// and brings it back. What if the run stops between the two, if the host has switched the trigger off or made it "always", if the trigger is one of
// the host's own, and what does a dry run say?
//   [V=18] MIG= RUNNER= node trigger-goes-and-comes-back.mjs [part of a name]
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `back-${process.pid}`);
const fn = "create function keep_price() returns trigger language plpgsql as $$ begin insert into price_history (book_id, was) values (old.id, old.price); return null; end $$;\n";
const trigger = name => `create trigger ${name} after update of price on book for each row execute function keep_price();\n`;
const table = type => `create table book (id bigint primary key, price ${type}, title varchar(40));\ncreate table price_history (book_id bigint, was bigint);\n`;
const widen = '  - wider:\n      do: alter table book alter column price type bigint\n';
const fails = '\n  - unique-title:\n      do: alter table book add constraint uq_title unique (title)\n';
const data = 'testdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n';
const stories = {
    'nothing special': {},
    'a later part fails': { after: fails, schemaAfter: 'alter table book add constraint uq_title unique (title);\n', rows: "(1, 10, 'a'), (2, 20, 'a')", repair: "update book set title = 'b' where id = 2" },
    'the host switched it off': { host: 'alter table book disable trigger keep_price' },
    'the host made it "always"': { host: 'alter table book enable always trigger keep_price' },
    'a comment of the host on it': { host: "comment on trigger keep_price on book is 'ask accounting'" },
    'a trigger of the host': { own: true },
};
await server.up();
try {
    for (const [name, story] of Object.entries(stories).filter(([each]) => each.includes(wanted))) {
        const p = new Project('bookshop');
        try {
            const tail = fn + (story.own ? '' : trigger('keep_price'));
            p.schema(table('integer') + tail).baseline('1.0.0').release('1.0.0', { prove: false });
            p.schema(table('bigint') + (story.schemaAfter ?? '') + tail);
            p.snippet('20280101-0900', 'change', widen + (story.after ?? ''), { data });
            const proof = p.mig('test');
            p.release('1.1.0', { prove: false });
            const c = await new Customer(server, p, name).install('1.0.0', `insert into book values ${story.rows ?? "(1, 10, 'a'), (2, 20, 'b')"}`);
            if (story.own) { await c.sql(trigger('host_keeps')); }
            if (story.host) { await c.sql(story.host); }
            const state = async () => (await c.sql("select coalesce(string_agg(tgname || ' ' || tgenabled::text || coalesce(' \"' || obj_description(oid, 'pg_trigger') || '\"', ''), ', '), 'NONE') from pg_trigger where not tgisinternal")).trim();
            const counted = async price => { const was = (await c.sql('select count(*) from price_history')).trim(); await c.sql(`update book set price = ${price} where id = 1`); return Number((await c.sql('select count(*) from price_history')).trim()) - Number(was); };
            const lines = [`proof ${proof.code ? 'RED' : 'green'}; before: ${await state()}, a new price writes ${await counted(11)} row(s) of history`];
            const talk = out => out.split('\n').filter(line => /trigger/i.test(line) && !/Views, functions, procedures and triggers:/.test(line)).map(line => line.trim().slice(0, 260)).slice(0, 3);
            const dry = await c.command('migrate', '1.1.0', { dry: true });
            lines.push(`dry run ${dry.code}: ${talk(dry.out).join(' | ') || 'no word about a trigger'}`);
            const r = await c.command('migrate', '1.1.0');
            lines.push(`migrate ${r.code}${r.code ? ` ${r.short.slice(0, 200)}` : ''}: ${talk(r.out).join(' | ') || 'no word about a trigger'}`);
            lines.push(`after it: ${await state()}, type ${(await c.sql("select format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'book'::regclass and attname = 'price'")).trim()}, a new price writes ${await counted(12)} row(s) of history`);
            if (r.code && story.repair) {
                const old = await c.command('check', '1.0.0');
                lines.push(`check of 1.0.0 in this state: ${old.code}`);
                await c.sql(story.repair);
                const again = await c.command('migrate', '1.1.0');
                lines.push(`repaired, migrate ${again.code}: ${await state()}, a new price writes ${await counted(13)} row(s) of history`);
            }
            console.log(`== ${name}\n   ${lines.join('\n   ')}`);
        } catch (error) {
            console.log(`?? ${name}: ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
        } finally {
            p.done();
        }
    }
} finally {
    await server.down();
}
