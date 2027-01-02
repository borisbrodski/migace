// what-the-host-set-on-a-trigger.mjs — 5b63899a keeps the state that a host gave a trigger (off, always, for a replica alone) when a run takes it away,
// and sets it again when the trigger is made again. What if the run stops in between, once or twice, by the runner or by psql, if the trigger itself
// changes in the release, if the part is a rename, or if the trigger is replaced without being taken away? And does a run that stops name it?
//   [V=18] MIG= RUNNER= node what-the-host-set-on-a-trigger.mjs [part of a name]
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `sets-${process.pid}`);
const fn = body => `create function keep_price() returns trigger language plpgsql as $$ begin ${body}return null; end $$;\n`;
const trigger = (on = 'of price ') => `create trigger keep_price after update ${on}on book for each row execute function keep_price();\n`;
const table = (type, more = '') => `create table book (id bigint primary key, price ${type}, title varchar(40)${more});\n`;
const unique = 'alter table book add constraint uq_title unique (title);\n';
const widen = '  - wider:\n      do: alter table book alter column price type bigint\n';
const fails = '\n  - unique-title:\n      do: alter table book add constraint uq_title unique (title)\n';
const states = { D: 'disable trigger keep_price', A: 'enable always trigger keep_price', R: 'enable replica trigger keep_price' };
const stories = {
    'taken away, the run goes': { parts: widen, before: trigger(), after: trigger() },
    'taken away, a stop, repaired': { parts: widen + fails, stops: 1, before: trigger(), after: trigger() },
    'taken away, two stops, repaired': { parts: widen + fails, stops: 2, before: trigger(), after: trigger() },
    'taken away, a stop, by psql': { parts: widen + fails, stops: 1, by: 'psql', before: trigger(), after: trigger() },
    'taken away, and the release changes the trigger': { parts: widen, before: trigger(), after: trigger('of price, title ') },
    'replaced, no part needs it away': { parts: '  - more:\n      do: alter table book add column pages integer\n', more: ', pages integer', type: 'integer', before: trigger(), after: trigger('of price, title ') },
    'its function alone changes': { parts: '  - more:\n      do: alter table book add column pages integer\n', more: ', pages integer', type: 'integer', before: trigger(), after: trigger(), body: "raise debug 'x'; " },
};
const talk = out => out.split('\n').filter(line => /keep_price|Away until/.test(line)).map(line => line.replace(/^psql:[^ ]* *(NOTICE|WARNING): */, '').trim().slice(0, 230));
await server.up();
let bad = 0;
try {
    for (const [name, story] of Object.entries(stories).filter(([each]) => each.includes(wanted))) {
        const p = new Project('bookshop'), more = story.more ?? '', by = story.by ?? 'runner';
        try {
            p.schema(table('integer') + fn('') + story.before).baseline('1.0.0').release('1.0.0', { prove: false });
            p.schema(table(story.type ?? 'bigint', more) + (story.stops ? unique : '') + fn(story.body ?? '') + story.after);
            p.snippet('20280101-0900', 'change', story.parts, { data: 'testdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n' });
            const proof = p.mig('test');
            p.release('1.1.0', { prove: false });
            for (const [letter, set] of Object.entries(states)) {
                const c = await new Customer(server, p, name).install('1.0.0', `insert into book values (1, 10, 'a'), (2, 20, '${story.stops ? 'a' : 'b'}')`);
                await c.sql(`alter table book ${set}`);
                const state = async () => (await c.sql("select coalesce(string_agg(tgenabled::text, ''), 'AWAY') from pg_trigger where tgname = 'keep_price'")).trim();
                const lines = [];
                for (let i = 0; i < (story.stops ?? 0); i++) { const r = await c.command('migrate', '1.1.0', { by }); lines.push(`stop ${i + 1}: code ${r.code}, trigger ${await state()}, the last word: ${talk(r.out).filter(line => /Away|away|until/.test(line)).pop() ?? 'NONE about the trigger'}`); }
                if (story.stops) { const st = await c.command('status', '1.1.0'); lines.push(`status afterwards: ${talk(st.out).pop() ?? 'no word about the trigger'}`); await c.sql("update book set title = 'b' where id = 2"); }
                const dry = await c.command('migrate', '1.1.0', { dry: true }), r = await c.command('migrate', '1.1.0', { by }), now = await state();
                const good = !r.code && now === letter; bad += good ? 0 : 1;
                if (letter === 'D') { lines.push(`dry run: ${talk(dry.out)[0] ?? 'no word'}`); }
                console.log(`${good ? '✔' : '✗'} ${name}, the host had ${letter}: proof ${proof.code ? 'RED' : 'green'}, code ${r.code}${r.code ? ` ${r.short.slice(0, 200)}` : ''}, now ${now}${letter === 'D' || !good ? lines.map(line => `\n      ${line}`).join('') : ''}`);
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
console.log(`${bad} not as the host had it`);
