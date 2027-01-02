// what-the-settings-make-of-a-value.mjs — one proven script, the same rows, and databases whose administrator chose another form for dates, numbers
// or bytes (alter database … set …). A part turns a text into a date, a date into a text, and so on. Has every customer the same values afterwards,
// by the runner and by psql? The measure is a database without such a setting.
//   [V=18] MIG= RUNNER= node what-the-settings-make-of-a-value.mjs [part of a name]
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `sets-${process.pid}`);
const native = sql => `native:\n        postgresql: ${sql}`;
const changes = {
    'text to date, MigQL': { from: 'varchar(40)', to: 'date', row: "'01/02/2026'", test: "'01/02/2026'", part: 'do: alter table book alter column v type date using cast(v as date)' },
    'text to date, native': { from: 'varchar(40)', to: 'date', row: "'01/02/2026'", test: "'01/02/2026'", part: native('alter table book alter column v type date using v::date') },
    // As a careful developer writes it: what does not look like a date becomes empty. The proof is green.
    'text to date where it looks like one': { from: 'varchar(40)', to: 'date', row: "'01/02/2026'", part: native("alter table book alter column v type date using case when v ~ '^[0-9]+/[0-9]+/[0-9]+$' then v::date end") },
    // No text in the rows at all: the constant of the developer itself. In ISO it means the same everywhere.
    'a constant in the script': { from: 'date', to: 'date', row: "'2020-05-01'", part: native("update book set v = '03/04/2026' where id = 1") },
    'a constant in the script, ISO': { from: 'date', to: 'date', row: "'2020-05-01'", part: native("update book set v = '2026-03-04' where id = 1") },
    'date to text, MigQL': { from: 'date', to: 'varchar(40)', row: "'2026-02-01'", part: 'do: alter table book alter column v type varchar(40) using cast(v as varchar(40))' },
    'interval to text': { from: 'interval', to: 'varchar(40)', row: "'1 day 2 hours'", part: native('alter table book alter column v type varchar(40) using v::varchar(40)') },
    'double precision to text': { from: 'double precision', to: 'varchar(40)', row: '0.1::float8 + 0.2', part: native('alter table book alter column v type varchar(40) using v::varchar(40)') },
    'bytes to text': { from: 'bytea', to: 'varchar(40)', row: "'\\x4142'", part: native('alter table book alter column v type varchar(40) using v::varchar(40)') },
    'empty compared with "= null"': { from: 'varchar(40)', to: 'varchar(40)', row: 'null', part: native("update book set v = 'was empty' where v = null") },
};
const settings = {
    'nothing (the measure)': [],
    'datestyle = ISO, DMY': ["datestyle = 'ISO, DMY'"],
    'datestyle = German': ["datestyle = 'German, DMY'"],
    'intervalstyle = iso_8601': ["intervalstyle = 'iso_8601'"],
    'extra_float_digits = 0': ['extra_float_digits = 0'],
    'bytea_output = escape': ["bytea_output = 'escape'"],
    'transform_null_equals = on': ['transform_null_equals = on'],
};
const concerns = { 'datestyle': /date|constant/, 'intervalstyle': /interval/, 'extra_float_digits': /double/, 'bytea_output': /bytes/, 'transform_null_equals': /null/ };
await server.up();
try {
    for (const [change, c] of Object.entries(changes).filter(([each]) => each.includes(wanted))) {
        const p = new Project('bookshop');
        try {
            p.schema(`create table book (id bigint primary key, v ${c.from});\n`).baseline('1.0.0').release('1.0.0', { prove: false });
            p.schema(`create table book (id bigint primary key, v ${c.to});\n`);
            p.snippet('20280101-0900', 'change', `  - change:\n      ${c.part}\n`, { data: `testdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n` });
            const proof = p.mig('test');
            p.release('1.1.0', { prove: false });
            const measure = {};
            for (const [name, sets] of Object.entries(settings)) {
                const key = name.split(' ')[0];
                if (sets.length && !concerns[key].test(change)) { continue; }
                for (const by of ['runner', 'psql']) {
                    const d = await new Customer(server, p, name).install('1.0.0', `insert into book values (1, ${c.row})`);
                    for (const each of sets) { await server.sql('postgres', `alter database ${d.db} set ${each}`); }
                    const r = await d.command('migrate', '1.1.0', { by });
                    const value = (await server.sql(d.db, "set datestyle = 'ISO, MDY'; select coalesce(v::text, 'EMPTY') from book")).trim().split('\n').pop();
                    const word = r.out.split('\n').filter(line => /datestyle|date style|intervalstyle|float_digits|bytea_output|null_equals/i.test(line))[0];
                    measure[by] ??= value;
                    console.log(`${!sets.length ? '·' : value === measure[by] ? '✔' : '✗'} ${change}, ${name}, by ${by}: code ${r.code}${r.code ? ` ${r.short.slice(0, 200)}` : ''}, [${value}]${sets.length && value !== measure[by] ? ` in place of [${measure[by]}], ${word ? `says: ${word.slice(0, 200)}` : 'no word'}` : ''}${sets.length ? '' : `; proof ${proof.code ? `RED ${proof.out.split('\n').filter(line => /✗|ERROR|error:/.test(line)).slice(0, 2).join(' | ').slice(0, 250)}` : 'green'}`}`);
                }
            }
        } catch (error) {
            console.log(`?? ${change}: ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
        } finally {
            p.done();
        }
    }
} finally {
    await server.down();
}
