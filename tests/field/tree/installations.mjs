// installations.mjs — moves installations through the tree of releases, every move a rolling upgrade under load (T7).
//
//   RELEASES=<tree>/releases node installations.mjs <results.jsonl> [name ...]
//
// Without names it plays every installation of paths.mjs. One line of JSON for each move: the numbers of the clients of
// both releases and the checks 1 to 7 of the spec, each with what broke it. Needs what play.mjs needs.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Server, catalog, ledger, leftovers, migrate, run, scriptOf } from '../search/play.mjs';
import { SPAN, compatible, config, difference, lostValues, modelFor, nameIn, said, startCheck } from './checks.mjs';
import { Client } from './client.mjs';

const { INSTALLATIONS, WRITTEN_BY_PARTS, moved = () => [] } = await import(process.env.PATHS ?? './paths.mjs');

const [resultFile, ...only] = process.argv.slice(2);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const QUIET = Number(process.env.QUIET_MS ?? 2000);
// The limits of T3: no request waits longer than five seconds.
const LONGEST = 5000;
// SPOIL=between and SPOIL=after damage the database at that moment: a play of the tool against itself, in which the checks have to fail.
const SPOILERS = {
    between: "update book set title = title || '!' where id > 10000000",
    after: "update customer set name = 'nobody' where id = (select min(id) from customer); create index spoiled on book (title); alter table orders alter column total_cents drop not null; update mig_run set outcome = 'failed' where id = (select max(id) from mig_run)",
};
// SPOIL_SQL is the damage itself, for the moment SPOIL: for a check of one tree alone, as the one for a table that was split.
if (process.env.SPOIL_SQL) { SPOILERS[process.env.SPOIL] = process.env.SPOIL_SQL; }
const STILL = 1;

/** The rows that no client touches, column by column: a digest for each. */
async function stillRows(server, database, model) {
    const sums = {};
    for (const [table, columns] of Object.entries(model.tables)) {
        const list = columns.map(each => `md5(coalesce(string_agg(coalesce(md5("${each.name}"::text), '-'), '' order by id), ''))`);
        const [rows, ...values] = (await server.sql(database, `select count(*), ${list.join(', ')} from "${table}" where id between ${STILL} and ${SPAN - 1}`)).split('|');
        sums[table] = { rows, ...Object.fromEntries(columns.map((each, i) => [each.name, values[i]])) };
    }
    return sums;
}

function changedRows(before, after, modelAfter) {
    const wrong = [];
    for (const [table, columns] of Object.entries(before)) {
        if (!after[table]) { continue; }
        for (const [column, sum] of Object.entries(columns)) {
            const now = column === 'rows' ? 'rows' : nameIn(modelAfter, table, column);
            if (now && after[table][now] !== sum && !WRITTEN_BY_PARTS.includes(`${table}.${now}`)) { wrong.push(`${table}.${column}`); }
        }
    }
    return wrong;
}

/** Holds the start checks of both releases against what the manual says for this moment. */
async function startChecks(server, database, moment, from, to, wanted) {
    const wrong = [];
    for (const [release, ok] of [[from, wanted.old], [to, wanted.young]]) {
        const answer = await startCheck(server, database, release);
        if (answer.ok !== ok) { wrong.push(`${moment}: the application ${release} ${ok ? 'cannot start' : 'starts'}: ${answer.words.slice(0, 300)}`); }
    }
    return wrong;
}

