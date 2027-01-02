// start-old-finish-new.mjs — bd006598 gave the trigger of a rename another name. A host has the phase start of 1.1.0 behind it, from a script that an
// older MIG-Ace built, with the trigger of the old name. The script that goes on was built by the newer one: the same release built again, or 1.2.0,
// which the author released after the change of the tool. Each version writes in every moment in which its column is there. Are the columns the
// same, is every value there at the end, is a trigger left over?
//   OLD_MIG=<mig.mjs before> OLD_RUNNER= MIG= RUNNER= [V=18] node start-old-finish-new.mjs
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Project } from '../stories/book.mjs';
import { run, Server } from './play.mjs';

const { OLD_MIG, OLD_RUNNER, MIG, RUNNER } = process.env, server = new Server(Number(process.env.V ?? 18), `mixd-${process.pid}`);
const old = { mig: OLD_MIG, runner: OLD_RUNNER, name: 'old' }, now = { mig: MIG, runner: RUNNER, name: 'new' };
const p = new Project('bookshop', { ha: true });
const mig = (tool, ...args) => { const said = spawnSync(process.execPath, [tool.mig, ...args], { cwd: p.home, encoding: 'utf8' }); if (said.status) { throw new Error(`${tool.name} mig ${args.join(' ')}: ${said.stdout}${said.stderr}`.slice(0, 700)); } return said.stdout + said.stderr; };
const scripts = {}, compile = (tool, version) => { const file = `${version}-${tool.name}.sql`; mig(tool, 'compile', '--output', file); scripts[`${version} ${tool.name}`] = path.join(p.home, file); };
const table = (column, more = '') => `create table customer (id bigint primary key, name varchar(40), ${column} varchar(60)${more});\n`;
const data = 'testdata:\n  - table: customer\n    fill: all\n  - table: customer\n    fill: required\n';

p.schema(table('mail')); mig(old, 'baseline', '1.0.0', '--no-llm'); mig(old, 'release', '1.0.0', '--ha-relevant'); mig(old, 'ha-baseline', '1.0.0'); compile(old, '1.0.0');
p.schema(table('email')).snippet('20280101-0900', 'ren', '  - ren:\n      column-rename: { table: customer, from: mail, to: email }\n      new-column:\n        - alter table customer add column email varchar(60)\n', { data });
mig(old, 'release', '1.1.0', '--ha-relevant'); compile(old, '1.1.0'); compile(now, '1.1.0');
p.schema(table('email', ', phone varchar(40)')).snippet('20280201-0900', 'phone', '  - phone:\n      do: alter table customer add column phone varchar(40)\n', { data });
mig(now, 'release', '1.2.0', '--ha-relevant'); compile(now, '1.2.0');
for (const [name, file] of Object.entries(scripts)) { const text = fs.readFileSync(file, 'utf8'); console.log(`script ${name}: trigger ${/~mig_sync/.test(text) ? '~mig_sync' : /mig_sync_customer/.test(text) ? 'mig_sync' : 'none'}`); }

const ways = {
    'old all the way (the measure)': ['start 1.1.0 old', 'finish 1.1.0 old'],
    'new all the way (the measure)': ['start 1.1.0 new', 'finish 1.1.0 new'],
    'start old, finish new': ['start 1.1.0 old', 'finish 1.1.0 new'],
    'start old, start new, finish new': ['start 1.1.0 old', 'start 1.1.0 new', 'finish 1.1.0 new'],
    'start new, finish old': ['start 1.1.0 new', 'finish 1.1.0 old'],
    'start old, 1.2.0 in two phases': ['start 1.1.0 old', 'start 1.2.0 new', 'finish 1.2.0 new'],
    'start old, 1.2.0 as a whole run': ['start 1.1.0 old', 'migrate 1.2.0 new'],
    'start old, finish old, 1.2.0': ['start 1.1.0 old', 'finish 1.1.0 old', 'start 1.2.0 new', 'finish 1.2.0 new'],
};
await server.up();
try {
    let n = 0;
    for (const [title, steps] of Object.entries(ways)) {
        const db = `m${n += 1}`, lines = [], expected = {}; let id = 100, code = 0;
        const go = async (word, which, ...more) => run(which.endsWith('old') ? old.runner : now.runner, [word, ...(word === 'check' ? [] : ['--yes']), ...more, '--url', server.url(db), '--user', 'postgres', scripts[which]], { env: { MIGACE_PASSWORD: server.password, JAVA_OPTS: '-Xmx200m' } });
        const ask = async sql => { const r = await server.psql(db, sql); return r.code ? `ERROR ${r.out.trim().split('\n')[0].slice(0, 140)}` : r.out.trim(); };
        await server.sql('postgres', `create database ${db}`);
        const first = await go('migrate', '1.0.0 old', '--install');
        if (first.code) { console.log(`?? ${title}: 1.0.0 is not installed: ${first.out.slice(-300)}`); continue; }
        const columns = () => ask("select string_agg(attname, ',' order by attnum) from pg_attribute where attrelid = 'customer'::regclass and attname in ('mail', 'email') and not attisdropped");
        const write = async () => { for (const column of (await columns()).split(',')) { id += 1; const mine = `w${id}@example.com`, made = await ask(`insert into customer (id, name, ${column}) values (${id}, 'n${id}', 'x${id}@example.com'); update customer set ${column} = '${mine}' where id = ${id}`); if (/^ERROR/.test(made)) { lines.push(`a write to ${column}: ${made}`); } else { expected[id] = mine; } } };
        await write();
        for (const step of steps) {
            const [word, ...which] = step.split(' '), r = await go(word, which.join(' ')); code ||= r.code;
            await write();
            const two = (await columns()).includes(',');
            lines.push(`${step}: ${r.code}${r.code ? ` ${r.out.split('\n').filter(line => /FAILED|ERROR|refus|too old/.test(line)).slice(0, 1).join('').slice(0, 300)}` : ''}; triggers ${await ask("select coalesce(string_agg(tgname::text, ', ' order by tgname), 'none') from pg_trigger where not tgisinternal")}${two ? `, rows that differ ${await ask('select count(*) from customer where mail is distinct from email')}` : ''}`);
        }
        const left = (await columns()).split(',').pop();
        const rows = Object.fromEntries((await ask(`select string_agg(id || '=' || coalesce(${left}, 'EMPTY'), ' ') from customer`)).split(' ').map(each => each.split('=')));
        const wrong = Object.entries(expected).filter(([key, value]) => rows[key] !== value).map(([key, value]) => `${value} is ${rows[key]}`);
        const rest = await ask("select (select count(*) from pg_trigger where not tgisinternal) || ' triggers, ' || (select count(*) from pg_proc where pronamespace = 'public'::regnamespace) || ' functions'");
        const check = await go('check', steps.at(-1).split(' ').slice(1).join(' '));
        const refused = code && !wrong.length && lines.every(line => !/differ [1-9]/.test(line)); const good = !code && !wrong.length && rest === '0 triggers, 0 functions' && check.code === 0 && await columns() === 'email';
        console.log(`${good ? '✔' : refused ? '○ refused, nothing lost' : '✗'} ${title}: ${Object.keys(expected).length} values, ${wrong.length} wrong ${wrong.slice(0, 3).join(', ')}; left: ${await columns()}, ${rest}; check ${check.code}\n      ${lines.join('\n      ')}`);
    }
} finally {
    await server.down();
    p.done();
}
