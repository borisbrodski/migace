// What a pooler in transaction mode does to the lock of a run and to the settings of its session.
// A PostgreSQL 14 of this computer in a folder of the scratchpad, and PgBouncer 1.16.1 in front of it.
import { execFileSync, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import pg from 'pg';

// A folder with the unpacked package of PgBouncer in root/ (apt-get download pgbouncer; dpkg -x pgbouncer_*.deb root).
const here = process.argv[2];
const bin = '/usr/lib/postgresql/14/bin';
const data = path.join(here, 'data');
const PORT = 54391;
const POOLED = 54392;
const sleep = ms => wait(ms);

fs.rmSync(data, { recursive: true, force: true });
execFileSync(path.join(bin, 'initdb'), ['-D', data, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8'], { stdio: 'ignore' });
execFileSync(path.join(bin, 'pg_ctl'), ['-D', data, '-o', `-p ${PORT} -c listen_addresses=127.0.0.1 -c unix_socket_directories=''`, '-w', 'start', '-l', path.join(here, 'server.log')], { stdio: 'ignore' });
fs.writeFileSync(path.join(here, 'users.txt'), '"postgres" ""\n');
fs.writeFileSync(path.join(here, 'pgbouncer.ini'), `[databases]
postgres = host=127.0.0.1 port=${PORT} dbname=postgres user=postgres
[pgbouncer]
listen_addr = 127.0.0.1
listen_port = ${POOLED}
auth_type = any
auth_file = ${here}/users.txt
pool_mode = transaction
default_pool_size = 5
logfile = ${here}/pgbouncer.log
pidfile = ${here}/pgbouncer.pid
`);
const bouncer = spawn(path.join(here, 'root/usr/sbin/pgbouncer'), [path.join(here, 'pgbouncer.ini')], { stdio: 'ignore' });
await sleep(1000);

const client = async port => {
    const one = new pg.Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' });
    await one.connect();
    return one;
};
const value = async (connection, sql) => Object.values((await connection.query(sql)).rows[0])[0];

try {
    const direct = await client(PORT);
    console.log('server:', await value(direct, 'show server_version'));

    // A. The lock of a session, taken through the pooler.
    const run = await client(POOLED);
    const other = await client(POOLED);
    console.log('A1 the run takes the lock:', await value(run, 'select pg_try_advisory_lock(4242)'), 'in the backend', await value(run, 'select pg_backend_pid()'));
    // Another client begins a transaction: it gets the server connection that the run just gave back.
    await other.query('begin');
    console.log('A2 another client, in a transaction, is in the backend', await value(other, 'select pg_backend_pid()'));
    console.log('A3 the other client asks for the same lock and gets it:', await value(other, 'select pg_try_advisory_lock(4242)'), '(the lock belongs to the backend, and both use it)');
    console.log('A4 the run is now in the backend', await value(run, 'select pg_backend_pid()'));
    console.log('A5 the run gives the lock back:', await value(run, 'select pg_advisory_unlock(4242)'), '(false: this backend never had it)');
    await other.query('commit');
    console.log('A6 who holds the lock, seen by the server:', JSON.stringify((await direct.query("select pid, mode from pg_locks where locktype = 'advisory'")).rows));
    const third = await client(PORT);
    console.log('A7 a session that connects to the server itself asks for the lock:', await value(third, 'select pg_try_advisory_lock(4242)'), '(nobody runs, and the lock is still held)');
    await third.end();

    // B. A setting of the session, as the script keeps its state.
    await other.query('begin');
    await other.query('select 1');
    console.log('B1 the run sets a setting of its session, in the backend', await value(run, "select pg_backend_pid() from (select set_config('migace.failed', 'no', false)) as done"));
    await other.query('commit');
    // Two other clients are in a transaction each: they hold the two backends that exist.
    const more = await client(POOLED);
    await other.query('begin');
    await other.query('select 1');
    await more.query('begin');
    await more.query('select 1');
    try {
        console.log('B2 the run reads it in its next statement:', await value(run, "select current_setting('migace.failed')"));
    } catch (error) {
        console.log('B2 the run reads it in its next statement, in another backend:', error.message);
    }
    await more.query('commit');
    await more.end();
    await other.query('commit');
    await run.end();
    await other.end();
    await direct.end();
} finally {
    bouncer.kill();
    execFileSync(path.join(bin, 'pg_ctl'), ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore' });
    fs.rmSync(data, { recursive: true, force: true });
}
