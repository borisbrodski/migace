// installations.mjs — moves installations through the tree of releases, every move a rolling upgrade under load (T7).
//
//   RELEASES=<tree>/releases node installations.mjs <results.jsonl> [name ...]
//
// Without names it plays every installation of paths.mjs. One line of JSON for each move: the numbers of the clients of
// both releases and the checks 1 to 7 of the spec, each with what broke it. Needs what play.mjs needs.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Server, catalog, ledger, leftovers, migrate, scriptOf } from '../search/play.mjs';
import { Client, modelOf } from './client.mjs';
import { INSTALLATIONS, RENAMED, WRITTEN_BY_PARTS } from './paths.mjs';

const [resultFile, ...only] = process.argv.slice(2);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const said = out => out.split('\n').filter(line => line.trim() && !line.includes('JAVA_TOOL_OPTIONS')).join('\n');
const QUIET = Number(process.env.QUIET_MS ?? 2000);
// The limits of T3: no request waits longer than five seconds.
const LONGEST = 5000;
// SPOIL=between and SPOIL=after damage the database at that moment: a play of the tool against itself, in which the checks have to fail.
const SPOILERS = {
    between: "update book set title = title || '!' where id > 10000000",
    after: "update customer set name = 'nobody' where id = (select min(id) from customer); create index spoiled on book (title); alter table orders alter column total_cents drop not null; update mig_run set outcome = 'failed' where id = (select max(id) from mig_run)",
};
const STILL = 1, SPAN = 10_000_000;

const compatible = release => JSON.parse(fs.readFileSync(scriptOf(release).replace(/\.sql$/, '.json'))).compatible.map(each => each.release);
const config = (server, database) => ({ host: '127.0.0.1', port: Number(server.port), user: 'postgres', password: server.password, database });

/** What an installation of this release knows, read from the fresh install. */
const models = new Map();
function modelFor(server, release) {
    const key = `${server.name} ${release}`;
    if (!models.has(key)) { models.set(key, server.reference(release).then(() => modelOf(config(server, `fresh_${release.replace(/\W/g, '_')}`)))); }
    return models.get(key);
}

/** The name that a column of one release has in the other one; undefined when it is not there. */
function nameIn(model, table, column) {
    const there = name => model.tables[table]?.some(each => each.name === name);
    if (there(column)) { return column; }
    const pair = RENAMED.find(each => each.table === table && (each.from === column || each.to === column));
    const other = pair && (pair.from === column ? pair.to : pair.from);
    return other && there(other) ? other : undefined;
}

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

/** Every value that a client wrote last, read through the columns of another release. */
async function lostValues(server, database, client, reader) {
    const wrong = [];
    let compared = 0;
    for (const [table, rows] of Object.entries(client.last)) {
        if (!reader.tables[table]) { continue; }
        const columns = reader.tables[table].map(each => each.name);
        const found = new Map((await server.json(database, `select ${columns.map(each => `"${each}"::text`).join(', ')} from "${table}" where id between ${client.base} and ${client.base + SPAN - 1}`)).map(row => [row.id, row]));
        for (const [id, values] of Object.entries(rows)) {
            const row = found.get(id);
            if (!row) { wrong.push(`${table} ${id} is gone`); continue; }
            for (const [column, value] of Object.entries(values)) {
                const name = nameIn(reader, table, column);
                // The total of an order is the work of a trigger.
                if (!name || `${table}.${name}` === 'orders.total_cents' || (value === null && WRITTEN_BY_PARTS.includes(`${table}.${name}`))) { continue; }
                compared++;
                const wanted = value === null ? null : String(value);
                if (row[name] !== wanted) { wrong.push(`${table}.${column} of ${id}: wrote ${wanted}, ${name} has ${row[name]}`); }
            }
        }
    }
    return { compared, wrong };
}

/** One rolling upgrade under load, and the seven checks. */
async function move(server, database, from, to, number, installation) {
    const record = { installation: installation.name, postgresql: server.version, seed: installation.seed, from, to, checks: {} };
    const check = (name, wrong) => { record.checks[name] = wrong.length === 0 ? 'ok' : wrong.slice(0, 5); };
    const [oldModel, newModel] = [await modelFor(server, from), await modelFor(server, to)];
    const client = (model, release, side) => new Client({
        config: config(server, database), model, release, tag: `${side}${number}`, base: SPAN * (2 * number + (side === 'o' ? 1 : 2)), rate: installation.rate ?? 40, seed: installation.seed * 100 + number,
    });
    const before = await stillRows(server, database, oldModel), runsBefore = (await ledger(server, database)).runs.length;
    const allowed = compatible(to).includes(from);
    const old = client(oldModel, from, 'o');
    let young;
    try {
        await old.prepare();
        old.start();
        await wait(QUIET);
        const start = await migrate(server, database, { upgrade: to, phase: 'start' });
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
        young.start();
        await wait(QUIET / 2);
        const finish = await migrate(server, database, { upgrade: to, phase: 'finish' });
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
        check('4 rows', [...changedRows(before, after, newModel), ...kept.flatMap(each => each.wrong)]);
        check('5 schema', [...(finish.code === 0 ? [] : ['finish failed']), ...difference(await catalog(server, database), await server.reference(to))]);
        const { runs, meta } = await ledger(server, database), mine = runs.slice(runsBefore);
        check('6 ledger', [
            ...(mine.length === 2 && mine.every(each => each.outcome === 'done' || each.outcome === 'nothing to do') ? [] : [`runs: ${mine.map(each => `${each.release} ${each.outcome}`).join(', ')}`]),
            ...(meta.release === to ? [] : [`the meta table says ${meta.release}`]),
            ...(await leftovers(server, database)).filter(each => each.kind !== 'session').map(each => `left: ${each.kind} ${each.name}`),
        ]);
        return record;
    } finally {
        await old.stop();
        await young?.stop();
    }
}

function difference(now, wanted) {
    return [...now.filter(line => !wanted.includes(line)).map(line => `too much: ${line.slice(0, 200)}`), ...wanted.filter(line => !now.includes(line)).map(line => `missing: ${line.slice(0, 200)}`)];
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

const chosen = INSTALLATIONS.filter(each => only.length === 0 || only.includes(each.name));
fs.mkdirSync(path.dirname(path.resolve(resultFile)), { recursive: true });
for (const version of [...new Set(chosen.map(each => each.postgresql))]) {
    const server = new Server(version, `tree-${process.pid}-${version}`), queue = chosen.filter(each => each.postgresql === version);
    try {
        await server.up();
        // Two at a time: the memory of this computer is shared.
        await Promise.all([1, 2].map(async () => { while (queue.length > 0) { await play(queue.shift(), server); } }));
    } finally {
        await server.down();
    }
}
