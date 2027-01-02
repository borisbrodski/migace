// moves.mjs — columns that move to another table: does the copy that "mig make" proposes bring the values over? (M7.28, AC-06)
//
//   RELEASES=<folder of conditions/build.sh>/plain RUNNER=<migace-runner> node moves.mjs [part of a name …]      SHOW=yes prints the snippets
//
// Each shape changes schema/ of a copy of the bookshop. "mig make" writes the snippet; the statement that its todo proposes
// is put before the drop word for word, as somebody in a hurry does it, and "mig test" judges it. Then the script runs
// on a real PostgreSQL with 300 rows in every table, and the values are counted that arrived where they belong.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Server, migrate, run } from '../search/play.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..'), GENERATED = 'schema/101-generated.sql';
const out = (from, line) => text => { const table = text.indexOf(`create table ${from} (`), at = text.indexOf(line, table); if (at < 0) { throw new Error(`no "${line}" in ${from}`); } return text.slice(0, at) + text.slice(at + line.length); };
const into = (table, line) => text => { const at = text.indexOf('(\n', text.indexOf(`create table ${table} (`)) + 2; return `${text.slice(0, at)}  ${line},\n${text.slice(at)}`; };
const add = sql => text => `${text}\n${sql}\n`;
const gone = table => text => { const at = text.indexOf(`create table ${table} (`); return text.slice(0, at) + text.slice(text.indexOf('\n);\n', at) + 4); };
/** change: of the schema; right: how many values are where they belong; wanted: how many there have to be. */
const SHAPES = {
    'split, the key of the old table (the page)': { change: [out('orders', '  ship_by     date,\n'), add('create table shipment (order_id bigint not null, ship_by date, primary key (order_id), constraint fk_shipment_order foreign key (order_id) references orders);')],
        right: 'select count(*) from shipment s join was_orders w on w.id = s.order_id where s.ship_by is not distinct from w.ship_by', wanted: 300 },
    'split, a key of its own and a reference': { change: [out('orders', '  ship_by     date,\n'), add('create table shipment (id bigint not null, order_id bigint not null, ship_by date, primary key (id), constraint uq_shipment_order unique (order_id), constraint fk_shipment_order foreign key (order_id) references orders);')],
        right: 'select count(*) from shipment s join was_orders w on w.id = s.order_id where s.ship_by is not distinct from w.ship_by', wanted: 300 },
    'split, the new table wants a value that nobody has': { change: [out('orders', '  ship_by     date,\n'), add('create table shipment (order_id bigint not null, ship_by date, carrier varchar(50) not null, primary key (order_id), constraint fk_shipment_order foreign key (order_id) references orders);')],
        right: 'select count(*) from shipment', wanted: 'an error' },
    'split of a reference': { change: [out('review', '  customer_id bigint         not null,\n'), out('review', ',\n  constraint fk_review_customer foreign key (customer_id) references customer'), add('create table review_author (review_id bigint not null, customer_id bigint not null, primary key (review_id), constraint fk_ra_review foreign key (review_id) references review, constraint fk_ra_customer foreign key (customer_id) references customer);')],
        right: 'select count(*) from review_author a join was_review w on w.id = a.review_id where a.customer_id = w.customer_id', wanted: 300 },
    'split to two tables with the same column': { change: [out('orders', '  ship_by     date,\n'), add('create table shipment (order_id bigint not null, ship_by date, primary key (order_id), constraint fk_shipment_order foreign key (order_id) references orders);\ncreate table parcel (order_id bigint not null, ship_by date, primary key (order_id), constraint fk_parcel_order foreign key (order_id) references orders);')],
        right: 'select count(*) from shipment s join was_orders w on w.id = s.order_id where s.ship_by is not distinct from w.ship_by', wanted: 300 },
    'split without a reference': { change: [out('review', '  review_text varchar(2000),\n'), add('create table comment (id bigint not null, review_text varchar(2000), primary key (id));')],
        right: 'select count(*) from comment c join was_review w on w.id = c.id where c.review_text = w.review_text', wanted: 300 },
    'a table with another name': { other: text => text.replace('on review (', 'on rating ('), change: [text => text.replace('create table review (', 'create table rating (')],
        right: 'select count(*) from rating r join was_review w on w.id = r.id where r.stars = w.stars and r.review_text = w.review_text', wanted: 300 },
    'to a table that points to the old one': { change: [out('book', '  stock       integer       not null,\n'), into('order_item', 'stock integer')],
        right: 'select count(*) from order_item i join was_book w on w.id = i.book_id where i.stock = w.stock', wanted: 300 },
    'to a table that the old one points to, one row each': { change: [out('review', '  review_text varchar(2000),\n'), into('book', 'review_text varchar(2000)')], one: true,
        right: 'select count(*) from book b join was_review w on w.book_id = b.id where b.review_text = w.review_text', wanted: 300 },
    'to a table that the old one points to, two rows for one': { change: [out('review', '  review_text varchar(2000),\n'), into('book', 'review_text varchar(2000)')],
        right: 'select count(*) from book b where b.review_text is not null', wanted: 'an error' },
    'a table goes, two references between the two': { base: 'create table swap (id bigint not null, given_id bigint not null, taken_id bigint not null, remark varchar(40), primary key (id), constraint fk_s1 foreign key (given_id) references book, constraint fk_s2 foreign key (taken_id) references book);',
        change: [into('book', 'remark varchar(40)')], right: 'select 0', wanted: 'an error' },
};
const mig = (folder, ...args) => { try { return { code: 0, out: execFileSync('node', [process.env.MIG ?? path.join(REPO, 'cli/bin/mig.mjs'), ...args], { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000 }) }; } catch (error) { return { code: error.status ?? error.signal, out: `${error.stdout ?? ''}${error.stderr ?? ''}` }; } };
const words = text => text.split('\n').filter(line => /error|✗|ERROR|FAILED/.test(line) && !/warning/.test(line)).slice(0, 3).map(line => line.trim().slice(0, 330)).join('\n       ');
const ROWS = one => `insert into customer (id, name, email, created_at, loyalty_level) select g, 'Customer ' || g, g || '@example.org', timestamp '2026-01-01', 'GOLD' from generate_series(1, 300) g;
    insert into book (id, title, author, price_cents, stock) select g, 'Book ' || g, 'Author ' || g, 100, g from generate_series(1, 300) g;
    insert into orders (id, customer_id, status, created_at, total_cents, status_id, ship_by) select g, g, 'OPEN', timestamp '2026-02-01', 0, (select min(id) from order_status), date '2026-01-01' + g from generate_series(1, 300) g;
    insert into order_item (id, order_id, book_id, quantity, price_cents) select g, g, g, 1, 100 from generate_series(1, 300) g;
    insert into review (id, book_id, customer_id, stars, review_text, created_at) select g, ${one ? 'g' : '1 + g / 2'}, 301 - g, 1 + g % 5, 'Text ' || g, timestamp '2026-02-01' from generate_series(1, 300) g;
    create table was_orders as select * from orders; create table was_review as select * from review; create table was_book as select * from book;`;

