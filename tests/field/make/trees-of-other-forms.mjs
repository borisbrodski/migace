// trees-of-other-forms.mjs — since 270fec6e the first row of a tree may refer to itself. Other forms of such a table: a key of two columns, an
// identity, a uuid, a key that refers to another unique column, two keys to itself, a check that forbids a row to be its own parent, a tree that
// another table refers to, and two tables that refer to each other. Baseline, a change, the proof, and the upgrade of a customer.
//   [V=18] MIG= RUNNER= node trees-of-other-forms.mjs [part of a name]
import { Customer, Project } from '../stories/book.mjs';
import { Server } from '../search/play.mjs';

const wanted = process.argv[2] ?? '';
const server = new Server(Number(process.env.V ?? 18), `tree-${process.pid}`);
const forms = {
    'a key of two columns': ['shop_id bigint not null, id bigint not null, parent_id bigint not null, primary key (shop_id, id), foreign key (shop_id, parent_id) references category (shop_id, id)', '', "insert into category (shop_id, id, parent_id) values (1, 1, 1), (1, 2, 1)"],
    'an identity': ['id bigint generated always as identity primary key, parent_id bigint not null references category (id)', '', 'insert into category (parent_id) values (1), (1)'],
    'a uuid with a default': ['id uuid primary key default gen_random_uuid(), parent_id uuid not null references category (id)', '', "insert into category (id, parent_id) values ('a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11')"],
    'a reference to another unique column': ['id bigint primary key, code varchar(10) not null unique, parent_code varchar(10) not null references category (code)', '', "insert into category (id, code, parent_code) values (1, 'all', 'all')"],
    'two references to itself': ['id bigint primary key, parent_id bigint not null references category (id), root_id bigint not null references category (id)', '', 'insert into category (id, parent_id, root_id) values (1, 1, 1)'],
    'every parent once': ['id bigint primary key, parent_id bigint not null unique references category (id)', '', 'insert into category (id, parent_id) values (1, 1)'],
    'a check against its own parent': ['id bigint primary key, parent_id bigint not null references category (id), check (id <> parent_id)', '', ''],
    'another table refers to the tree': ['id bigint primary key, parent_id bigint not null references category (id)', 'create table book (id bigint primary key, category_id bigint not null references category (id));\n', 'insert into category (id, parent_id) values (1, 1); insert into book values (1, 1)'],
    'the tree refers to another table': ['id bigint primary key, parent_id bigint not null references category (id), shop_id bigint not null references shop (id)', '', 'insert into shop values (1); insert into category (id, parent_id, shop_id) values (1, 1, 1)', 'create table shop (id bigint primary key);\n'],
};
const short = out => out.split('\n').filter(line => /✗|ERROR|error:|mig baseline:|left out|no row/i.test(line)).slice(0, 2).map(line => line.trim()).join(' | ').slice(0, 330);
await server.up();
try {
    for (const [name, [columns, more, rows, first = '']] of Object.entries(forms).filter(([each]) => each.includes(wanted))) {
        const p = new Project('bookshop');
        try {
            const schema = extra => `${first}create table category (${columns}${extra});\n${more}`;
            p.schema(schema(''));
            const baseline = p.mig('baseline', '1.0.0', '--no-llm');
            if (baseline.code) { console.log(`✗ ${name}: baseline ${baseline.code}: ${short(baseline.out)}`); continue; }
            p.release('1.0.0', { prove: false });
            p.schema(schema(', label varchar(40)'));
            const make = p.mig('make', '--batch', '--no-llm');
            const proof = p.mig('test');
            let server1 = '';
            if (!proof.code && rows) {
                p.release('1.1.0', { prove: false });
                const c = await new Customer(server, p, name).install('1.0.0', rows);
                const r = await c.command('migrate', '1.1.0');
                server1 = `; server ${r.code}, ${(await c.sql('select count(*) from category')).trim()} rows`;
            }
            console.log(`${proof.code ? '✗' : '✔'} ${name}: baseline 0${short(baseline.out) ? ` (${short(baseline.out)})` : ''}, make ${make.code}, proof ${proof.code ? `RED ${short(proof.out)}` : 'green'}${server1}`);
        } catch (error) {
            console.log(`?? ${name}: ${error.message.replaceAll('\n', ' ').slice(0, 300)}`);
        } finally {
            p.done();
        }
    }
} finally {
    await server.down();
}