/** A PgBouncer in transaction mode before a server. */
async function pooler(server) {
    const name = `migace-pooler-${server.name}`;
    const ini = `[databases]\n* = host=10.0.2.2 port=${server.port} pool_mode=transaction\n[pgbouncer]\nlisten_addr = 0.0.0.0\nlisten_port = 6432\nauth_type = scram-sha-256\nauth_file = /tmp/users\ndefault_pool_size = 10\nmax_client_conn = 200\nignore_startup_parameters = extra_float_digits,options\n`;
    const started = await run('podman', ['run', '-d', '--rm', '--name', name, '--memory', '64m', '--network', 'slirp4netns:allow_host_loopback=true', '-p', '127.0.0.1::6432', '-e', 'INI', '-e', 'PGPASSWORD', '--entrypoint', 'sh',
        'docker.io/edoburu/pgbouncer:v1.26.2-p0', '-c', 'umask 077; printf "%s" "$INI" > /tmp/b.ini; printf "\\"postgres\\" \\"%s\\"\\n" "$PGPASSWORD" > /tmp/users; exec pgbouncer /tmp/b.ini'], { env: { INI: ini, PGPASSWORD: server.password } });
    if (started.code !== 0) { throw new Error(started.out); }
    const port = (await run('podman', ['port', name, '6432'])).out.trim().split(':').pop();
    await wait(1000);
    return { port: Number(port), down: () => run('podman', ['stop', '-t', '1', name]) };
}

