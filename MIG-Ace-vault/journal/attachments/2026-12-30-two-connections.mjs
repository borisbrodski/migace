// M7.22-AC-06: can a client find out with two connections that a pooler in transaction mode stands before the server?
//
//   node MIG-Ace-vault/journal/attachments/2026-12-30-two-connections.mjs <folder of the PostgreSQL binaries> <pgbouncer>
//
// The test: the first connection begins a transaction and notes its backend; the second begins one too; both end,
// the first one first; the first asks for its backend again. With a session of its own the backend never changes.
// Played for the three modes of PgBouncer, for pools of one, two and twenty sessions, quiet and under load.
import { spawn, execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { setTimeout as sleepFor } from 'node:timers/promises';
import pg from 'pg';

const [binaries, pgbouncer] = process.argv.slice(2);
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-two-connections-'));
const [serverPort, poolerPort] = [54411, 54412];
const TRIES = 200;
const sleep = milliseconds => sleepFor(milliseconds);

execFileSync(path.join(binaries, 'initdb'), ['-D', path.join(folder, 'data'), '-U', 'tester', '-A', 'trust', '-E', 'UTF8', '--locale=C', '--no-sync']);
execFileSync(path.join(binaries, 'pg_ctl'), ['-D', path.join(folder, 'data'), '-o', `-p ${serverPort} -c listen_addresses=127.0.0.1 -c unix_socket_directories=${folder} -c max_connections=60`, '-l', path.join(folder, 'server.log'), '-w', 'start']);

const connect = async port => {
    const client = new pg.Client({ host: '127.0.0.1', port, user: 'tester', database: 'postgres' });
    client.on('error', () => undefined);
    await client.connect();
    return client;
};
const backend = async client => (await client.query('select pg_backend_pid() as pid')).rows[0].pid;

/** One try of the test. Gives `found` when the backend changed or the pooler refused the transaction, `missed` otherwise. */
async function oneTry(port) {
    const [first, second] = [await connect(port), await connect(port)];
    try {
        await first.query('begin');
        const before = await backend(first);
        // With a pool of one session the second transaction waits for the first to end.
        const begun = second.query('begin');
        await first.query('commit');
        await begun;
        await second.query('commit');
        return (await backend(first)) !== before ? 'found' : 'missed';
    } catch (error) {
        return /transaction blocks not allowed/.test(error.message) ? 'found' : `error: ${error.message}`;
    } finally {
        await Promise.all([first.end(), second.end()].map(ended => ended.catch(() => undefined)));
    }
}

/** Ten clients that send short statements through the pooler, one after the other, until they are told to stop. */
function load(port) {
    let going = true;
    const clients = Array.from({ length: 10 }, async () => {
        const client = await connect(port);
        while (going) {
            await client.query('select pg_sleep(0.002)').catch(() => undefined);
        }
        await client.end().catch(() => undefined);
    });
    return async () => {
        going = false;
        await Promise.all(clients);
    };
}

async function played(port, busy) {
    const stop = busy ? load(port) : async () => undefined;
    const counts = {};
    for (let index = 0; index < TRIES; index++) {
        const result = await oneTry(port);
        counts[result] = (counts[result] ?? 0) + 1;
    }
    await stop();
    return Object.entries(counts).map(([result, count]) => `${result} ${count}`).join(', ');
}

try {
    console.log(`without a pooler          quiet: ${await played(serverPort, false)}; under load: ${await played(serverPort, true)}`);
    for (const mode of ['session', 'transaction', 'statement']) {
        for (const size of [1, 2, 20]) {
            fs.writeFileSync(path.join(folder, 'pgbouncer.ini'), [
                '[databases]', `postgres = host=127.0.0.1 port=${serverPort} dbname=postgres user=tester`,
                '[pgbouncer]', 'listen_addr = 127.0.0.1', `listen_port = ${poolerPort}`, 'auth_type = any', `pool_mode = ${mode}`,
                `default_pool_size = ${size}`, 'max_client_conn = 200', `logfile = ${path.join(folder, 'pooler.log')}`, `unix_socket_dir = ${folder}`, '',
            ].join('\n'));
            const pooler = spawn(pgbouncer, [path.join(folder, 'pgbouncer.ini')], { stdio: 'ignore' });
            await sleep(700);
            try {
                // In session mode a pool of one session serves one client at a time: the test itself needs two, so it cannot be played there.
                const quiet = mode === 'session' && size === 1 ? 'not played: the second connection waits for the first to close' : await played(poolerPort, false);
                const busy = mode === 'session' && size < 20 ? 'not played: the pool is smaller than the clients of the load' : await played(poolerPort, true);
                console.log(`${mode.padEnd(11)} pool of ${String(size).padStart(2)}   quiet: ${quiet}; under load: ${busy}`);
            } finally {
                pooler.kill();
                await sleep(300);
            }
        }
    }
} finally {
    execFileSync(path.join(binaries, 'pg_ctl'), ['-D', path.join(folder, 'data'), '-m', 'immediate', 'stop']);
    fs.rmSync(folder, { recursive: true, force: true });
}
