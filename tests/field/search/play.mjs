#!/usr/bin/env node
// play.mjs — plays a scenario that is data, and judges it with the properties of properties.mjs.
//
//   node play.mjs <scenario.json> [more.json ...]     one line for each scenario; exit code 1 when a property failed
//   node play.mjs --record <file> <scenario.json>     also writes the whole record
//
// A scenario (tests/field/search/README.md has every field):
//   { "name": "...", "postgresql": 18, "rows": { "size": "small", "seed": 42 },
//     "steps": [ { "install": "1.3.0" }, { "seed": true },
//                { "upgrade": "1.4.0", "by": "runner", "phase": "all", "interrupt": { "kind": "kill", "after": 300 } } ] }
//
// It needs: RELEASES, a folder with <release>/migace/migration-script-pg.sql (releases2.sh or the tree make one), the
// runner of build/staging as RUNNER, a JDK 21 for it, and Podman or Docker for tests/field/ground/pg.sh.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { judge } from './properties.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PG = path.join(HERE, '../ground/pg.sh');
const ENGINE = process.env.ENGINE ?? 'podman';
const { RELEASES, RUNNER } = process.env;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const hash = text => createHash('sha256').update(text).digest('hex').slice(0, 16);

/** Runs a program to its end. `started` gets the child, for an interruption. */
export function run(program, args, { input, env, limit = 120_000, started } = {}) {
    return new Promise(resolve => {
        const begun = Date.now();
        const child = spawn(program, args, { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
        let out = '', timedOut = false;
        child.stdout.on('data', data => { out += data; });
        child.stderr.on('data', data => { out += data; });
        const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, limit);
        child.on('error', error => { clearTimeout(timer); resolve({ code: -1, out: String(error), ms: 0, timedOut }); });
        child.on('close', (code, signal) => { clearTimeout(timer); resolve({ code: code ?? `signal ${signal}`, out, ms: Date.now() - begun, timedOut }); });
        child.stdin.on('error', () => undefined);
        child.stdin.end(input ?? '');
        started?.(child);
    });
}

/** One server, with a database for each scenario. */
export class Server {
    constructor(version = 18, name = `search-${process.pid}-${version}`) { this.version = version; this.name = name; this.box = `migace-pg-${name}`; this.fresh = new Map(); }

    async up() {
        const said = await run(PG, ['up', this.name, String(this.version)], { env: { PG_MEMORY: '768m', PG_ARGS: '-c max_connections=200 -c fsync=off -c track_functions=all' } });
        if (said.code !== 0) { throw new Error(said.out); }
        this.password = (await run(PG, ['password', this.name])).out.trim();
        await this.address();
    }
    async address() { this.port = (await run(ENGINE, ['port', this.box, '5432'])).out.trim().split('\n')[0].split(':').pop(); }
    down() { return run(PG, ['down', this.name]); }
    url(database) { return `jdbc:postgresql://127.0.0.1:${this.port}/${database}`; }
    psql(database, sql, args = [], options = {}) {
        return run(ENGINE, ['exec', '-i', this.box, 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', database, ...args], { input: sql, ...options });
    }
    async sql(database, sql) {
        const said = await this.psql(database, sql);
        if (said.code !== 0) { throw new Error(`${said.out}\n${sql.slice(0, 300)}`); }
        return said.out.trim();
    }
    async json(database, sql) { return JSON.parse(await this.sql(database, `select coalesce(json_agg(t), '[]') from (${sql}) t`)); }
    /** The server stops at once, as after a loss of power, and starts again. */
    async crash() {
        await run(ENGINE, ['kill', '-s', 'KILL', this.box]);
        await run(ENGINE, ['wait', this.box]);
        await run(ENGINE, ['start', this.box]);
        await this.address();
        for (let i = 0; i < 100; i++) { if ((await run(ENGINE, ['exec', this.box, 'pg_isready', '-q', '-h', '127.0.0.1'])).code === 0) { return; } await wait(100); }
        throw new Error('the server did not come back');
    }
    /** The catalog of a release that was installed fresh, once for each server. */
    reference(release) {
        if (!this.fresh.has(release)) { this.fresh.set(release, this.#install(release)); }
        return this.fresh.get(release);
    }
    async #install(release) {
            const database = `fresh_${release.replace(/\W/g, '_')}`;
            await this.sql('postgres', `drop database if exists ${database}`); await this.sql('postgres', `create database ${database}`);
            const said = await migrate(this, database, { upgrade: release, install: true });
            if (said.code !== 0) { throw new Error(`the fresh install of ${release} failed: ${said.out}`); }
            return catalog(this, database);
    }
}

/** The script of a release: releases2.sh puts it into a folder migace/, the tree directly into the folder of the release. */
export const scriptOf = release => ['migace/migration-script-pg.sql', 'migration-script-pg.sql'].map(each => path.join(RELEASES, release, each)).find(each => fs.existsSync(each));

/** Everything of a schema that a user can see, one line for each thing; the ledger and the marks of the player are left out. */
export async function catalog(server, database) {
    return (await server.sql(database, `
        with t as (select c.oid, c.relname, c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname !~ '^mig_')
        select 'column '||t.relname||'.'||a.attname||' '||format_type(a.atttypid, a.atttypmod)||case when a.attnotnull then ' not null' else '' end||a.attidentity::text||a.attgenerated::text||coalesce(' default '||pg_get_expr(d.adbin, d.adrelid), '')||coalesce(' -- '||col_description(t.oid, a.attnum), '')
          from t join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped left join pg_attrdef d on d.adrelid = t.oid and d.adnum = a.attnum where t.relkind in ('r','p','v','m')
        union all select 'relation '||t.relname||' '||t.relkind::text||coalesce(' -- '||obj_description(t.oid, 'pg_class'), '') from t where t.relkind in ('r','p','v','m','S')
        union all select 'constraint '||t.relname||'.'||c.conname||' '||pg_get_constraintdef(c.oid)||case when c.convalidated then '' else ' NOT VALID' end from t join pg_constraint c on c.conrelid = t.oid where c.contype <> 'n'
        union all select 'index '||pg_get_indexdef(i.indexrelid)||case when i.indisvalid then '' else ' INVALID' end from t join pg_index i on i.indrelid = t.oid
        union all select 'view '||t.relname||' '||md5(pg_get_viewdef(t.oid)) from t where t.relkind in ('v','m')
        union all select 'function '||p.oid::regprocedure||' '||md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind in ('f','p')
        union all select 'trigger '||pg_get_triggerdef(g.oid)||' '||g.tgenabled::text from t join pg_trigger g on g.tgrelid = t.oid where not g.tgisinternal
        union all select 'sequence '||sequencename||' '||data_type||' '||increment_by from pg_sequences where schemaname = 'public' and sequencename !~ '^mig_'
        union all select 'type '||y.typname||' '||coalesce((select string_agg(enumlabel, ',' order by enumsortorder) from pg_enum where enumtypid = y.oid), '') from pg_type y join pg_namespace n on n.oid = y.typnamespace where n.nspname = 'public' and y.typtype in ('e','d')
        order by 1`)).split('\n').filter(line => line.length > 0);
}

/** For every column of the application: the number of rows and a checksum of its values in the order of the primary key. */
export async function checksums(server, database) {
    const columns = await server.json(database, `select c.relname as table, a.attname as column from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid
        where n.nspname = 'public' and c.relkind = 'r' and c.relname !~ '^mig_' and a.attnum > 0 and not a.attisdropped order by 1, 2`);
    const byTable = Map.groupBy(columns, each => each.table);
    const sums = {};
    for (const [table, each] of byTable) {
        const key = each.some(one => one.column === 'id') ? 'id' : `"${each[0].column}"`;
        const parts = each.map(one => `md5(coalesce(string_agg(coalesce(md5("${one.column}"::text), '-'), '' order by ${key}), ''))`);
        const [rows, ...values] = (await server.sql(database, `select count(*), ${parts.join(', ')} from "${table}"`)).split('|');
        sums[table] = { rows: Number(rows), columns: Object.fromEntries(each.map((one, i) => [one.column, values[i]])) };
    }
    return sums;
}

/** What MIG-Ace keeps: its runs, its parts, its state. Nothing when there is no ledger. */
export async function ledger(server, database) {
    if (await server.sql(database, "select to_regclass('public.mig_run') is null") === 't') { return { runs: [], parts: [], meta: {} }; }
    return {
        runs: await server.json(database, `select id, outcome, release, fingerprint, started_at, ended_at, coalesce(ended_at, (select max(coalesce(p.ended_at, p.started_at)) from mig_part_run p where p.run_id = r.id), started_at) as last from mig_run r order by id`),
        parts: await server.json(database, 'select run_id, snippet_name, part, step, steps, state, rows_changed, error_code, error_message from mig_part_run order by id'),
        meta: Object.fromEntries((await server.json(database, 'select * from mig_meta')).map(row => { const [key, value] = Object.values(row); return [key, value]; })),
    };
}

/** What nobody should find when no run goes on: locks, sessions and objects of a run. */
export async function leftovers(server, database) {
    return server.json(database, `select 'lock' as kind, a.state as name from pg_locks l join pg_stat_activity a using (pid) where l.locktype = 'advisory' and l.granted and a.datname = current_database()
        union all select 'session', a.application_name||' '||a.state from pg_stat_activity a where a.datname = current_database() and a.pid <> pg_backend_pid() and a.backend_type = 'client backend'
        union all select 'object', c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relname ~ '^mig(ace)?_' and c.relkind in ('r','v','f') and c.relname not in ('mig_batch','mig_log','mig_meta','mig_object','mig_part_run','mig_run','mig_snippet','mig_part','mig_step') and n.nspname not like 'pg_%'
        union all select 'function', p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname ~ '^mig(ace)?_' and n.nspname not like 'pg_%'
        union all select 'trigger', g.tgname from pg_trigger g join pg_class c on c.oid = g.tgrelid where g.tgname ~ '^mig(ace)?_'`);
}

const state = async (server, database) => hash(JSON.stringify([await catalog(server, database), await checksums(server, database), await ledger(server, database)]));

/** Starts the script of a release: by the runner or by psql, whole or one phase. */
export function migrate(server, database, { upgrade: release, by = 'runner', phase = 'all', install = false, dry = false, limit, params = {}, options = [], name = `migace-${by}`, user = 'postgres' }, started) {
    if (by === 'psql') {
        const given = { ...(install ? { install: 'yes' } : {}), ...(phase === 'all' ? {} : { phase }), ...(dry ? { dry_run: 'yes' } : {}), ...params };
        const names = Object.keys(given);
        const options = names.length === 0 ? '' : `-c migace.parameters=${names.join(',')} ${names.map(name => `-c migace.${name}=${given[name]}`).join(' ')}`;
        return run(ENGINE, ['exec', '-i', '-e', `PGOPTIONS=${options}`, '-e', `PGAPPNAME=${name}`, server.box, 'psql', '-X', '-q', '-o', '/dev/null', '-U', 'postgres', '-d', database, '-f', '-'],
            { input: fs.readFileSync(scriptOf(release)), limit, started });
    }
    // An application that calls the library; `options` are the words that Library.java takes behind the phase.
    if (by === 'library') {
        return run(path.join(process.env.JAVA_HOME ?? '', 'bin/java'), ['-Xmx128m', '-cp', path.join(path.dirname(RUNNER), '../lib/*'), path.join(HERE, 'Library.java'), `${server.url(database)}?ApplicationName=${name}`, 'postgres', scriptOf(release), phase, ...(install ? ['install'] : []), ...options],
            { env: { MIGACE_PASSWORD: server.password }, limit, started });
    }
    const command = phase === 'all' ? 'migrate' : phase;
    return run(RUNNER, [command, ...(install ? ['--install'] : []), ...(dry ? ['--dry-run'] : ['--yes']), ...Object.entries(params).flatMap(([name, value]) => ['--param', `${name}=${value}`]),
        '--url', `${server.url(database)}?ApplicationName=${name}`, '--user', user, scriptOf(release)], { env: { MIGACE_PASSWORD: server.password, JAVA_TOOL_OPTIONS: '-Xmx128m' }, limit, started });
}

/** What disturbs a run: at a time, or when the ledger shows a given part as running. */
async function disturb(server, database, interrupt, child, over) {
    if (interrupt.part) {
        // The server itself waits for the part, and a cut happens in the same statement: a look from outside takes longer than a small part.
        const cut = interrupt.kind === 'cut' ? "perform pg_sleep(" + (interrupt.after ?? 0) / 1000 + "); perform pg_stat_clear_snapshot(); select count(pg_terminate_backend(pid)) into n from pg_stat_activity where application_name like 'migace-%' and datname = current_database();" : 'n := 0;';
        const said = await server.psql(database, `do $$ declare n int; begin
            for i in 1..15000 loop
                if exists (select 1 from mig_part_run where part = '${interrupt.part}' and state = 'started') then ${cut} raise notice 'met %', n; return; end if;
                commit;   -- without it this session would hold a snapshot, and an index build of the run would wait for it
                perform pg_sleep(0.002);
            end loop; raise notice 'never met'; end $$`);
        const met = /met (\d+)/.exec(said.out);
        if (!met) { return `the part was never seen as running: ${said.out.trim().slice(0, 200)}`; }
        if (interrupt.kind === 'cut') { return `sessions ended: ${met[1]}`; }
    }
    await wait(interrupt.after ?? 0);
    if (over()) { return 'the run was over before'; }
    switch (interrupt.kind) {
        case 'kill': child.kill('SIGKILL'); return 'the program was killed';
        case 'cut': return `sessions ended: ${await server.sql(database, "select count(pg_terminate_backend(pid)) from pg_stat_activity where application_name like 'migace-%' and datname = current_database()")}`;
        case 'crash': await server.crash(); return 'the server crashed and came back';
        default: throw new Error(`no interruption "${interrupt.kind}"`);
    }
}

const settled = async (server, database) => {
    for (let i = 0; i < 200; i++) {
        if (await server.sql(database, "select count(*) from pg_stat_activity where application_name like 'migace-%' and datname = current_database()") === '0') { return true; }
        await wait(50);
    }
    return false;
};

export async function play(scenario, server) {
    const database = `s_${hash(JSON.stringify(scenario) + Date.now() + Math.random())}`;
    const record = { scenario, steps: [], releases: {} };
    await server.sql('postgres', `create database ${database}`);
    try {
        for (const step of scenario.steps) {
            const entry = { step };
            record.steps.push(entry);
            if (step.install) {
                Object.assign(entry, await migrate(server, database, { ...step, upgrade: step.install, install: true }));
                entry.release = step.install;
            } else if (step.seed) {
                Object.assign(entry, await seed(server, database, scenario.rows ?? {}));
                // Some prices of the seed overflow the trigger of the bookshop (t2-bookshop-trigger-overflow.md); a scenario that is not about them takes them out.
                if (entry.code === 0 && !scenario.rows?.wild) { await server.sql(database, 'alter table order_item disable trigger user; update book set price_cents = 100 where price_cents > 1000000; update order_item set price_cents = 100 where price_cents > 1000000; alter table order_item enable trigger user;'); }
            } else if (step.sql) {
                Object.assign(entry, await server.psql(database, step.sql));
            } else if (step.upgrade) {
                entry.release = step.upgrade; entry.upgrade = true;
                entry.rowsBefore = await checksums(server, database);
                const before = await state(server, database);
                entry.dry = await migrate(server, database, { ...step, dry: true });
                entry.dryChanged = before !== await state(server, database);
                const hold = step.lock && await holdLock(server, database, step.lock);
                const runs = await Promise.all(Array.from({ length: step.runs ?? 1 }, async (_, i) => {
                    await wait(i * (step.apart ?? 0));
                    let child, over = false;
                    const going = migrate(server, database, step, each => { child = each; }).then(said => { over = true; return said; });
                    const disturbed = step.interrupt && i === 0 ? await disturb(server, database, step.interrupt, child, () => over) : undefined;
                    return { ...await going, ...(disturbed ? { disturbed } : {}) };
                }));
                await hold?.done;
                // A cut and a crash meet every run that goes on, not only the first one.
                if (['cut', 'crash'].includes(step.interrupt?.kind)) { runs.forEach(each => { each.disturbed ??= runs[0].disturbed; }); }
                entry.runs = runs; entry.settled = await settled(server, database);
                entry.afterRuns = await ledger(server, database);
                // Whatever happened, the same script again brings the database to its end; a scenario can say that it does not.
                entry.again = [];
                for (let i = 0; i < (step.interrupt || step.expect === 'failure' ? 3 : 1); i++) {
                    if (step.expect === 'failure' && i === 0) { if (step.repair) { await server.sql(database, step.repair); } else { break; } }
                    entry.again.push(await migrate(server, database, { ...step, runs: 1, by: step.then ?? step.by }));
                    if (entry.again.at(-1).code === 0 && i > 0) { break; }
                }
                entry.ledger = await ledger(server, database);
                entry.catalog = await catalog(server, database);
                entry.rowsAfter = await checksums(server, database);
                entry.left = await leftovers(server, database);
                entry.reference = await server.reference(step.upgrade);
            }
        }
        record.verdicts = judge(record);
    } catch (error) {
        record.error = String(error.stack ?? error);
        record.verdicts = [{ property: 'player', holds: false, why: record.error.slice(0, 600) }];
    } finally {
        if (!process.env.KEEP) { await server.psql('postgres', `drop database if exists ${database} with (force)`); } else { record.database = database; }
    }
    return record;
}

async function holdLock(server, database, { table, seconds, mode = 'access exclusive' }) {
    const done = server.psql(database, `begin; lock table ${table} in ${mode} mode; select pg_sleep(${seconds}); commit;`);
    for (let i = 0; i < 100; i++) { if (await server.sql(database, `select count(*) from pg_locks where relation = '${table}'::regclass and granted`) !== '0') { break; } await wait(20); }
    return { done };
}

/** The rows of the ground, through its own program: it calls psql, and gets one that goes into the container. */
export async function seed(server, database, { size = 'small', seed: number = 42 }) {
    const folder = fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'migace-psql-'));
    fs.writeFileSync(path.join(folder, 'psql'), `#!/usr/bin/env bash
while [ $# -gt 0 ]; do case "$1" in -h|-p|-U) shift 2 ;; -d) db="$2"; shift 2 ;; *) break ;; esac; done
exec ${ENGINE} exec -i -e PGOPTIONS="\${PGOPTIONS:-}" ${server.box} psql -U postgres -d "$db" "$@"\n`, { mode: 0o755 });
    try { return await run(process.execPath, [path.join(HERE, '../ground/seed.mjs'), database, size, String(number)], { env: { PATH: `${folder}:${process.env.PATH}` } }); }
    finally { fs.rmSync(folder, { recursive: true, force: true }); }
}

export const line = record => {
    const failed = record.verdicts.filter(each => !each.holds);
    return `${failed.length === 0 ? 'ok    ' : 'BROKEN'} ${record.scenario.name}${failed.map(each => `\n       ${each.property}: ${each.why}`).join('')}`;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const recordTo = args[0] === '--record' ? args.splice(0, 2)[1] : undefined;
    if (!RELEASES || !RUNNER || args.length === 0) { console.error('play.mjs needs RELEASES, RUNNER and a scenario'); process.exit(2); }
    const servers = new Map();
    let broken = 0;
    const files = [...args], one = async () => {
        for (let file = files.shift(); file !== undefined; file = files.shift()) {
            const scenario = { name: path.basename(file, '.json'), ...JSON.parse(fs.readFileSync(file, 'utf8')) };
            const version = process.env.PG_VERSION ?? scenario.postgresql ?? 18;
            // A scenario that crashes the server has one of its own: the others would crash with it.
            const crashes = scenario.steps.some(step => step.interrupt?.kind === 'crash');
            const key = crashes ? `${version}-crash-${file.replace(/\W/g, '')}` : `${version}`;
            if (!servers.has(key)) { const server = new Server(version, `search-${process.pid}-${servers.size}`); servers.set(key, server.up().then(() => server)); }
            const server = await servers.get(key);
            const record = await play(scenario, server);
            if (crashes) { await server.down(); servers.delete(key); }
            broken += record.verdicts.some(each => !each.holds) ? 1 : 0;
            console.log(line(record));
            if (recordTo) { fs.writeFileSync(recordTo, JSON.stringify(record, null, 1)); }
        }
    };
    try { await Promise.all(Array.from({ length: Number(process.env.WORKERS ?? 4) }, one)); }
    finally { for (const server of servers.values()) { await (await server.catch(() => undefined))?.down(); } }
    process.exit(broken ? 1 : 0);
}
