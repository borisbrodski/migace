// same-ledger.mjs — P3 and P9 of T8: what a dry run says would run is what runs, and the runner, psql and the library leave the same.
//
//   RELEASES=<tree>/releases RUNNER=<migace-runner> node same-ledger.mjs [the later release]
//
// Every pair of releases of which the later one names the earlier one as compatible, in phases and as one full run.
import * as fs from 'node:fs';
import { Server, catalog, checksums, migrate } from './play.mjs';
import { compatible, difference, said } from '../tree/checks.mjs';

const releases = fs.readdirSync(process.env.RELEASES).filter(each => /^\d+\.\d+\.\d+$/.test(each)).sort();
const only = process.argv[2];
const pairs = releases.filter(to => !only || to === only).flatMap(to => compatible(to).map(from => [from, to]));
const server = new Server(Number(process.env.POSTGRESQL ?? 18), `ledger-${process.pid}`);
/** The parts of a dry run, and the views, functions, procedures and triggers, which it names in lines of their own. */
const names = out => [...[...out.matchAll(/(\S+), part (\S+): would run/g)].map(each => `${each[1]} ${each[2]}`),
    ...[...out.matchAll(/((?:view|function|procedure|trigger) .+): would be (?:created|replaced|dropped)/g)].map(each => `objects ${each[1]}`)];
const unique = list => [...new Set(list)].sort();

/** Everything that the ledger keeps, without what has to differ: times, numbers of sessions and who ran it. */
async function kept(database) {
    const tables = (await server.sql(database, "select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname ~ '^mig_' order by 1")).split('\n');
    const lines = [];
    for (const table of tables) {
        for (const row of await server.json(database, `select to_jsonb(t) as r from ${table} t`)) {
            const each = Object.entries(row.r).filter(([key]) => !/(_at|^at|pid|duration|user|client|version|session)$/.test(key)).map(([key, value]) => `${key}=${JSON.stringify(value)}`);
            lines.push(`${table} ${each.join(' ')}`.replace(/\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d[.\d]*(\+00:00|\+\d\d|Z)?/g, '<time>'));
        }
    }
    return lines.sort();
}

await server.up();
let bad = 0, number = 0, without = 0;
try {
    for (const from of unique(pairs.map(each => each[0]))) {
        await server.sql('postgres', `create database base_${from.replace(/\W/g, '')}`);
        const run = await migrate(server, `base_${from.replace(/\W/g, '')}`, { upgrade: from, install: true });
        if (run.code !== 0) { throw new Error(said(run.out)); }
    }
    for (const [from, to] of pairs) {
        for (const phases of [['start', 'finish'], ['all']]) {
            const left = {}, wrong = [];
            for (const by of ['runner', 'psql', 'library']) {
                const database = `l${number++}`;
                await server.sql('postgres', `create database ${database} template base_${from.replace(/\W/g, '')}`);
                for (const phase of phases) {
                    const [last, lastLine] = (await server.sql(database, 'select (select coalesce(max(id), 0) from mig_part_run), (select coalesce(max(id), 0) from mig_log)')).split('|').map(Number);
                    // The library has no dry run of its own: the one of the runner speaks for it.
                    const dry = await migrate(server, database, { upgrade: to, phase, by: by === 'library' ? 'runner' : by, dry: true });
                    const run = await migrate(server, database, { upgrade: to, phase, by });
                    // 2026-12-31-no-dry-run-and-no-status-after-an-archive.md: such a run is compared without its dry run.
                    const known = !process.env.KNOWN_TOO && dry.code !== 0 && /cannot execute CREATE FUNCTION in a read-only transaction/.test(dry.out);
                    if (known && run.code === 0) { without++; continue; }
                    if (dry.code !== 0 || run.code !== 0) { wrong.push(`${by} ${phase}: dry ${dry.code}, run ${run.code}: ${said(run.out).slice(-300)}`); continue; }
                    const would = unique(names(dry.out)), ran = unique((await server.sql(database, `select snippet_name || ' ' || part from mig_part_run where id > ${last} and state = 'done' union select snippet_name || ' ' || part from mig_log where id > ${lastLine} and event = 'object dropped'`)).split('\n').filter(Boolean));
                    if (would.length + ran.length === 0 && phase === 'start') { wrong.push(`${by} ${phase}: nothing was compared`); }
                    // A part whose condition waits for a part before it "would be tried": it may run, and it may be left out.
                    const tried = [...dry.out.matchAll(/(\S+), part (\S+): would be tried/g)].map(each => `${each[1]} ${each[2]}`);
                    wrong.push(...difference(would, ran.filter(each => !tried.includes(each))).map(line => `${by} ${phase}, the dry run against the run: ${line}`));
                }
                // The tool against itself: one row of the ledger that psql wrote is changed.
                if (process.env.SPOIL && by === 'psql') { await server.sql(database, "update mig_part_run set step = step + 1 where id = (select max(id) from mig_part_run)"); }
                left[by] = { ledger: await kept(database), schema: await catalog(server, database), rows: Object.entries(await checksums(server, database)).map(each => JSON.stringify(each)) };
                await server.sql('postgres', `drop database ${database} with (force)`);
            }
            for (const what of ['ledger', 'schema', 'rows']) { for (const by of ['psql', 'library']) { wrong.push(...difference(left[by][what], left.runner[what]).map(line => `${what}, ${by} against the runner: ${line}`)); } }
            if (wrong.length > 0) { bad++; }
            console.log(`${wrong.length === 0 ? 'ok    ' : 'BROKEN'} ${from} > ${to} ${phases.join(', ')}: ${left.runner.ledger.length} lines of the ledger`);
            wrong.slice(0, 6).forEach(line => console.log(`       ${line}`));
        }
    }
    console.log(`${pairs.length} pairs, ${pairs.length * 2} ways, ${bad} with a difference, ${without} runs compared without a dry run`);
} finally { await server.down(); }
process.exitCode = bad > 0 ? 1 : 0;