/** One rolling upgrade under load, and the seven checks. */
async function move(server, database, from, to, number, installation) {
    const record = { installation: installation.name, postgresql: server.version, seed: installation.seed, from, to, checks: {} };
    const check = (name, wrong) => { record.checks[name] = wrong.length === 0 ? 'ok' : wrong.slice(0, 5); };
    const [oldModel, newModel] = [await modelFor(server, from), await modelFor(server, to)];
    const event = installation.events?.[to] ?? {}, early = [];
    if (event.before) { await server.sql(database, event.before); }
    const client = (model, release, side) => new Client({
        config: { ...config(server, database), ...(installation.pooled ? { port: server.pooler.port } : {}) }, model, release, tag: `${side}${number}`, base: SPAN * (3 * number + { o: 1, n: 2, b: 3 }[side]), rate: installation.rate ?? 40, seed: installation.seed * 100 + number,
    });
    const before = await stillRows(server, database, oldModel), runsBefore = (await ledger(server, database)).runs.length;
    const allowed = compatible(to).includes(from);
    const old = client(oldModel, from, 'o');
    let young, back;
    try {
        const story = await startChecks(server, database, 'before start', from, to, { old: true, young: false });
        await old.prepare();
        old.start();
        await wait(QUIET);
        if (event.throughThePooler) {
            // The wrong address: MIG-Ace has to refuse it and change nothing; then the host takes the right one.
            const wrongWay = Object.create(server, { url: { value: name => `jdbc:postgresql://127.0.0.1:${server.pooler.port}/${name}` } });
            const answer = await migrate(wrongWay, database, { upgrade: to, phase: 'start' });
            record.throughThePooler = { code: answer.code, said: said(answer.out).slice(-700) };
            if (answer.code === 0) { story.push('start through a pooler in transaction mode went through'); }
            // 2026-12-31-retry-waits-for-a-lock-left-in-the-pooler.md: the right run would wait for this session.
            record.lockLeft = Number(await server.sql(database, "select count(pg_terminate_backend(a.pid)) from pg_locks l join pg_stat_activity a using (pid) where l.locktype = 'advisory' and a.datname = current_database()"));
            story.push(...difference(await catalog(server, database), await server.reference(from)));
        }
        let start = await migrate(server, database, { upgrade: to, phase: 'start' });
        if (event.failsAtStart) {
            record.failedStart = { code: start.code, said: said(start.out).slice(-900) };
            if (start.code === 0) { story.push('start went through, and was expected to fail'); }
            story.push(...await startChecks(server, database, 'after the failed start', from, to, { old: true, young: false }));
            await wait(QUIET);
            await server.sql(database, event.repair);
            start = await migrate(server, database, { upgrade: to, phase: 'start' });
        }
        record.start = { code: start.code, ms: start.ms };
        if (start.code !== 0) {
            // A refusal: nothing has changed, the old release goes on, and the words name the cause.
            await wait(QUIET);
            await old.stop();
            record.refused = said(start.out).slice(0, 900);
            record.old = old.summary();
            check('refusal', [
                ...(allowed ? [`${from} is in the compatible list of ${to}, and start failed`] : []),
                ...(old.summary().failed > 0 ? [`requests of ${from} failed: ${old.summary().errors[0]}`] : []),
                ...changedRows(before, await stillRows(server, database, oldModel), oldModel).map(each => `rows changed: ${each}`),
                ...difference(await catalog(server, database), await server.reference(from)),
            ]);
            return record;
        }
        if (!allowed) { check('refusal', [`${from} is not in the compatible list of ${to}, and start went through`]); }
        story.push(...await startChecks(server, database, 'between the phases', from, to, { old: true, young: true }));
        young = client(newModel, to, 'n');
        await young.prepare();
        young.start();
        await wait(QUIET);
        await old.stop();
        await young.pause();
        if (process.env.SPOIL === 'between') { await server.sql(database, SPOILERS.between); }
        // Between the phases both forms are there: each side reads what the other one wrote.
        const [oldByNew, newByOld] = [await lostValues(server, database, old, newModel), await lostValues(server, database, young, oldModel)];
        record.compared = oldByNew.compared + newByOld.compared;
        check('3 both read the same rows', [...oldByNew.wrong.map(each => `old wrote, new reads: ${each}`), ...newByOld.wrong.map(each => `new wrote, old reads: ${each}`)]);
        if (event.rollback) {
            // The deployment is rolled back: only the old release runs, then the new one comes again.
            back = client(oldModel, from, 'b');
            await back.prepare(); back.start(); await wait(QUIET); await back.stop();
            record.back = back.summary();
            if (record.back.failed > 0) { story.push(`after the rollback ${from} failed: ${record.back.errors.join(' | ')}`); }
            const seen = await lostValues(server, database, back, newModel);
            story.push(...seen.wrong.map(each => `written after the rollback: ${each}`));
        }
        young.start();
        await wait(QUIET / 2);
        for (const next of event.early ?? []) {
            const answer = await migrate(server, database, { upgrade: next, phase: 'start' });
            early.push({ next, code: answer.code, said: said(answer.out).slice(0, 900) });
            if (answer.code === 0) { story.push(`the start of ${next} went through before the finish of ${to}`); }
        }
        if (early.length > 0) { record.early = early; }
        let finish = await migrate(server, database, { upgrade: to, phase: 'finish' });
        if (event.failsAtFinish) {
            record.failedFinish = { code: finish.code, said: said(finish.out).slice(-900) };
            if (finish.code === 0) { story.push('finish went through, and was expected to fail'); }
            story.push(...await startChecks(server, database, 'after the failed finish', from, to, { old: false, young: true }));
            await wait(QUIET);
            await server.sql(database, event.repair);
            finish = await migrate(server, database, { upgrade: to, phase: 'finish' });
        }
        story.push(...await startChecks(server, database, 'after finish', from, to, { old: false, young: true }));
        check('7 start check and refusals', story);
        record.finish = { code: finish.code, ms: finish.ms };
        if (finish.code !== 0) { record.finish.said = said(finish.out).slice(-900); }
        if (process.env.SPOIL === 'after') { await server.sql(database, SPOILERS.after); }
        await wait(QUIET / 2);
        await young.stop();
        record.old = old.summary();
        record.young = young.summary();
        const clients = each => [...(each.failed > 0 ? [`${each.failed} of ${each.requests} failed`, ...each.errors] : []), ...(each.max > LONGEST ? [`a request waited ${each.max} ms`] : [])];
        check('1 clients of the old release', clients(record.old));
        check('2 clients of the new release', clients(record.young));
        const after = await stillRows(server, database, newModel), kept = [await lostValues(server, database, old, newModel), await lostValues(server, database, young, newModel)];
        if (back) { kept.push(await lostValues(server, database, back, newModel)); }
        check('4 rows', [...changedRows(before, after, newModel).filter(each => !(event.changes ?? []).includes(each)), ...kept.flatMap(each => each.wrong), ...await moved({ server, database, from, to, old })]);
        check('5 schema', [...(finish.code === 0 ? [] : ['finish failed']), ...difference(await catalog(server, database), await server.reference(to)).filter(each => !event.own?.test(each) && !installation.own?.test(each))]);
        const { runs, meta } = await ledger(server, database), mine = runs.slice(runsBefore);
        check('6 ledger', [
            ...(event.failsAtStart || event.failsAtFinish || event.early || event.throughThePooler ? [] : mine.length === 2 && mine.every(each => each.outcome === 'done' || each.outcome === 'nothing to do') ? [] : [`runs: ${mine.map(each => `${each.release} ${each.outcome}`).join(', ')}`]),
            ...(meta.release === /^-- @migace release (.*)$/m.exec(fs.readFileSync(scriptOf(to), 'utf8'))?.[1] ? [] : [`the meta table says ${meta.release}`]),
            ...(await leftovers(server, database)).filter(each => each.kind !== 'session').map(each => `left: ${each.kind} ${each.name}`),
        ]);
        return record;
    } finally {
        await old.stop();
        await young?.stop();
        await back?.stop();
    }
}

