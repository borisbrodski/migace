// checks.mjs — what installations.mjs and walks.mjs both ask a database and a release (T7, T8).
import * as fs from 'node:fs';
import { run, scriptOf } from '../search/play.mjs';
import { modelOf } from './client.mjs';

// The second tree has paths of its own: PATHS=./paths-2.mjs.
const { RENAMED, WRITTEN_BY_PARTS, OVERWRITTEN = [] } = await import(process.env.PATHS ?? './paths.mjs');

/** The ids that one client may use. */
export const SPAN = 10_000_000;

export const said = out => out.split('\n').filter(line => line.trim() && !line.includes('JAVA_TOOL_OPTIONS')).join('\n');

export const compatible = release => JSON.parse(fs.readFileSync(scriptOf(release).replace(/\.sql$/, '.json'))).compatible?.map(each => each.release) ?? [];

export const config = (server, database) => ({ host: '127.0.0.1', port: Number(server.port), user: 'postgres', password: server.password, database });

/** What an installation of this release knows, read from the fresh install. */
const models = new Map();
export function modelFor(server, release) {
    const key = `${server.name} ${release}`;
    if (!models.has(key)) { models.set(key, server.reference(release).then(() => modelOf(config(server, `fresh_${release.replace(/\W/g, '_')}`)))); }
    return models.get(key);
}

/** The name that a column of one release has in the other one; undefined when it is not there. */
export function nameIn(model, table, column) {
    const there = name => model.tables[table]?.some(each => each.name === name);
    if (there(column)) { return column; }
    const pair = RENAMED.find(each => each.table === table && (each.from === column || each.to === column));
    const other = pair && (pair.from === column ? pair.to : pair.from);
    return other && there(other) ? other : undefined;
}

/** Every value that a client wrote last, read through the columns of another release. */
export async function lostValues(server, database, client, reader) {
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
                if (!name || `${table}.${name}` === 'orders.total_cents' || OVERWRITTEN.includes(`${table}.${name}`) || (value === null && WRITTEN_BY_PARTS.includes(`${table}.${name}`))) { continue; }
                compared++;
                const wanted = value === null ? null : String(value);
                if (row[name] !== wanted) { wrong.push(`${table}.${column} of ${id}: wrote ${wanted}, ${name} has ${row[name]}`); }
            }
        }
    }
    return { compared, wrong };
}

/** What the start check of a release says about the database: the exit code of "migace-runner check". */
export async function startCheck(server, database, release) {
    const answer = await run(process.env.RUNNER, ['check', '--url', server.url(database), '--user', 'postgres', scriptOf(release)], { env: { MIGACE_PASSWORD: server.password, JAVA_TOOL_OPTIONS: '-Xmx128m' } });
    return { ok: answer.code === 0, words: said(answer.out) };
}

export function difference(now, wanted) {
    return [...now.filter(line => !wanted.includes(line)).map(line => `too much: ${line.slice(0, 200)}`), ...wanted.filter(line => !now.includes(line)).map(line => `missing: ${line.slice(0, 200)}`)];
}
