// heavy.mjs — rolling upgrades of the tree on large tables, with an application of the old and one of the new release (T3).
//
//   RELEASES=<tree>/releases RUNNER=<the staged runner> node heavy.mjs <rows> <release> <release> [release…]
//
// Every table gets <rows> rows (a table that only others refer to, such as order_status, a thousand). Then one upgrade
// after the other: 10 s of the old application, start, 8 s of both, finish, 10 s of the new one; RATE (60) requests a
// second for each. The server writes to the disk as in production (fsync on). POSTGRESQL (18) is its version.
// For each upgrade: the time of each part from the ledger, and for each window the requests, the failed ones, the 99th
// hundredth, the longest request and the longest stretch without a write that ended well. ">" marks what is beyond a limit
// of T3: a failed request, a request or a stretch above five seconds. At the end of each upgrade the checks of T7: the
// values that the applications wrote, the sums of the rows that nobody touched, the schema, and nothing left behind.
// LONG=<seconds> makes each of the three quiet windows that long, and after each window one line says what could grow: the
// sessions, the locks, the size of the tables of MIG-Ace, of the database, and the memory of the server.
// Views and procedures that need more than 100 ms on such tables in quiet are left out of the load, and named.
import { Server, catalog, leftovers, migrate, run } from '../search/play.mjs';
import { SPAN, config, difference, lostValues, modelFor, nameIn, said } from '../tree/checks.mjs';
import { Client } from '../tree/client.mjs';
import { WRITTEN_BY_PARTS } from '../tree/paths.mjs';

const ROWS = Number(process.argv[2]), path = process.argv.slice(3), RATE = Number(process.env.RATE ?? 60), LONGEST = 5000;
const LONG = Number(process.env.LONG ?? 0) * 1000;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const server = new Server(Number(process.env.POSTGRESQL ?? 18), `heavy-${process.pid}`), database = 'shop';
const up = await run(new URL('../ground/pg.sh', import.meta.url).pathname, ['up', server.name, String(server.version)], { env: { PG_MEMORY: '1500m', PG_ARGS: '-c max_connections=100 -c shared_buffers=256MB -c max_wal_size=2GB' } });
if (up.code !== 0) { throw new Error(up.out); }
server.password = (await run(new URL('../ground/pg.sh', import.meta.url).pathname, ['password', server.name])).out.trim(); await server.address();