async function play(installation, server) {
    const database = `shop_${installation.name.replace(/\W/g, '_')}`;
    const write = record => {
        fs.appendFileSync(resultFile, `${JSON.stringify(record)}\n`);
        const broken = Object.entries(record.checks ?? {}).filter(([, value]) => value !== 'ok');
        const numbers = each => each ? `${each.requests}/${each.failed} max ${each.max}` : '-';
        console.log(`${broken.length > 0 || record.error ? 'BROKEN' : 'ok    '} ${installation.name} pg${server.version} ${record.from} > ${record.to}  start ${record.start?.ms ?? '-'} ms, finish ${record.finish?.ms ?? '-'} ms, old ${numbers(record.old)}, new ${numbers(record.young)}${record.refused ? '  REFUSED' : ''}`);
        for (const [name, value] of broken) { console.log(`       ${name}: ${value.join(' | ').slice(0, 700)}`); }
        if (record.error) { console.log(`       ${record.error.slice(0, 700)}`); }
    };
    let [at, ...path_] = installation.path;
    await server.sql('postgres', `create database ${database}`);
    const install = await migrate(server, database, { upgrade: at, install: true });
    if (install.code !== 0) { write({ installation: installation.name, from: '-', to: at, error: install.out }); return; }
    const filler = new Client({ config: config(server, database), model: await modelFor(server, at), release: at, tag: 's', base: STILL, seed: installation.seed });
    try { await filler.prepare(); await filler.fill(installation.rows ?? 60); } finally { await filler.stop(); }
    let number = 0;
    for (const to of path_) {
        try {
            const record = await move(server, database, at, to, number++, installation);
            write(record);
            if (record.finish?.code === 0) { at = to; } else if (!record.refused) { return; }
        } catch (error) {
            write({ installation: installation.name, from: at, to, error: String(error.stack ?? error) });
            return;
        }
    }
}

const chosen = INSTALLATIONS.filter(each => only.length === 0 || only.includes(each.name) || only.includes(each.kind));
fs.mkdirSync(path.dirname(path.resolve(resultFile)), { recursive: true });
for (const version of [...new Set(chosen.map(each => each.postgresql))]) {
    const server = new Server(version, `tree-${process.pid}-${version}`), queue = chosen.filter(each => each.postgresql === version);
    try {
        await server.up();
        if (queue.some(each => each.pooled)) { server.pooler = await pooler(server); }
        // Two at a time: the memory of this computer is shared.
        await Promise.all([1, 2].map(async () => { while (queue.length > 0) { await play(queue.shift(), server); } }));
    } finally {
        await server.pooler?.down();
        await server.down();
    }
}
