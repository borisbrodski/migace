// what-stays.mjs — a command of the runner goes through a pooler while an application works through the same entry:
// which settings stay in the sessions of the pool, and what does the application get of them?
//
//   what-stays.mjs <entry> <tries> [command…]     commands: status check dry-run start migrate; default: all of them
//
// Needs scaled.sh up (NAME, POOL), RELEASES and RUNNER. The upgrade is FROM 1.1.0 TO 2.0.0 of the tree. The application
// has WORKERS (4) clients, each with a transaction that changes a row of a table of its own, RATE (10) times a second.
// Before each try the sessions of the pool are ended, so that each starts with clean ones; after it, every session of the
// pool is asked for its settings, and the application goes on for AFTER (1500) ms. One line for each try, then the sums.
import pg from 'pg';
import { spawnSync, spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const [entry, tries, ...given] = process.argv.slice(2), env = process.env;
const COMMANDS = given.length > 0 ? given : ['status', 'check', 'dry-run', 'start', 'migrate'];
const POOL = Number(env.POOL ?? 20), WORKERS = Number(env.WORKERS ?? 4), RATE = Number(env.RATE ?? 10), AFTER = Number(env.AFTER ?? 1500);
const FROM = env.FROM ?? '1.1.0', TO = env.TO ?? '2.0.0';
const tool = join(dirname(fileURLToPath(import.meta.url)), 'scaled.sh');
const ask = (...args) => { const r = spawnSync(tool, args, { encoding: 'utf8' }); if (r.status !== 0) { throw new Error(r.stderr); } return r.stdout.trim(); };
const script = release => ['', 'migace/'].map(each => `${env.RELEASES}/${release}/${each}migration-script-pg.sql`).find(existsSync);
const password = ask('password'), url = ask('url', entry), direct = ask('url', 'primary');
const at = jdbc => { const [, host, port, database] = jdbc.match(/\/\/(.*):(\d+)\/(.*)/); return { host, port: Number(port), database, user: 'bookshop', password }; };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const runner = (address, command, release) => new Promise(resolve => {
    const words = { status: ['status'], check: ['check'], 'dry-run': ['migrate', '--dry-run'], start: ['start', '--yes'], migrate: ['migrate', '--yes'], install: ['migrate', '--install', '--yes'] }[command];
    const child = spawn(env.RUNNER, [...words, '--url', address, '--user', 'bookshop', script(release)], { env: { ...env, MIGACE_PASSWORD: password, JAVA_TOOL_OPTIONS: '-Xmx128m' } });
    let out = ''; child.stdout.on('data', part => out += part); child.stderr.on('data', part => out += part);
    const limit = setTimeout(() => child.kill('SIGTERM'), 20_000);
    child.on('close', code => { clearTimeout(limit); resolve({ code, out }); });
});
const SETTINGS = ['default_transaction_read_only', 'lock_timeout', 'statement_timeout', 'search_path', 'client_connection_check_interval', 'standard_conforming_strings', 'escape_string_warning'];
const QUESTION = `select pg_backend_pid() as pid, ${SETTINGS.map(each => `current_setting('${each}') as ${each}`).join(', ')}, pg_sleep(0.15)`;
/** As many questions at the same moment as the pool has places, so that each session answers one; the pids say which. */
async function sessions() {
    const found = new Map();
    for (let round = 0; round < 3; round++) {
        await Promise.all(Array.from({ length: POOL }, async () => {
            const client = new pg.Client(at(url)); client.on('error', () => { });
            try { await client.connect(); const { pid, pg_sleep, ...settings } = (await client.query(QUESTION)).rows[0]; found.set(pid, settings); } catch { /* asked again in the next round */ } finally { await client.end().catch(() => { }); }
        }));
    }
    return found;
}

const primary = new pg.Client(at(direct)); primary.on('error', () => { }); await primary.connect();
const sums = {};
for (const command of COMMANDS) {
    const sum = sums[command] = { tries: 0, 'ended well': 0, 'with settings left': 0, 'application failed': 0 };
    for (let number = 1; number <= Number(tries); number++) {
        await primary.query("select pg_terminate_backend(pid) from pg_stat_activity where backend_type = 'client backend' and pid <> pg_backend_pid()");
        await primary.query('drop schema public cascade; create schema public; drop schema if exists shop cascade; create schema shop; create table shop.work (id int primary key, n int); insert into shop.work select g, 0 from generate_series(1, 50) g');
        const install = await runner(direct, 'install', FROM); if (install.code !== 0) { throw new Error(install.out); }
        for (let good = 0; good < 3;) { good = (await sessions()).size > 0 ? good + 1 : 0; }
        const clean = JSON.stringify([...(await sessions()).values()][0]);
        // The application.
        let over = false, done = 0; const errors = {};
        const workers = Array.from({ length: WORKERS }, async () => {
            let client;
            while (!over) {
                try {
                    if (!client) { client = new pg.Client(at(url)); client.on('error', () => { client = undefined; }); await client.connect(); }
                    await client.query('begin'); await client.query('update shop.work set n = n + 1 where id = $1', [1 + Math.floor(Math.random() * 50)]); await client.query('commit'); done++;
                } catch (error) { errors[error.message] = (errors[error.message] ?? 0) + 1; await client?.query('rollback').catch(() => { client = undefined; }); }
                await wait(1000 / RATE * (0.5 + Math.random()));
            }
            await client?.end().catch(() => { });
        });
        await wait(500);
        const run = await runner(url, command, command === 'check' ? FROM : TO);
        const left = await sessions(); await wait(AFTER); over = true; await Promise.all(workers);
        const wrong = {}; // setting and value, and in how many sessions
        for (const settings of left.values()) { for (const [key, value] of Object.entries(settings)) { if (value !== JSON.parse(clean)[key]) { wrong[`${key} = ${value || "''"}`] = (wrong[`${key} = ${value || "''"}`] ?? 0) + 1; } } }
        sum.tries++; if (run.code === 0) { sum['ended well']++; }
        if (Object.keys(wrong).length > 0) { sum['with settings left']++; for (const key of Object.keys(wrong)) { sum[key] = (sum[key] ?? 0) + 1; } }
        if (Object.keys(errors).length > 0) { sum['application failed']++; for (const [key, n] of Object.entries(errors)) { sum[`requests with "${key}"`] = (sum[`requests with "${key}"`] ?? 0) + n; } }
        console.log(JSON.stringify({ entry, command, number, code: run.code, sessions: left.size, left: wrong, done, errors, said: run.code === 0 ? '' : (run.out.split('\n').find(line => /ERROR|FATAL|No connection/.test(line)) ?? '').slice(0, 110) }));
    }
}
console.log(JSON.stringify(sums, null, 2));
await primary.end();
