// shapes.mjs — a new table of many shapes: does "mig make" write test rows with which "mig test" proves it?
//
//   node tests/field/make/shapes.mjs [part of a name …]      SHOW=yes prints the snippets, KEEP=yes leaves the projects
//
// Each shape goes into a copy of the bookshop of its own. It needs "npm run build" and no server.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SHAPES = {
    'a friend, two keys to one table and a check that they differ': `create table friend (customer_id bigint not null, friend_id bigint not null, primary key (customer_id, friend_id), constraint fk_f1 foreign key (customer_id) references customer, constraint fk_f2 foreign key (friend_id) references customer, constraint ck_friend check (customer_id <> friend_id));`,
    'a key of a reference and a kind with a check': `create table customer_address (customer_id bigint not null, kind varchar(10) not null, street varchar(100), primary key (customer_id, kind), constraint fk_a foreign key (customer_id) references customer, constraint ck_kind check (kind in ('home', 'work')));`,
    'a key of a reference and a boolean': `create table price_flag (book_id bigint not null, sale boolean not null, note varchar(20), primary key (book_id, sale), constraint fk_pf foreign key (book_id) references book);`,
    'a unique index for the active rows only': `create table voucher (id bigint not null, customer_id bigint not null, active boolean not null, note varchar(20), primary key (id), constraint fk_v foreign key (customer_id) references customer); create unique index ux_voucher on voucher (customer_id) where active;`,
    'a unique index with nulls not distinct': `create table seat (id bigint not null, customer_id bigint, note varchar(20), primary key (id), constraint fk_seat foreign key (customer_id) references customer, constraint uq_seat unique nulls not distinct (customer_id));`,
    'the key is a reference to the reference data': `create table status_colour (status_id bigint not null, colour varchar(20), primary key (status_id), constraint fk_sc foreign key (status_id) references order_status);`,
    'a chain of three': `create table a1 (customer_id bigint not null, n varchar(20), primary key (customer_id), constraint fk_a1 foreign key (customer_id) references customer); create table a2 (customer_id bigint not null, n varchar(20), primary key (customer_id), constraint fk_a2 foreign key (customer_id) references a1); create table a3 (customer_id bigint not null, n varchar(20), primary key (customer_id), constraint fk_a3 foreign key (customer_id) references a2);`,
    'the key refers to two tables at once': `create table gift (id bigint not null, n varchar(20), primary key (id), constraint fk_g1 foreign key (id) references customer, constraint fk_g2 foreign key (id) references book);`,
    'a reference to a unique column that is no key': `create table mail_block (code varchar(20) not null, why varchar(20), primary key (code), constraint fk_mb foreign key (code) references order_status (code));`,
    'a tree in one table': `create table category (id bigint not null, parent_id bigint, name varchar(50) not null, primary key (id), constraint fk_cat foreign key (parent_id) references category, constraint uq_cat unique (parent_id, name));`,
    'a composite reference as the key': `create table shelf (room integer not null, no integer not null, note varchar(20), primary key (room, no)); create table shelf_label (room integer not null, no integer not null, label varchar(20), primary key (room, no), constraint fk_sl foreign key (room, no) references shelf);`,
    'three references as the key': `create table pick (customer_id bigint not null, book_id bigint not null, order_id bigint not null, n varchar(20), primary key (customer_id, book_id, order_id), constraint fk_p1 foreign key (customer_id) references customer, constraint fk_p2 foreign key (book_id) references book, constraint fk_p3 foreign key (order_id) references orders);`,
    'no reference: a key with a check': `create table setting (name varchar(20) not null, val varchar(20), primary key (name), constraint ck_s check (name in ('mail', 'tax')));`,
    'no reference: a unique column with a check': `create table region (id bigint not null, code varchar(5) not null, note varchar(20), primary key (id), constraint uq_r unique (code), constraint ck_r check (code in ('eu', 'us', 'as')));`,
    'no reference: a unique number with a check': `create table slot (id bigint not null, no integer not null, note varchar(20), primary key (id), constraint uq_slot unique (no), constraint ck_slot check (no between 1 and 9));`,
    'a kind without a check': `create table customer_phone (customer_id bigint not null, kind varchar(10) not null, no varchar(30), primary key (customer_id, kind), constraint fk_ph foreign key (customer_id) references customer);`,
};

function mig(folder, ...args) {
    try { return { code: 0, out: execFileSync('node', [process.env.MIG ?? path.join(REPO, 'cli/bin/mig.mjs'), ...args], { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000 }) }; }
    catch (error) { return { code: error.status ?? error.signal, out: `${error.stdout ?? ''}${error.stderr ?? ''}` }; }
}
const words = out => out.split('\n').filter(line => /^mig |error:|✗|ERROR/.test(line.trim()) && !/warning/.test(line)).slice(0, 4).map(line => `       ${line.trim().slice(0, 260)}`).join('\n');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shapes-')), only = process.argv.slice(2);
let bad = 0;
for (const [i, [name, sql]] of Object.entries(SHAPES).entries()) {
    if (only.length > 0 && !only.some(each => name.includes(each))) { continue; }
    const project = path.join(root, String(i));
    fs.cpSync(path.join(REPO, 'examples/bookshop'), project, { recursive: true });
    fs.writeFileSync(path.join(project, 'schema/104-new.sql'), `${sql.replaceAll('; ', ';\n')}\n`);
    const make = mig(project, 'make', 'new-table', '--single-snippet', '--batch', '--no-llm'), test = make.code === 0 ? mig(project, 'test') : undefined;
    const ok = test?.code === 0;
    if (!ok) { bad++; }
    console.log(`${ok ? 'ok    ' : 'BROKEN'} ${name}: make ${make.code}, test ${test?.code ?? '-'}`);
    if (!ok) { console.log(words((test ?? make).out)); }
    if (process.env.SHOW) { for (const file of fs.readdirSync(path.join(project, 'migrations')).filter(each => each.includes('new-table'))) { console.log(fs.readFileSync(path.join(project, 'migrations', file), 'utf8')); } }
}
if (!process.env.KEEP) { fs.rmSync(root, { recursive: true, force: true }); }
process.exitCode = bad > 0 ? 1 : 0;
