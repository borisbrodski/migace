// body-of-a-trigger-names-the-column.mjs — a trigger "before insert or update" writes customer.mail in small letters; mail gets the name email. The
// trigger names the column in its body alone, where PostgreSQL does not look. schema/ has the function and the trigger for the new name. Every way
// that a developer can think of, with and without rolling upgrades; and the release on a server, proven or not.
//   [V=18] MIG= RUNNER= node body-of-a-trigger-names-the-column.mjs
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const server = new Server(Number(process.env.V ?? 18), `body-${process.pid}`);
const table = (column, rule) => `create table customer (id bigint primary key, name varchar(40), ${column} varchar(40)${rule});\n`;
const fn = column => `create function small_${column}() returns trigger language plpgsql as $$ begin new.${column} := lower(new.${column}); return new; end $$;\n`;
const both = "create or replace function small_mail() returns trigger language plpgsql as $$ begin return new; end $$;\n";
const trigger = column => `create trigger trg_small before insert or update on customer for each row execute function small_${column}();\n`;
const rename = (ha, rule) => `  - ren:\n      column-rename: { table: customer, from: mail, to: email }\n${ha ? `      new-column:\n        - alter table customer add column email varchar(40)${rule}\n` : ''}`;
const rows = { data: 'testdata:\n  - table: customer\n    fill: all\n  - table: customer\n    fill: required\n' };
const off = '  - off:\n      native:\n        postgresql: alter table customer disable trigger user\n\n';
const ways = {
    'as mig make writes it': { data: rows },
    'without test rows': { data: {} },
    'the triggers switched off before, left off': { before: off, data: rows },
    'the function of before made empty in schema/': { data: rows, old: both },
};
const red = out => out.split('\n').filter(line => /✗|ERROR|error:/.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 260);
await server.up();
try {
    for (const ha of [false, true]) {
        for (const rule of ['', ' not null']) {
            for (const [name, { before = '', data, old = fn('mail') }] of Object.entries(ways)) {
                const p = new Project('bookshop', { ha }), title = `${ha ? 'rolling' : 'plain'}, ${rule ? 'mandatory' : 'optional'}, ${name}`;
                try {
                    p.schema(table('mail', rule) + fn('mail') + trigger('mail')).baseline('1.0.0').release('1.0.0', { prove: false });
                    p.schema(table('email', rule) + (ha || name.includes('made empty') ? old : '') + fn('email') + trigger('email'));
                    p.snippet('20280101-0900', 'ren', before + rename(ha, rule), data);
                    const proof = p.mig('test');
                    p.release('1.1.0', { prove: false });
                    const c = await new Customer(server, p, title).install('1.0.0', "insert into customer values (1, 'Anna', 'anna@example.com')");
                    const said = [];
                    for (const word of ha ? ['start', 'finish'] : ['migrate']) { const r = await c.command(word, '1.1.0'); said.push(`${word} ${r.code}${r.code ? ` ${r.short.slice(0, 160)}` : ''}`); if (r.code) { break; } }
                    const write = await server.psql(c.db, "insert into customer (id, name, email) values (2, 'Ben', 'Ben@Example.com')");
                    const value = write.code ? write.out.trim().slice(0, 100) : (await c.sql('select email from customer where id = 2')).trim();
                    console.log(`${proof.code ? '✗' : '✔'} ${title}: proof ${proof.code ? `RED ${red(proof.out)}` : 'green'}\n      server: ${said.join(', ')}; a new customer gets ${value}${value === 'ben@example.com' ? '' : '   <- the trigger does not work'}`);
                } catch (error) {
                    console.log(`?? ${title}: ${error.message.replaceAll('\n', ' ').slice(0, 280)}`);
                } finally {
                    p.done();
                }
            }
        }
    }
} finally {
    await server.down();
}
