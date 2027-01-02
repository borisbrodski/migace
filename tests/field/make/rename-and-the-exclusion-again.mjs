// rename-and-the-exclusion-again.mjs — since bcb7ebe a rename in two phases stops at a column of an exclusion constraint. Does it see the column
// in an expression or in the condition of one, does a dry run say it at a host who added the constraint, and which way is left for a developer?
//   MIG= RUNNER= node rename-and-the-exclusion-again.mjs
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const server = new Server(Number(process.env.V ?? 18), `excl-${process.pid}`);
const red = out => out.split('\n').filter(line => /✗|ERROR|error:/.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 420);
const finish = (name, sql) => `\n  - ${name}:\n      phase: finish\n      native:\n        postgresql: ${sql}\n`;
const start = (name, sql) => `  - ${name}:\n      native:\n        postgresql: ${sql}\n\n`;
const rename = (from, to, type) => `  - ren:\n      column-rename: { table: booking, from: ${from}, to: ${to} }\n      new-column:\n        - alter table booking add column ${to} ${type}\n`;
const plain = column => `create table booking (id bigint primary key, ${column} int4range not null, constraint no_room_twice exclude using gist (${column} with &&));\n`;
const inside = column => `create table booking (id bigint primary key, nights int4range not null, ${column} integer not null, constraint no_room_twice exclude using gist (int4range(${column}, ${column}, '[]') with =, nights with &&));\n`;
const condition = column => `create table booking (id bigint primary key, nights int4range not null, ${column} boolean not null, constraint no_room_twice exclude using gist (nights with &&) where (not ${column}));\n`;
const without = column => `create table booking (id bigint primary key, ${column} int4range not null);\n`;
const rule = "alter table booking add constraint no_room_twice exclude using gist (nights with &&)";

const cases = {
    'in an expression': { schema: inside, from: 'room', to: 'room_number', parts: rename('room', 'room_number', 'integer not null'), row: "{ nights: '[1,5)' }", first: "(1, '[1,5)', 7)", twice: (id, to) => `insert into booking (id, nights, ${to}) values (${id}, '[2,3)', 7)` },
    'in the condition': { schema: condition, from: 'cancelled', to: 'called_off', parts: rename('cancelled', 'called_off', 'boolean not null'), row: "{ nights: '[1,5)', called_off: false }", first: "(1, '[1,5)', false)", twice: (id, to) => `insert into booking (id, nights, ${to}) values (${id}, '[2,3)', false)` },
    'a constraint that the host added': { schema: without, from: 'days', to: 'nights', parts: rename('days', 'nights', 'int4range not null'), row: "{ nights: '[1,5)' }", first: "(1, '[1,5)')", host: 'alter table booking add constraint hosts_rule exclude using gist (days with &&)', twice: (id, to) => `insert into booking (id, ${to}) values (${id}, '[2,3)')` },
    'way: the rule again in finish (proven before bcb7ebe)': { schema: plain, from: 'days', to: 'nights', parts: rename('days', 'nights', 'int4range not null') + finish('rule', rule), row: "{ nights: '[1,5)' }", first: "(1, '[1,5)')", twice: (id, to) => `insert into booking (id, ${to}) values (${id}, '[2,3)')` },
    'way: the rule dropped in start, again in finish': { schema: plain, from: 'days', to: 'nights', parts: start('gone', 'alter table booking drop constraint no_room_twice') + rename('days', 'nights', 'int4range not null') + finish('rule', rule), row: "{ nights: '[1,5)' }", first: "(1, '[1,5)')", twice: (id, to) => `insert into booking (id, ${to}) values (${id}, '[2,3)')` },
};
await server.up();
try {
    for (const [name, k] of Object.entries(cases)) {
        const p = new Project('hotel', { ha: true });
        try {
            p.schema(k.schema(k.from)).baseline('1.0.0').release('1.0.0', { prove: false });
            p.schema(k.schema(k.to));
            p.snippet('20280101-0900', 'ren', k.parts, { data: `testdata:\n  - table: booking\n    fill: all\n    row: ${k.row}\n` });
            const proof = p.mig('test');
            console.log(`== ${name}\n   proof: ${proof.code ? `RED ${red(proof.out)}` : 'proven'}`);
            p.release('1.1.0', { prove: false });
            const c = await new Customer(server, p, name).install('1.0.0', `insert into booking values ${k.first}`);
            if (k.host) { await c.sql(k.host); }
            const twice = async (id, column) => { const r = await server.psql(c.db, k.twice(id, column)); return r.code ? `is refused${/exclusion/.test(r.out) ? '' : ` (${r.out.trim().slice(0, 120)})`}` : 'IS TAKEN'; };
            console.log(`   before: twice ${await twice(20, k.from)}`);
            const dry = await c.command('start', '1.1.0', { dry: true });
            console.log(`   dry run of start ${dry.code}: ${dry.out.split('\n').filter(line => /exclu|hosts_rule|no_room/.test(line)).map(line => line.trim()).join(' | ').slice(0, 330) || 'says nothing of it'}`);
            const one = await c.command('start', '1.1.0');
            console.log(`   start ${one.code}${one.code ? ` ${one.short.slice(0, 260)}` : `; between: twice ${await twice(21, k.from)}`}`);
            if (!one.code) {
                await c.sql('delete from booking where id = 21');
                const two = await c.command('finish', '1.1.0');
                console.log(`   finish ${two.code}${two.code ? ` ${two.short.slice(0, 260)}` : `; after: twice ${await twice(22, k.to)}`}`);
            }
        } catch (error) {
            console.log(`   ${error.message.slice(0, 400)}`);
        } finally {
            p.done();
        }
    }
} finally {
    await server.down();
}
