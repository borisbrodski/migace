// two-renames-with-long-names.mjs — two columns of one table, and the same column of two tables, get other names in one rolling upgrade. The names
// are so long that "mig_sync_<table>_<column>" is cut off at 63 bytes. Are both pairs of columns kept the same, and is every value there?
//   [V=18] MIG= RUNNER= node two-renames-with-long-names.mjs [part of a name]
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `long-${process.pid}`);
const long = 'customer_delivery_address_history_of_the_bookshop';   // 49 characters
const S = (title, pairs) => ({ title, pairs });
const stories = [
    S('short names (the measure)', [['book', 'alt_a', 'neu_a'], ['book', 'alt_b', 'neu_b']]),
    S('a long table, two columns', [[long, 'alternative_a', 'neu_a'], [long, 'alternative_b', 'neu_b']]),
    S('a long table, two long columns that differ at their end', [[long, 'street_of_the_first_delivery_address_line_1', 'neu_a'], [long, 'street_of_the_first_delivery_address_line_2', 'neu_b']]),
    S('two long tables that differ at their end', [[`${long}_2025`, 'street_name', 'neu'], [`${long}_2026`, 'street_name', 'neu']]),
    S('the name of the table and of the column meet: a_b + c, a + b_c', [['order_item', 'price', 'neu'], ['order', 'item_price', 'neu']]),
    S('new names of 63 bytes', [['book', 'alt_a', `${'n'.repeat(62)}a`], ['book', 'alt_b', `${'n'.repeat(62)}b`]]),
    S('umlauts, cut in the middle of a letter', [['bücher_über_größere_änderungen_für_schüler', 'straße_für_die_erste_lieferung_ä', 'neu_a'], ['bücher_über_größere_änderungen_für_schüler', 'straße_für_die_erste_lieferung_ö', 'neu_b']]),
    S('Cyrillic, two columns that differ at their end', [['заказ_клиента', 'адрес_доставки_первый', 'neu_a'], ['заказ_клиента', 'адрес_доставки_второй', 'neu_b']]),
    S('Cyrillic, one column', [['заказ_клиента', 'адрес_доставки_первый', 'neu_a']]),
    S('Cyrillic, so long that the checksum is cut off', [['история_адресов_доставки_клиента', 'улица_и_дом_первый', 'neu_a'], ['история_адресов_доставки_клиента', 'улица_и_дом_второй', 'neu_b']]),
];
const q = name => `"${name}"`;

await server.up();
try {
    for (const { title, pairs } of stories.filter(each => each.title.includes(wanted))) {
        const p = new Project('bookshop', { ha: true });
        const tables = [...new Set(pairs.map(each => each[0]))];
        const schema = at => tables.map(table => `create table ${q(table)} (id bigint primary key, ${pairs.filter(each => each[0] === table).map(each => `${q(each[at])} varchar(40)`).join(', ')});\n`).join('');
        const name = text => /^[a-z_][a-z0-9_]*$/.test(text) && text !== 'order' ? text : `"${text}"`;
        try {
            p.schema(schema(1)).baseline('1.0.0').release('1.0.0', { prove: false });
            p.schema(schema(2));
            p.snippet('20280101-0900', 'names', pairs.map(([table, from, to], i) => `  - ren-${i}:\n      column-rename: { table: ${name(table)}, from: ${name(from)}, to: ${name(to)} }\n      new-column:\n        - alter table ${name(table)} add column ${name(to)} varchar(40)\n`).join('\n'), { data: `testdata:\n${tables.map(table => `  - table: ${name(table)}\n    fill: all\n  - table: ${name(table)}\n    fill: required\n`).join('')}` });
            const proof = p.mig('test');
            console.log(`== ${title}\n   proof ${proof.code ? `RED ${proof.out.split('\n').filter(line => /✗|ERROR|error:/.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 420)}` : 'green'}`);
            p.release('1.1.0', { prove: false });
            const c = await new Customer(server, p, title).install('1.0.0', tables.map(table => `insert into ${q(table)} values (1${pairs.filter(each => each[0] === table).map(() => ", 'x'").join('')})`).join('; '));
            const start = await c.command('start', '1.1.0');
            if (start.code) { console.log(`   start STOPS: ${start.short.slice(0, 300)}`); continue; }
            console.log(`   triggers: ${(await c.sql("select string_agg(tgname, ', ' order by tgname) from pg_trigger where tgname like 'mig_sync%'")).trim()}`);
            const wrong = [];
            for (const [i, [table, from, to]] of pairs.entries()) {
                await c.sql(`update ${q(table)} set ${q(from)} = 'old ${i}' where id = 1`);
                const one = (await c.sql(`select ${q(from)} || '/' || ${q(to)} from ${q(table)} where id = 1`)).trim();
                await c.sql(`update ${q(table)} set ${q(to)} = 'new ${i}' where id = 1`);
                const two = (await c.sql(`select ${q(from)} || '/' || ${q(to)} from ${q(table)} where id = 1`)).trim();
                if (one !== `old ${i}/old ${i}` || two !== `new ${i}/new ${i}`) { wrong.push(`pair ${i}: ${one}, then ${two}`); }
            }
            const finish = await c.command('finish', '1.1.0');
            const last = [];
            if (!finish.code) { for (const [table, , to] of pairs) { last.push((await c.sql(`select ${q(to)} from ${q(table)} where id = 1`)).trim()); } }
            const good = !wrong.length && !finish.code && last.every((value, i) => value === `new ${i}`);
            const left = (await c.sql("select count(*) from pg_proc where proname like 'mig_sync%'")).trim();
            console.log(`   ${good ? '✔ right' : `✗ ${wrong.join('; ')}; finish ${finish.code} ${finish.code ? finish.short.slice(0, 260) : ''}; after: ${last.join(', ')}`}; functions left: ${left}`);
        } catch (error) {
            console.log(`   ${error.message.replaceAll('\n', ' ').slice(0, 420)}`);
        } finally {
            p.done();
        }
    }
} finally {
    await server.down();
}
