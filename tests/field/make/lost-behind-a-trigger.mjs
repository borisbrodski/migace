// lost-behind-a-trigger.mjs — since 37df82f9 the proof of a rolling upgrade asks only for a value that the column kept when it was written. customer.mail
// moves to the table contact, and a team copies it in the phase start alone: what the old version writes after that is lost, and the proof said so.
// Does it still say so where a trigger of the application changes the value a little, as many do? The server shows what is lost for real.
//   [V=18] MIG= RUNNER= node lost-behind-a-trigger.mjs [part of a name]
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '', server = new Server(Number(process.env.V ?? 18), `lost-${process.pid}`);
const body = (column, text, when = 'insert or update') => `create function tidy() returns trigger language plpgsql as $$ begin ${text.replaceAll('$', `new.${column}`)} return new; end $$;\ncreate trigger tidy before ${when} on customer for each row execute function tidy();\n`;
// The trigger of the application, as the release of before has it; $ is the column.
const triggers = {
    'no trigger': '',
    'small letters': body('mail', '$ := lower($);'),
    'capitals': body('mail', '$ := upper($);'),
    'blanks cut off': body('mail', '$ := trim($);'),
    'cut to 20 letters': body('mail', '$ := left($, 20);'),
    'a word in front': body('mail', "if $ not like 'm:%' then $ := 'm:' || $; end if;"),
    'another column alone': body('name', '$ := upper($);'),
};
const copy = 'insert into contact (id, mail) select id, mail from customer where mail is not null', again = `${copy} on conflict (id) do update set mail = excluded.mail`;
const parts = late => `  - contact:\n      do: create table contact (id bigint primary key, mail varchar(200))\n\n  - copy:\n      do: ${copy}\n\n${late ? `  - copy-again:\n      phase: finish\n      native:\n        postgresql: ${again}\n\n` : ''}  - drop-mail:\n${late ? '      phase: finish\n' : ''}      do: alter table customer drop column mail\n`;
await server.up();
try {
    for (const [name, trigger] of Object.entries(triggers).filter(([each]) => each.includes(wanted))) {
        for (const late of [false, true]) {
            const p = new Project('bookshop', { ha: true });
            try {
                p.schema(`create table customer (id bigint primary key, name varchar(200), mail varchar(200));\n${trigger}`).baseline('1.0.0').release('1.0.0', { prove: false });
                p.schema(`create table customer (id bigint primary key, name varchar(200));\ncreate table contact (id bigint primary key, mail varchar(200));\n${name.startsWith('another') ? trigger : ''}`);
                p.snippet('20280101-0900', 'move', parts(late), { data: 'testdata:\n  - table: customer\n    fill: all\n  - table: customer\n    fill: required\n  - table: contact\n    fill: all\n  - table: contact\n    fill: required\n' });
                const proof = p.mig('test'); p.release('1.1.0', { prove: false });
                const c = await new Customer(server, p, name).install('1.0.0', "insert into customer values (1, 'Anna', 'Anna@Example.com'), (2, 'Ben', 'Ben@Example.com')");
                const start = await c.command('start', '1.1.0');
                const write = await server.psql(c.db, "update customer set mail = 'New@Example.com' where id = 1; insert into customer (id, name, mail) values (3, 'Cem', 'Cem@Example.com')");
                const was = (await c.sql("select string_agg(id || '=' || mail, ' ' order by id) from customer")).trim();
                const finish = await c.command('finish', '1.1.0'), is = (await c.sql("select string_agg(id || '=' || mail, ' ' order by id) from contact")).trim();
                const lost = was !== is, said = proof.out.split('\n').filter(line => /✗|did not arrive|this did not|ERROR/.test(line)).map(line => line.trim()).slice(0, 2).join(' | ').trim().slice(0, 260);
                console.log(`${lost && !proof.code ? '✗ PROVEN AND LOST' : !lost && proof.code ? '✗ red without need' : '✔'} ${name}, ${late ? 'copied again in finish' : 'copied in start alone'}: proof ${proof.code ? `red: ${said}` : 'green'}; start ${start.code}, write ${write.code}, finish ${finish.code}${finish.code ? ` ${finish.short.slice(0, 200)}` : ''}\n      was ${was}\n      is  ${is}`);
            } catch (error) { console.log(`?? ${name}: ${error.message.replaceAll('\n', ' ').slice(0, 300)}`); } finally { p.done(); }
        }
    }
} finally { await server.down(); }
