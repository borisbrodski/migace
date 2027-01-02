// finish-with-every-type.mjs — finish stops where the two columns of a rename differ. Does it ever see a difference that is none?
// For each type: rows from before, writes of both versions between the phases, among them values that are equal and written another way,
// then finish. Every value has to be there as a database without a rename has it.
//   [FROM=<number of types to leave out>] [V=18] MIG= RUNNER= node finish-with-every-type.mjs [part of a name]
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const V = Number(process.env.V ?? 18);
const server = new Server(V, `every-${process.pid}`);
// name: [type, values, what comes before the table]. Each value is written, and then over the value before it in the list.
const types = {
    'numeric': ['numeric', ["'1.0'", "'1.00'", "'NaN'", "'-0.0'", "'0'", "'1e-20'"]],
    'double precision': ['double precision', ["'0'", "'-0'", "'NaN'", "'Infinity'", "'5e-324'"]],
    'real': ['real', ["'0'", "'-0'", "'NaN'", "'0.1'"]],
    'char(5)': ['char(5)', ["'a'", "'a  '", "''", "'     '"]],
    'varchar': ['varchar(20)', ["'a'", "'a '", "''", "E'a\\nb'", "'ä'", "U&'a\\0308'"]],
    'text, long (kept apart)': ['text', ["repeat('x', 100000)", "repeat('x', 100001)", "(select string_agg(md5(n::text), '') from generate_series(1, 2000) n)"]],
    'text that ignores case': ['text collate nocase', ["'a'", "'A'", "'ä'", "'Ä'"], "create collation nocase (provider = icu, locale = 'und-u-ks-level2', deterministic = false);\n"],
    'json': ['json', ["'{\"a\":1}'", "'{\"a\": 1}'", "'{\"a\":1,\"a\":2}'", "'null'"]],
    'jsonb': ['jsonb', ["'{\"a\":1}'", "'{\"a\": 1.0}'", "'{\"a\": 1.00}'", "'null'", "'[]'"]],
    'xml': ['xml', ["'<a/>'", "'<a></a>'"]],
    'bytea': ['bytea', ["'\\x00'", "'\\x'", "decode(repeat('ab', 50000), 'hex')"]],
    'an array': ['integer[]', ["'{1,2}'", "'[0:1]={1,2}'", "'{}'", "'{null}'", "'{{1},{2}}'"]],
    'an array of numeric': ['numeric[]', ["'{1.0}'", "'{1.00}'"]],
    'interval': ['interval', ["'1 day'", "'24 hours'", "'1 month'", "'30 days'"]],
    'timestamptz': ['timestamptz', ["'infinity'", "'2026-10-25 02:30+02'", "'2026-10-25 02:30+01'"]],
    'timetz': ['timetz', ["'12:00+00'", "'13:00+01'"]],
    'a range': ['numrange', ["'[1,2)'", "'[1.0,2)'", "'empty'", "'(,)'"]],
    'a multirange': ['int4multirange', ["'{[1,3),[3,5)}'", "'{}'"]],
    'inet': ['inet', ["'10.0.0.1'", "'10.0.0.1/24'", "'::1'"]],
    'bit varying': ['bit varying(9)', ["B''", "B'0'", "B'00'"]],
    'a geometric point': ['point', ["'(0,0)'", "'(-0,0)'", "'(1,1.0000001)'"]],
    'a box (equal by its area)': ['box', ["'(1,1),(0,0)'", "'(2,1),(1,0)'"]],
    'a polygon': ['polygon', ["'((0,0),(1,0),(1,1))'", "'((1,0),(1,1),(0,0))'"]],
    'tsvector': ['tsvector', ["'a:1 b:2'", "'a b'", "''"]],
    'an enum': ['mood', ["'sad'", "'glad'"], "create type mood as enum ('sad', 'glad');\n"],
    'a domain': ['price', ["'1.0'", "'1.00'"], 'create domain price as numeric check (value >= 0);\n'],
    'oid': ['oid', ["'0'", "'4294967295'"]],
    'uuid': ['uuid', ["'A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11'", "'a0eebc999c0b4ef8bb6d6bb9bd380a11'"]],
};
const red = out => out.split('\n').filter(line => /✗|ERROR|error:/.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 260);

await server.up();
const count = {};
try {
    for (const [name, [type, values, head = '']] of Object.entries(types).slice(Number(process.env.FROM ?? 0)).filter(([each]) => each.includes(wanted))) {
        const p = new Project('bookshop', { ha: true });
        const schema = column => `${head}create table book (id bigint primary key, ${column} ${type});\n`;
        let mark = '✔', said = 'right';
        try {
            p.schema(schema('old')).baseline('1.0.0').release('1.0.0', { prove: false });
            p.schema(schema('neu'));
            p.mig('make', '--batch', '--no-llm');
            const folder = path.join(p.home, 'migrations');
            for (const each of fs.readdirSync(folder)) {
                const file = path.join(folder, each);
                fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^ *todo:.*\n(?: {8,}.*\n)*/gm, ''));
            }
            p.release('1.1.0', { prove: false });
            const c = await new Customer(server, p, name).install('1.0.0', `insert into book values (0, null)${values.map((value, i) => `, (${i + 1}, ${value})`).join('')}`);
            const plain = `plain_${c.db}`;
            await server.sql('postgres', `create database ${plain} template ${c.db}`);
            const start = await c.command('start', '1.1.0');
            if (start.code) { throw new Error(`start STOPS: ${start.short.slice(0, 250)}`); }
            let id = 100;
            for (const by of ['old', 'neu']) {
                for (let i = 0; i < values.length; i++) {
                    const next = values[(i + 1) % values.length];
                    for (const text of [`insert into book (id, @) values (${id}, ${values[i]})`, `update book set @ = ${next} where id = ${id}`, `insert into book (id, @) values (${id + 1}, null)`, `update book set @ = ${values[i]} where id = ${id + 1}`, `update book set @ = ${next} where id = ${i + 1}`]) {
                        await server.sql(c.db, text.replaceAll('@', by));
                        await server.sql(plain, text.replaceAll('@', 'old'));
                    }
                    id += 2;
                }
            }
            const finish = await c.command('finish', '1.1.0');
            if (finish.code) { mark = '✗'; said = `finish STOPS: ${finish.short.slice(0, 260)}`; } else {
                const read = (db, column) => server.sql(db, `select string_agg(id || '=' || coalesce(md5(${column}::text), '-'), ' ' order by id) from book`);
                const [a, b] = [(await read(c.db, 'neu')).trim().split(' '), (await read(plain, 'old')).trim().split(' ')];
                const other = a.filter(each => !b.includes(each));
                if (other.length || a.length !== b.length) {
                    mark = '✗';
                    const first = other[0]?.split('=')[0];
                    said = `${other.length} of ${a.length} values are other than without a rename${first ? `; id ${first}: ${(await server.sql(c.db, `select left(neu::text, 60) from book where id = ${first}`)).trim()} in place of ${(await server.sql(plain, `select left(old::text, 60) from book where id = ${first}`)).trim()}` : ''}`;
                } else { said = `right, ${a.length} values`; }
            }
        } catch (error) { mark = '?'; said = (red(error.message) || error.message).replaceAll('\n', ' ').slice(0, 330); } finally { p.done(); }
        count[mark] = (count[mark] ?? 0) + 1;
        console.log(`${mark} ${name}: ${said}`);
    }
} finally {
    await server.down();
}
console.log(`PostgreSQL ${V}: ${JSON.stringify(count)}`);