const amount = (model, table) => model.tables[table].some(each => each.refers) || model.tables[table].length > 4 ? ROWS : Math.min(ROWS, 1000);
/** Rows of the kind that the client writes, made by the server itself. */
async function fill(model) {
    for (const table of model.order) {
        const value = (column, i) => {
            const { type } = column, length = Number(/\((\d+)\)/.exec(type)?.[1] ?? 60);
            if (column.name === 'id') { return 'i'; }
            const own = column.refers ? `1 + (i * 7919::bigint) % ${amount(model, column.refers)}`
                : type.startsWith('character varying') || type === 'text' ? `right('s-' || i, ${length})`
                : type === 'boolean' ? 'i % 2 = 0'
                : type === 'date' ? "date '2026-01-10' + (i % 200)::int"
                : type.startsWith('timestamp') ? "timestamp '2026-01-10 10:00' + (i % 200) * interval '1 day'"
                : '1 + i % 5';
            return column.needed ? own : `case when (i + ${i}) % 4 <> 0 then ${own} end`;
        };
        const columns = model.tables[table];
        // Without the triggers and the checks of the references: the rows fit, and a million calls of a trigger take minutes.
        const said = await server.psql(database, `set session_replication_role = replica; insert into "${table}" (${columns.map(each => `"${each.name}"`).join(', ')}) select ${columns.map(value).join(', ')} from generate_series(1, ${amount(model, table)}) i on conflict do nothing`, [], { limit: 900_000 }); if (said.code !== 0) { throw new Error(said.out); }
    }
    await server.psql(database, 'vacuum analyze', [], { limit: 900_000 });
}
/** A sum of every column over the rows that no client touches; the order of the rows does not matter for it. */
async function sums(model) {
    const found = {};
    for (const [table, columns] of Object.entries(model.tables)) {
        const values = (await server.sql(database, `select count(*), ${columns.map(each => `sum(hashtextextended(id || ' ' || coalesce("${each.name}"::text, '-'), 0)::numeric)`).join(', ')} from "${table}" where id < ${SPAN}`)).split('|');
        found[table] = Object.fromEntries(['', ...columns.map(each => each.name)].map((name, i) => [name, values[i]]));
    }
    return found;
}
/** The application asks only for what is quick on tables of this size. */
async function quick(model) {
    const slow = [];
    const time = async sql => { const [, ms] = /Time: ([\d.]+) ms/.exec((await server.psql(database, `\\timing on\n${sql};`)).out) ?? [0, 1e9]; return Number(ms); };
    const views = {};
    for (const [name, columns] of Object.entries(model.views)) { if (await time(`select * from "${name}" limit 5`) > 100) { slow.push(name); } else { views[name] = columns; } }
    const procedures = [];
    for (const name of model.procedures.filter(each => each.includes('interval'))) { if (await time(`call ${name.split('(')[0]}(interval '100 years')`) > 100) { slow.push(name.split('(')[0]); } else { procedures.push(name); } }
    return { model: { ...model, views, procedures }, slow };
}
async function sizes(when) {
    if (!LONG) { return; }
    const [row] = await server.json(database, `select (select count(*) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()) as sessions, (select count(*) from pg_locks l join pg_stat_activity a using (pid) where l.pid <> pg_backend_pid() and a.state <> 'active') as "locks of idle sessions",
        (select coalesce(sum(pg_total_relation_size(oid)), 0) / 1024 from pg_class where relname ~ '^mig_' and relkind = 'r') as "ledger kB", pg_database_size(current_database()) / 1048576 as "database MB", (select sum(n_live_tup) from pg_stat_user_tables) as rows, (select sum(n_dead_tup) from pg_stat_user_tables) as dead, (select max(age(backend_xmin)) from pg_stat_activity) as "oldest snapshot"`);
    const memory = (await run('podman', ['stats', '--no-stream', '--format', '{{.MemUsage}}', server.box])).out.trim();
    console.log(`   ${new Date().toISOString().slice(11, 19)} ${when.padEnd(9)} ${Object.entries(row).map(([key, value]) => `${key} ${value}`).join(', ')}, server ${memory}`);
}
const windows = (records, marks) => marks.slice(0, -1).map(([name, from], i) => {
    const to = marks[i + 1][1], mine = records.filter(each => each.start >= from && each.start < to), times = mine.map(each => each.duration).sort((a, b) => a - b);
    const writes = [from, ...records.filter(each => each.kind !== 'read' && each.result === 'ok').map(each => each.start + each.duration).filter(at => at >= from && at < to).sort((a, b) => a - b), to];
    const gap = Math.max(...writes.slice(1).map((at, n) => at - writes[n])), failed = mine.filter(each => each.result !== 'ok'), longest = times.at(-1) ?? 0;
    return { name, seconds: (to - from) / 1000, requests: mine.length, failed: failed.length, p99: Math.round(times[Math.floor(times.length * 0.99)] ?? 0), longest: Math.round(longest), gap: Math.round(gap), errors: [...new Set(failed.map(each => `${each.release} ${each.kind} ${each.what}: ${each.result}`))].slice(0, 4),
        slowest: mine.filter(each => each.duration > LONGEST).slice(0, 3).map(each => `${each.release} ${each.kind} ${each.what} ${Math.round(each.duration)} ms`) };
});

