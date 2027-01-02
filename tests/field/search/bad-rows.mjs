// bad-rows.mjs — P12: "Where a real row breaks a part, the message names the part and the rows."
//
//   PROJECT=<a project with ha.enabled, e.g. <tree>/project> RUNNER=<migace-runner> node bad-rows.mjs [case…]
//
// One snippet for each kind of statement that an old row can break, in a copy of the bookshop (without phases) and in a
// copy of PROJECT (with phases; MIG-Ace then writes other statements). A table "wish" of three good rows and one bad one
// (number 900001) stands in the database. The run has to fail; what it printed and what the ledger holds is asked for the
// part, the table, the bad row (its number or its value), and then the row is repaired as an administrator does
// it, and the same script has to come to its end. Needs "npm run build".
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from './play.mjs';
import { run } from './play.mjs';
import { said } from '../tree/checks.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'), RUNNER = process.env.RUNNER;
const action = (name, words) => `${name}: ${words}`, sql = words => `do: |\n          ${words}`;
const BAD = 900001;
/** The part, what the bad row holds (wish: id, book_id, price, code, note), and what an administrator does about it. */
const CASES = {
    'check, statement': [sql('alter table wish add constraint ck_wish_price check (price < 1000)'), { price: 54321 }, 'price = 1', '54321'],
    'check, action': [action('constraint-add-check', '\n          name: ck_wish_price\n          table: wish\n          check: price < 1000'), { price: 54321 }, 'price = 1', '54321'],
    'foreign key, statement': [sql('alter table wish add constraint fk_wish_book foreign key (book_id) references book'), { book_id: 76543 }, 'book_id = null', '76543'],
    'foreign key, action': [action('constraint-add-foreign-key', '{ name: fk_wish_book, table: wish, columns: book_id, references: book }'), { book_id: 76543 }, 'book_id = null', '76543'],
    'not null, statement': [sql('alter table wish alter column code set not null'), { code: null }, "code = 'Z'"],
    'not null, action': [action('column-set-not-null', '{ table: wish, column: code }'), { code: null }, "code = 'Z'"],
    'unique constraint': [sql('alter table wish add constraint uq_wish_code unique (code)'), { code: 'A' }, "code = 'Z'", '(A)'],
    'unique index': [sql('create unique index uq_wish_code on wish (code)'), { code: 'A' }, "code = 'Z'", '(A)'],
    'a shorter type': [sql('alter table wish alter column note type varchar(10)'), { note: 'much longer than ten' }, "note = 'short'", 'much longer'],
    'division by zero': [sql('update wish set price = 1000 / price'), { price: 0 }, 'price = 1'],
    'division by zero, batch': [`${sql('update wish set price = 1000 / price')}\n        batch: 2 by id`, { price: 0 }, 'price = 1'],
    'a text that is no number': [sql('update wish set price = cast(note as integer) where note is not null'), { note: 'twelve' }, "note = '12'", 'twelve'],
    'a value too long': [sql('update wish set code = note where note is not null'), { note: 'much longer than ten' }, "note = 'short'", 'much longer'],
    'a check that stands': [sql('update wish set stars = price where price is not null'), { price: 9 }, 'price = 1', `${BAD}`],
    'null into a mandatory column': [sql('update wish set must = note'), { note: null }, "note = '12'", `${BAD}`],
    'insert, key twice': [sql('insert into wish_copy (id, code) select w.price, w.code from wish w'), { price: 1 }, 'price = 77', '(1)'],
    'delete, still used': [sql('delete from wish where id > 900000'), { used: true }, undefined, `${BAD}`],
    'expect-rows': [`${sql('delete from wish where price = 0')}\n        expect-rows: { exactly: 0 }`, { price: 0 }, 'price = 1'],
    'verify-before': [`${sql("update wish set note = 'x' where code = 'B'")}\n        verify-before:\n          - all: wish.price > 0`, { price: 0 }, 'price = 1'],
    'verify-after': [`${sql("update wish set note = 'x' where code = 'B'")}\n        verify-after:\n          - all: wish.price > 0`, { price: 0 }, 'price = 1'],
    'native SQL': [`native:\n          postgresql: update wish set price = 1000 / price`, { price: 0 }, 'price = 1'],
};
const only = process.argv.slice(2), root = fs.mkdtempSync(path.join(os.tmpdir(), 'bad-rows-')), server = new Server(Number(process.env.POSTGRESQL ?? 18), `badrows-${process.pid}`);
const PROJECTS = { plain: path.join(REPO, 'examples/bookshop'), phases: process.env.PROJECT };
const compile = folder => { execFileSync('node', [process.env.MIG ?? path.join(REPO, 'cli/bin/mig.mjs'), 'compile'], { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); return execFileSync('find', [folder, '-name', 'migration-script-pg.sql', '-newer', path.join(folder, 'migace.yaml')], { encoding: 'utf8' }).split('\n').filter(each => each && !/releases/.test(each))[0]; };
const literal = value => value === null ? 'null' : typeof value === 'number' ? value : `'${value}'`;
let odd = 0;
await server.up();
try {
    for (const [way, from] of Object.entries(PROJECTS)) {
        if (!from) { continue; }
        const project = path.join(root, way);
        fs.cpSync(from, project, { recursive: true }); fs.utimesSync(path.join(project, 'migace.yaml'), 0, 0);
        const base = path.join(root, `${way}-base`, 'migration-script-pg.sql'); fs.mkdirSync(path.dirname(base)); fs.copyFileSync(compile(project), base);
        fs.copyFileSync(compile(project).replace(/\.sql$/, '.json'), base.replace(/\.sql$/, '.json'));
        const env = { MIGACE_PASSWORD: server.password };
        const go = (database, script, ...more) => run(RUNNER, ['migrate', '--yes', ...more, '--url', server.url(database), '--user', 'postgres', script], { env });
        for (const [name, [part, bad, repair, value]] of Object.entries(CASES)) {
            if (only.length > 0 && !only.some(each => name.includes(each))) { continue; }
            const database = `b${odd++}_${way}`, file = path.join(project, 'migrations/20261231-0900-wish.migql.yaml');
            fs.writeFileSync(file, `migration: 20261231-0900-wish\nuid: 01JM0000000000000000000099\n\nparts:\n  - the-part:\n        ${part}\n`);
            let script;
            try { script = compile(project); } catch (error) { console.log(`-      ${way}, ${name}: the build refuses it: ${`${error.stdout}${error.stderr}`.split('\n').filter(line => /error/i.test(line)).slice(0, 2).join(' ').slice(0, 300)}`); continue; }
            await server.sql('postgres', `create database ${database}`);
            const install = await go(database, base, '--install');
            if (install.code !== 0) { throw new Error(install.out); }
            const row = { id: BAD, book_id: null, price: 3, code: 'D', note: '4', ...bad }; delete row.used;
            await server.sql(database, `create table wish (id bigint primary key, book_id bigint, price integer, code varchar(10), note varchar(40), stars integer constraint ck_wish_stars check (stars <= 5), must varchar(40) not null default 'm');
                create table wish_copy (id bigint primary key, code varchar(10)); create table wish_use (wish_id bigint references wish);
                insert into wish (id, price, code, note) values (1, 1, 'A', '1'), (2, 2, 'B', '2'), (3, 4, 'C', '3');
                insert into wish (${Object.keys(row)}) values (${Object.values(row).map(literal)});${bad.used ? `insert into wish_use values (${BAD});` : ''}`);
            const answer = await go(database, script), words = said(answer.out);
            const ledger = await server.sql(database, "select coalesce(string_agg(concat_ws(' | ', error_code, error_message, error_detail, error_context), ' // '), '') from mig_part_run where state = 'failed'");
            const has = text => ({ part: /the-part/.test(text), table: /wish/.test(text.replace(/20261231-0900-wish/g, '')), row: text.includes(String(BAD)) || (value !== undefined && text.includes(value)) });
            const printed = has(words), kept = has(ledger);
            if (repair) { await server.sql(database, `update wish set ${repair} where id = ${BAD}`); } else { await server.sql(database, 'delete from wish_use'); }
            const again = await go(database, script);
            const told = found => Object.entries(found).map(([what, yes]) => yes ? what : `NO ${what}`).join(', ');
            console.log(`${answer.code === 0 ? 'PASSED' : again.code === 0 ? 'ok    ' : 'STUCK '} ${way}, ${name}: printed ${told(printed)}; ledger ${told({ table: kept.table, row: kept.row })}`);
            if (process.env.SHOW) { console.log(words.split('\n').filter(line => /ERROR|DETAIL|HINT|FAILED|the-part|wish/.test(line)).slice(0, 8).map(line => `         ${line.slice(0, 420)}`).join('\n')); console.log(`         ledger: ${ledger.slice(0, 400)}`); }
            if (again.code !== 0) { console.log(`         again: ${said(again.out).split('\n').filter(line => /ERROR|FAILED/.test(line)).slice(-2).join(' ').slice(0, 500)}`); }
            await server.sql('postgres', `drop database ${database} with (force)`);
        }
    }
} finally { await server.down(); fs.rmSync(root, { recursive: true, force: true }); }
