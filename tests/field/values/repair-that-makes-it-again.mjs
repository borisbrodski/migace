// repair-that-makes-it-again.mjs — updated_at gets the name changed_at in a rolling upgrade, and the trigger of the application sets it for every
// update, under both names or under the one that the table has. Since 9ff06c15 finish stops where the two columns differ. Does a host get out?
//   [V=18] MIG= RUNNER= node repair-that-makes-it-again.mjs
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const server = new Server(Number(process.env.V ?? 18), `again-${process.pid}`);
const table = column => `create table book (id bigint primary key, title varchar(40), ${column} timestamptz);\n`;
const fn = column => `create function touch_${column}() returns trigger language plpgsql as $$ begin new.${column} := clock_timestamp(); return new; end $$;\n`;
const make = (name, column, head = '') => `${head}create trigger ${name} before update on book for each row execute function touch_${column}();\n`;
const rename = '  - ren:\n      column-rename: { table: book, from: updated_at, to: changed_at }\n      new-column:\n        - alter table book add column changed_at timestamptz\n';
const data = 'testdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n';

await server.up();
try {
    for (const trigger of ['a_touch', 'set_time']) {
        for (const phase of ['start', 'finish']) {
            const p = new Project('bookshop', { ha: true });
            try {
                p.schema(table('updated_at') + fn('updated_at') + make(trigger, 'updated_at')).baseline('1.0.0').release('1.0.0', { prove: false });
                p.schema(table('changed_at') + fn('updated_at') + fn('changed_at') + make(trigger, 'changed_at', phase === 'finish' ? '-- @migace phase finish\n' : ''));
                p.snippet('20280101-0900', 'ren', rename, { data });
                const proof = p.mig('test');
                p.release('1.1.0', { prove: false });
                const c = await new Customer(server, p, trigger).install('1.0.0', "insert into book values (1, 'a', '2020-05-01'), (2, 'b', '2021-06-01')");
                const start = await c.command('start', '1.1.0');
                const old = await server.psql(c.db, "update book set title = 'A' where id = 1");
                const neu = await server.psql(c.db, "update book set title = 'B' where id = 2");
                const differ = async () => (await c.sql('select count(*) from book where updated_at is distinct from changed_at')).trim();
                const line = [`proof ${proof.code ? 'RED' : 'green'}, start ${start.code}${start.code ? ` ${start.short.slice(0, 200)}` : ''}, writes ${old.code}/${neu.code}, rows that differ ${await differ()}`];
                let finish = await c.command('finish', '1.1.0');
                line.push(`finish ${finish.code}`);
                if (finish.code) {
                    for (const repair of ['update book set changed_at = updated_at where changed_at is distinct from updated_at', 'update book set updated_at = changed_at where changed_at is distinct from updated_at']) {
                        const r = await server.psql(c.db, repair);
                        finish = await c.command('finish', '1.1.0');
                        line.push(`"${repair.slice(16, 39)}": ${r.code ? r.out.trim().slice(0, 100) : 'done'}, rows that differ ${finish.code ? await differ() : 0}, finish ${finish.code}`);
                        if (!finish.code) { break; }
                    }
                }
                if (finish.code) {
                    await server.psql(c.db, `alter table book disable trigger ${trigger}; update book set changed_at = updated_at where changed_at is distinct from updated_at; alter table book enable trigger ${trigger}`);
                    finish = await c.command('finish', '1.1.0');
                    line.push(`with the trigger switched off: finish ${finish.code}`);
                }
                const after = finish.code ? null : await server.psql(c.db, "update book set title = 'C' where id = 1 returning changed_at > now() - interval '1 minute'");
                console.log(`== trigger "${trigger}", the new one comes in ${phase}\n      ${line.join('\n      ')}${after ? `\n      a write afterwards: ${after.out.trim().slice(0, 120)}` : ''}`);
            } catch (error) {
                console.log(`== ${trigger}, ${phase}: ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
            } finally {
                p.done();
            }
        }
    }
} finally {
    await server.down();
}