const only = process.argv.slice(2), root = fs.mkdtempSync(path.join(os.tmpdir(), 'moves-')), server = new Server(Number(process.env.POSTGRESQL ?? 18), `moves-${process.pid}`);
await server.up();
let number = 0, bad = 0;
try {
    for (const [name, shape] of Object.entries(SHAPES).filter(([each]) => only.length === 0 || only.some(one => each.includes(one)))) {
        const folder = path.join(root, `p${++number}`), file = path.join(folder, GENERATED), database = `m${number}`, line = (word, text) => console.log(`${word} ${name}: ${text}`);
        fs.cpSync(path.join(REPO, 'examples/bookshop'), folder, { recursive: true });
        if (shape.base) {
            // A table that is there before: made and released first.
            fs.appendFileSync(file, `\n${shape.base}\n`);
            const made = mig(folder, 'make'), kept = mig(folder, 'release', '1.3.0'); if (made.code + kept.code !== 0) { line('BROKEN', `the table before: ${words(made.out + kept.out)}`); bad++; continue; }
            fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(shape.base, ''));
            mig(folder, 'compile', '--output', path.join(folder, 'before.sql'));
        }
        const before = new Set(fs.readdirSync(path.join(folder, 'migrations')));
        fs.writeFileSync(file, shape.change.reduce((text, change) => change(text), fs.readFileSync(file, 'utf8')));
        if (shape.other) { const each = path.join(folder, 'schema/102-indexes.sql'); fs.writeFileSync(each, shape.other(fs.readFileSync(each, 'utf8'))); }
        const make = mig(folder, 'make');
        const snippets = fs.readdirSync(path.join(folder, 'migrations')).filter(each => !before.has(each)).map(each => path.join(folder, 'migrations', each));
        if (snippets.length === 0) { line('BROKEN', `mig make wrote nothing: ${words(make.out) || make.out.slice(-400)}`); bad++; continue; }
        // What the todos say, and the parts as somebody in a hurry completes them.
        const proposals = [];
        for (const each of snippets) {
            let text = fs.readFileSync(each, 'utf8');
            text = text.replace(/^  - ([\w-]+):\n((?:      .*\n|\s*\n)+)/gm, (part, label, body) => {
                const todo = /^      todo: (.*)$/m.exec(body)?.[1]; if (!todo) { return part; }
                const copies = [...todo.matchAll(/"((?:insert|update) [^"]*)"/g)].map(one => one[1]); proposals.push(...(copies.length > 0 ? copies : [`(no copy) ${todo.slice(0, 160)}`]));
                return `${copies.map((copy, i) => `  - copy-${label}-${i + 1}:\n      doc: Copies the values.\n      do: ${copy}\n\n`).join('')}  - ${label}:\n${body.replace(/^      todo: .*\n/m, '')}`;
            });
            fs.writeFileSync(each, text);
            if (process.env.SHOW) { console.log(text.replace(/^/gm, '        ')); }
        }
        console.log(`-- ${name}`); proposals.forEach(each => console.log(`       proposed: ${each}`));
        const test = mig(folder, 'test'); if (test.code !== 0) { console.log(`       mig test: ${test.code}\n       ${words(test.out)}`); }
        const script = path.join(folder, 'after.sql'), compiled = mig(folder, 'compile', '--output', script);
        if (compiled.code !== 0) { const right = shape.wanted === 'an error'; if (!right) { bad++; } line(right ? 'ok    ' : 'BROKEN', `the script cannot be built: ${words(compiled.out)}`); continue; }
        await server.sql('postgres', `create database ${database}`);
        await migrate(server, database, { upgrade: '1.2.1', install: true }); await server.sql(database, ROWS(shape.one));
        const up = await run(process.env.RUNNER, ['migrate', '--yes', '--url', server.url(database), '--user', 'postgres', script], { env: { MIGACE_PASSWORD: server.password } });
        const right = up.code === 0 ? Number((await server.psql(database, shape.right)).out.trim()) : 'an error', ok = right === shape.wanted && (test.code === 0 || shape.wanted === 'an error');
        if (!ok) { bad++; }
        line(ok ? 'ok    ' : 'BROKEN', `${right === 'an error' ? `the run stops: ${/^(?:ERROR|FAILED).*$/m.exec(up.out)?.[0].slice(0, 260)}` : `${right} of 300 values arrived`}`);
    }
} finally { await server.down(); fs.rmSync(root, { recursive: true }); }
console.log(`${bad} of ${number} broken`);
process.exitCode = bad > 0 ? 1 : 0;