let bad = 0;
try {
    await server.sql('postgres', `create database ${database}`);
    const install = await migrate(server, database, { upgrade: path[0], install: true }); if (install.code !== 0) { throw new Error(install.out); }
    const begun = Date.now(); await fill(await modelFor(server, path[0]));
    console.log(`PostgreSQL ${server.version}, ${ROWS} rows in each table, filled in ${Math.round((Date.now() - begun) / 1000)} s, ${await server.sql(database, 'select pg_size_pretty(pg_database_size(current_database()))')}`);
    for (let number = 0; number < path.length - 1; number++) {
        const [from, to] = [path[number], path[number + 1]], [oldModel, newModel] = [await modelFor(server, from), await modelFor(server, to)];
        const before = await sums(oldModel), known = await quick(oldModel), wrong = [], marks = [];
        const client = (model, release, side) => new Client({ config: config(server, database), model, release, tag: `${side ? 'n' : 'o'}${number}`, base: SPAN * (2 * number + side + 1), rate: RATE, seed: 7 + number, connections: 12 });
        const old = client(known.model, from, 0); await old.prepare(); old.record = [];
        const last = Number(await server.sql(database, 'select coalesce(max(id), 0) from mig_part_run'));
        const mark = name => marks.push([name, Date.now()]);
        mark('before'); old.start(); await wait(LONG || 10_000); await sizes(`${from}`);
        mark('start'); const start = await migrate(server, database, { upgrade: to, phase: 'start', limit: 1_800_000 });
        if (start.code !== 0) { wrong.push(`start ended with ${start.code}: ${said(start.out).slice(-600)}`); }
        let young;
        if (start.code === 0) {
            mark('both'); young = client({ ...newModel, views: Object.fromEntries(Object.entries(newModel.views).filter(([name]) => !known.slow.includes(name))), procedures: known.model.procedures }, to, 1);
            await young.prepare(); young.record = []; young.start(); await wait(LONG || 8000); await sizes('both'); await old.stop();
            wrong.push(...(await lostValues(server, database, old, newModel)).wrong.slice(0, 5));
            mark('finish'); const finish = await migrate(server, database, { upgrade: to, phase: 'finish', limit: 1_800_000 });
            if (finish.code !== 0) { wrong.push(`finish ended with ${finish.code}: ${said(finish.out).slice(-600)}`); }
            mark('after'); await wait(LONG || 10_000); await sizes(`${to}`); await young.stop();
        }
        await old.stop(); mark('');
        console.log(`\n${from} > ${to}${known.slow.length > 0 ? `   (too slow for the load: ${known.slow.join(', ')})` : ''}`);
        for (const one of await server.json(database, `select snippet_name || ' ' || part as part, count(*) as steps, round(sum(extract(epoch from ended_at - started_at))::numeric, 1) as s, sum(rows_changed) as rows from mig_part_run where id > ${last} group by 1 order by min(id)`)) { console.log(`   ${String(one.s).padStart(6)} s  ${one.part}, ${one.steps} steps${one.rows ? `, ${one.rows} rows` : ''}`); }
        for (const each of windows([...old.record, ...young?.record ?? []], marks)) {
            const over = each.failed > 0 || each.longest > LONGEST || each.gap > LONGEST; if (over) { bad++; }
            console.log(` ${over ? '>' : ' '} ${each.name.padEnd(7)} ${each.seconds.toFixed(0).padStart(4)} s  ${String(each.requests).padStart(6)} requests, ${each.failed} failed, p99 ${each.p99} ms, longest ${each.longest} ms, without a write ${each.gap} ms${[...each.errors, ...each.slowest].map(line => `\n             ${line}`).join('')}`);
        }
        if (start.code !== 0) { bad++; console.log(`   WRONG ${wrong.join('\n         ')}`); break; }
        const after = await sums(newModel);
        for (const [table, columns] of Object.entries(before)) { for (const [column, sum] of Object.entries(columns)) { const now = column === '' ? '' : nameIn(newModel, table, column); if (after[table] && now !== undefined && after[table][now] !== sum && !WRITTEN_BY_PARTS.includes(`${table}.${now}`)) { wrong.push(`the rows changed: ${table}.${column || '(number)'}`); } } }
        for (const one of [old, young]) { wrong.push(...(await lostValues(server, database, one, newModel)).wrong.slice(0, 5)); }
        wrong.push(...difference(await catalog(server, database), await server.reference(to)), ...(await leftovers(server, database)).filter(each => each.kind !== 'session').map(each => `left: ${each.kind} ${each.name}`));
        if (wrong.length > 0) { bad++; }
        console.log(wrong.length === 0 ? '   rows, written values, schema and leftovers: ok' : `   WRONG ${wrong.slice(0, 12).join('\n         ')}`);
    }
} finally { await server.down(); }
process.exitCode = bad > 0 ? 1 : 0;
