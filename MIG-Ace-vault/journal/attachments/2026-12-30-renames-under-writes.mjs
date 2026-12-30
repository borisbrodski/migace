// M7.24-AC-03: how long do the renames of the phase finish hold writes up?
//
//   node MIG-Ace-vault/journal/attachments/2026-12-30-renames-under-writes.mjs <folder of the PostgreSQL binaries>
//
// A table of a million rows with an index and a check constraint; eight sessions that write without a pause; then
// "alter index ... rename to" and "alter table ... rename constraint", a hundred times each. Measured: how long each
// rename takes, and the longest that a write waited while the renames ran, against the longest before them.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as pause } from 'node:timers/promises';
import pg from 'pg';

const [binaries] = process.argv.slice(2);
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-renames-'));
const port = 54421;
const ROWS = 1_000_000;
const RENAMES = 100;

execFileSync(path.join(binaries, 'initdb'), ['-D', path.join(folder, 'data'), '-U', 'tester', '-A', 'trust', '-E', 'UTF8', '--locale=C', '--no-sync']);
execFileSync(path.join(binaries, 'pg_ctl'), ['-D', path.join(folder, 'data'), '-o', `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories=${folder}`, '-l', path.join(folder, 'server.log'), '-w', 'start']);

const connect = async () => {
    const client = new pg.Client({ host: '127.0.0.1', port, user: 'tester', database: 'postgres' });
    await client.connect();
    return client;
};
const percentile = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
const shown = times => {
    const sorted = [...times].sort((a, b) => a - b);
    return `median ${percentile(sorted, 0.5).toFixed(2)} ms, 99 of 100 under ${percentile(sorted, 0.99).toFixed(2)} ms, longest ${sorted.at(-1).toFixed(2)} ms (${sorted.length} measured)`;
};

try {
    const admin = await connect();
    await admin.query("create table order_item (id bigint primary key, title text not null, price_cents integer not null, constraint ck_item_price check (price_cents >= 0))");
    await admin.query(`insert into order_item select n, 'title ' || n, n % 5000 from generate_series(1, ${ROWS}) as n`);
    await admin.query('create index ix_item_title on order_item (title)');
    await admin.query('analyze order_item');

    let phase = 'before';
    let going = true;
    const waits = { before: [], during: [] };
    const writers = Array.from({ length: 8 }, async (_, writer) => {
        const client = await connect();
        let next = ROWS + 1 + writer * 10_000_000;
        while (going) {
            const started = performance.now();
            if (next % 2 === 0) {
                await client.query('insert into order_item values ($1, $2, 1)', [next, `new ${next}`]);
            } else {
                await client.query('update order_item set title = $2 where id = $1', [1 + (next * 7919) % ROWS, `changed ${next}`]);
            }
            waits[phase].push(performance.now() - started);
            next++;
        }
        await client.end();
    });

    await pause(3000);
    phase = 'during';
    const renames = { index: [], constraint: [] };
    for (let round = 0; round < RENAMES; round++) {
        const [from, to] = round % 2 === 0 ? ['', '_renamed'] : ['_renamed', ''];
        let started = performance.now();
        await admin.query(`alter index ix_item_title${from} rename to ix_item_title${to}`);
        renames.index.push(performance.now() - started);
        started = performance.now();
        await admin.query(`alter table order_item rename constraint ck_item_price${from} to ck_item_price${to}`);
        renames.constraint.push(performance.now() - started);
        await pause(20);
    }
    going = false;
    await Promise.all(writers);

    console.log(`PostgreSQL ${(await admin.query('show server_version')).rows[0].server_version}, ${ROWS} rows, 8 sessions that write`);
    console.log(`alter index ... rename to:               ${shown(renames.index)}`);
    console.log(`alter table ... rename constraint:        ${shown(renames.constraint)}`);
    console.log(`a write before the renames:               ${shown(waits.before)}`);
    console.log(`a write while the renames ran:            ${shown(waits.during)}`);
    await admin.end();
} finally {
    execFileSync(path.join(binaries, 'pg_ctl'), ['-D', path.join(folder, 'data'), '-m', 'immediate', 'stop']);
    fs.rmSync(folder, { recursive: true, force: true });
}
