// copy-race.mjs — the copy of "Moving columns to another table" in the phase start, while the version before deletes orders.
//
//   RUNNER=<migace-runner> [MIG=<mig.mjs>] [POSTGRESQL=18] [ROWS=20000] [TIMES=10] [PER=50] [LOCK=1] node copy-race.mjs
//
// PER is the number of orders that are deleted in a second. LOCK=1 writes "for key share" behind the copy.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Server, run } from '../search/play.mjs';

const MIG = process.env.MIG ?? path.resolve(import.meta.dirname, '../../../cli/bin/mig.mjs'), home = fs.mkdtempSync(path.join(os.tmpdir(), 'race-'));
const ROWS = Number(process.env.ROWS ?? 20000), TIMES = Number(process.env.TIMES ?? 10), PER = Number(process.env.PER ?? 50), LOCK = process.env.LOCK !== undefined;
const server = new Server(Number(process.env.POSTGRESQL ?? 18), `race-${process.pid}`), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const mig = async (...args) => { const said = await run('env', ['-C', home, process.execPath, MIG, ...args]); if (said.code !== 0) { console.log(`mig ${args.join(' ')}\n${said.out}`); process.exit(1); } return said.out; };
const schema = text => fs.writeFileSync(path.join(home, 'schema/101.sql'), text);
for (const folder of ['schema', 'migrations']) { fs.mkdirSync(path.join(home, folder)); }
fs.writeFileSync(path.join(home, 'migace.yaml'), 'dialects: [postgresql]\nname: bookshop\nha:\n  enabled: true\n');
schema('create table orders (id bigint primary key, customer varchar(50) not null, ship_by date);');
await mig('baseline', '1.0.0', '--no-llm'); await mig('release', '1.0.0', '--ha-relevant'); await mig('ha-baseline', '1.0.0'); await mig('compile', '--output', path.join(home, '1.0.0.sql'));
schema('create table orders (id bigint primary key, customer varchar(50) not null);\ncreate table shipment (order_id bigint primary key references orders, ship_by date, carrier varchar(50));');
await run('env', ['-C', home, process.execPath, MIG, 'make', '--no-llm', '--batch']); // its code says that a todo is left
const file = path.join(home, 'migrations', fs.readdirSync(path.join(home, 'migrations'))[0]), copy = `insert into shipment (order_id, ship_by) select id, ship_by from orders where ship_by is not null${LOCK ? ' for key share' : ''}`;
fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^ *todo: .*\n/gm, '').replace(/^( {2}- orders-drop-column-ship-by:)$/m, `  - copy:\n      doc: Copies the days.\n      native:\n        postgresql: ${copy}\n\n  - copy-again:\n      phase: finish\n      doc: Copies the days once more.\n      native:\n        postgresql: ${copy} on conflict (order_id) do update set ship_by = excluded.ship_by\n\n$1\n      phase: finish`.replace(/ for key share on conflict/, ' on conflict')));
await mig('test'); await mig('release', '1.1.0', '--ha-relevant'); await mig('compile', '--output', path.join(home, '1.1.0.sql'));
console.log('proven');

const runner = (command, script, database, ...args) => run(process.env.RUNNER, [command, ...args, '--yes', '--url', server.url(database), '--user', 'postgres', path.join(home, script)], { env: { MIGACE_PASSWORD: server.password } });
await server.up(); let failed = 0, again = 0;
try {
    for (let i = 0; i < TIMES; i++) {
        const database = `race_${i}`; await server.sql('postgres', `create database ${database}`);
        const installed = await runner('migrate', '1.0.0.sql', database, '--install'); if (installed.code !== 0) { console.log(installed.out); process.exitCode = 1; break; }
        await server.sql(database, `insert into orders select i, 'customer ' || i, date '2026-01-01' + (i % 300)::int from generate_series(1, ${ROWS}) i; analyze orders;`);
        // The version before, in one session: an order goes, each in a transaction of its own.
        const deletes = server.sql(database, `do $$ declare until timestamptz := clock_timestamp() + interval '12 seconds'; begin while clock_timestamp() < until loop delete from orders where id = (select id from orders where id >= (random() * ${ROWS})::int order by id limit 1); commit; perform pg_sleep(${1 / PER}); end loop; end $$`).catch(error => String(error));
        await wait(1000); const begun = Date.now(), said = await runner('start', '1.1.0.sql', database), took = Date.now() - begun;
        const line = said.out.split('\n').find(each => /ERROR|FAILED/.test(each)); if (said.code !== 0) { failed++; }
        let second = ''; if (said.code !== 0) { const more = await runner('start', '1.1.0.sql', database); again += more.code === 0 ? 1 : 0; second = `; started once more: ${more.code === 0 ? 'done' : 'failed'}`; }
        console.log(`${i + 1}: start ${said.code === 0 ? 'done' : 'FAILED'} in ${took} ms${line ? `: ${line.trim().slice(0, 200)}` : ''}${second}`); if (i === 0 && said.code !== 0) { console.log(said.out); }
        await deletes; await server.sql('postgres', `drop database ${database} with (force)`);
    }
    console.log(`${ROWS} orders, ${PER} deletes a second${LOCK ? ', for key share' : ''}: start failed ${failed} of ${TIMES} times; a second start went through ${again} times`);
} finally { await server.down(); }
