// proof-that-changes-its-mind.mjs — updated_at is renamed to changed_at in a rolling upgrade, and the trigger of the application sets it for every
// update. The same project, unchanged, is proven several times: is the answer the same each time? Then the same release on a server, several times,
// each on a new database: does the whole run end, and what is in updated_at after a run that stopped?
//   [V=18] [TIMES=6] MIG= RUNNER= node proof-that-changes-its-mind.mjs
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const times = Number(process.env.TIMES ?? 6);
const server = new Server(Number(process.env.V ?? 18), `mind-${process.pid}`);
const table = column => `create table book (id bigint primary key, title varchar(40), ${column} timestamptz);\n`;
const fn = (column, clock) => `create function touch_${column}() returns trigger language plpgsql as $$ begin new.${column} := ${clock}; return new; end $$;\n`;
const make = (name, column) => `create trigger ${name} before update on book for each row execute function touch_${column}();\n`;
const rename = '  - ren:\n      column-rename: { table: book, from: updated_at, to: changed_at }\n      new-column:\n        - alter table book add column changed_at timestamptz\n';
const data = 'testdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n';
const rows = "insert into book values (1, 'a', '2020-05-01'), (2, 'b', '2021-06-01')";
const tally = list => Object.entries(list.reduce((sum, each) => ({ ...sum, [each]: (sum[each] ?? 0) + 1 }), {})).map(([each, n]) => `${n} x ${each}`).join('; ');

await server.up();
try {
    for (const clock of ['now()', 'clock_timestamp()']) {
        for (const trigger of ['a_touch', 'set_time']) {
            const p = new Project('bookshop', { ha: true });
            try {
                p.schema(table('updated_at') + fn('updated_at', clock) + make(trigger, 'updated_at')).baseline('1.0.0').release('1.0.0', { prove: false });
                p.schema(table('changed_at') + fn('updated_at', clock) + fn('changed_at', clock) + make(trigger, 'changed_at'));
                p.snippet('20280101-0900', 'ren', rename, { data });
                const proofs = [];
                for (let i = 0; i < times; i++) {
                    const proof = p.mig('test');
                    proofs.push(proof.code ? `red (${[...new Set(proof.out.split('\n').filter(line => /FAILED$/.test(line)).map(line => line.replace(/\s+/g, ' ').trim()))].join(', ')})` : 'PROVEN');
                }
                p.release('1.1.0', { prove: false });
                const whole = [], phases = [];
                for (let i = 0; i < times; i++) {
                    const c = await new Customer(server, p, `${trigger}${i}w`).install('1.0.0', rows);
                    const r = await c.command('migrate', '1.1.0');
                    const columns = (await c.sql("select string_agg(attname, ',' order by attnum) from pg_attribute where attrelid = 'book'::regclass and attnum > 2 and not attisdropped")).trim();
                    const first = columns.split(',')[0];
                    whole.push(`code ${r.code}, columns ${columns}, ${first} ${(await c.sql(`select string_agg(${first}::date::text, ' ' order by id) from book`)).trim()}`);
                    const d = await new Customer(server, p, `${trigger}${i}p`).install('1.0.0', rows);
                    const start = await d.command('start', '1.1.0');
                    const between = (await d.sql("select string_agg(updated_at::date || '/' || changed_at::date, ' ' order by id) || ', differ ' || count(*) filter (where updated_at is distinct from changed_at) from book")).trim();
                    phases.push(`start ${start.code}, old/new ${between}, finish ${(await d.command('finish', '1.1.0')).code}`);
                }
                console.log(`== ${clock}, trigger "${trigger}"\n   mig test: ${tally(proofs)}\n   whole run on a server: ${tally(whole)}\n   in phases, no write between: ${tally(phases)}`);
            } catch (error) {
                console.log(`?? ${clock}, ${trigger}: ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
            } finally {
                p.done();
            }
        }
    }
} finally {
    await server.down();
}
