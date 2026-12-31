// repaired-part.mjs — a part of several steps stops at each of its steps, and the release after it has another text for it.
//
//   RELEASES=<tree>/releases RUNNER=<migace-runner> node repaired-part.mjs <from> <to> [part …]
//
// The broken release is the script of <to> in which the part has another checksum and its step k fails; the repaired
// release is <to> as it is. For every step: install <from>, rows, the broken release, a visit of the application that
// works then, the repaired release. Then the schema has to be that of an upgrade without a mistake, no written value may be lost, a
// second run has nothing to do, and the application of <to> has to work.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Server, catalog, migrate, scriptOf } from '../search/play.mjs';
import { Client } from '../tree/client.mjs';
import { SPAN, config, difference, lostValues, modelFor, said, startCheck } from '../tree/checks.mjs';

const [from, to, ...wanted] = process.argv.slice(2);
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'repaired-part-'));
const text = fs.readFileSync(scriptOf(to), 'utf8'), about = fs.readFileSync(scriptOf(to).replace(/\.sql$/, '.json'), 'utf8');
const fingerprint = /^-- @migace fingerprint (s1:[0-9a-f]{64})$/m.exec(text)[1];
const other = digest => digest.replace(/[0-9a-f]{4}$/, end => (end === '0bad' ? '1bad' : '0bad'));

/** The end of a literal of SQL that begins at this place. */
function endOfLiteral(sql, at) {
    let i = sql.indexOf("'", at) + 1;
    for (;;) {
        i = sql.indexOf("'", i);
        if (sql[i + 1] !== "'") { return i + 1; }
        i += 2;
    }
}

/** The script of <to> with another text of the part, whose step fails. */
function broken(part, step) {
    const old = new RegExp(`'${part}', '(v1:[0-9a-f]{64})'`).exec(text)[1];
    let sql = text.replaceAll(old, other(old)).replaceAll(fingerprint, other(fingerprint));
    const call = new RegExp(`pg_temp\\.migace_step\\('[^']+', '[^']+', '${part}', '[^']+', ${step}, \\d+,`).exec(sql);
    if (call) {
        const begin = call.index + call[0].length;
        sql = `${sql.slice(0, begin)}\n    'select 1 / 0'${sql.slice(endOfLiteral(sql, begin))}`;
    } else {
        const begin = new RegExp(`pg_temp\\.migace_begin\\('[^']+', '[^']+', '${part}', '[^']+', ${step}, \\d+,`).exec(sql).index;
        const guard = sql.indexOf('\\if :migace_guard\n', begin) + '\\if :migace_guard\n'.length, line = sql.indexOf('\n', guard) + 1;
        sql = `${sql.slice(0, line)}select 1 / 0\n;\n${sql.slice(guard)}`;
    }
    const name = `${part}-${step}`;
    fs.mkdirSync(path.join(folder, name));
    fs.writeFileSync(path.join(folder, name, 'migration-script-pg.sql'), sql);
    fs.writeFileSync(path.join(folder, name, 'migration-script-pg.json'), about.replaceAll(fingerprint, other(fingerprint)));
    return path.relative(process.env.RELEASES, path.join(folder, name));
}

const parts = new Map();
const known = fs.readFileSync(scriptOf(from), 'utf8');
for (const each of text.matchAll(/pg_temp\.migace_begin\('[^']+', '([^']+)', '([^']+)', '[^']+', (\d+), (\d+),/g)) {
    if (each[1] !== 'install' && Number(each[4]) > 1 && !known.includes(`'${each[2]}'`) && (wanted.length === 0 || wanted.includes(each[2]))) { parts.set(each[2], Number(each[4])); }
}
const server = new Server(Number(process.env.POSTGRESQL ?? 18), `repaired-${process.pid}`);
await server.up();
let bad = 0;
try {
    const old = await modelFor(server, from), now = await modelFor(server, to);
    const both = async database => { for (const phase of ['start', 'finish']) { const run = await migrate(server, database, { upgrade: to, phase }); if (run.code !== 0) { throw new Error(said(run.out)); } } };
    const create = async database => {
        await server.sql('postgres', `create database ${database}`);
        const run = await migrate(server, database, { upgrade: from, install: true });
        if (run.code !== 0) { throw new Error(said(run.out)); }
        const client = new Client({ config: config(server, database), model: old, release: from, tag: 'old', base: SPAN });
        await client.fill(20);
        return client;
    };
    await (await create('clean')).stop();
    await both('clean');
    const right = await catalog(server, 'clean');
    let number = 0;
    for (const [part, steps] of parts) {
        for (let step = 1; step <= steps; step++) {
            const database = `r${number++}`, client = await create(database), upgrade = broken(part, step), wrong = [];
            let failed = await migrate(server, database, { upgrade, phase: 'start' }), phase = 'start';
            if (failed.code === 0) { phase = 'finish'; failed = await migrate(server, database, { upgrade, phase }); }
            if (failed.code === 0 || !/division by zero/.test(failed.out)) { wrong.push(`the broken release did not fail as meant: ${failed.code} ${said(failed.out).slice(-300)}`); }
            // After a failed start the old application works on. A failed finish finds the new one at work, and what it wrote has to stay.
            const writer = phase === 'start' ? client : new Client({ config: config(server, database), model: now, release: to, tag: 'between', base: 5 * SPAN });
            if (writer !== client) { await writer.fill(20).catch(error => wrong.push(`the new application after the failed finish: ${error.message}`)); }
            const visit = await writer.visit();
            if (visit.length > 0) { wrong.push(`the application of ${writer.release} after the failed ${phase}: ${visit[0]}`); }
            const refused = await migrate(server, database, { upgrade: to, phase });
            let way = phase, repaired = refused;
            if (refused.code !== 0) { way = `${phase} refused, a full run`; repaired = await migrate(server, database, { upgrade: to }); }
            else if (phase === 'start') { repaired = await migrate(server, database, { upgrade: to, phase: 'finish' }); }
            if (repaired.code !== 0) { wrong.push(`the repaired release: ${said(repaired.out).split('\n').filter(line => /FAILED|ERROR|Stopped/.test(line)).join(' / ').slice(0, 600)}`); }
            const again = /starts again at its first step/.test(refused.out + repaired.out);
            if (repaired.code === 0) {
                wrong.push(...difference(await catalog(server, database), right));
                for (const each of new Set([client, writer])) {
                    const { compared, wrong: lost } = await lostValues(server, database, each, now);
                    if (compared === 0) { wrong.push('no value was compared'); }
                    wrong.push(...lost.slice(0, 3));
                }
                const second = await migrate(server, database, { upgrade: to });
                if (second.code !== 0 || /: done$/m.test(second.out)) { wrong.push(`a second run: ${said(second.out).slice(-300)}`); }
                const check = await startCheck(server, database, to);
                if (!check.ok) { wrong.push(`the start check: ${check.words.slice(0, 300)}`); }
                const next = new Client({ config: config(server, database), model: now, release: to, tag: 'new', base: 3 * SPAN });
                await next.prepare().catch(error => wrong.push(String(error.message)));
                wrong.push(...(await next.visit()).slice(0, 2));
                await next.stop();
            }
            await client.stop();
            await writer.stop();
            if (wrong.length > 0) { bad++; }
            console.log(`${wrong.length === 0 ? 'ok    ' : 'BROKEN'} ${from} > ${to} ${part}, step ${step} of ${steps}, failed in ${phase}; repaired by ${way}${again ? ', started again' : ''}`);
            wrong.forEach(line => console.log(`       ${line}`));
            if (process.env.SAID && refused.code !== 0) { console.log(said(refused.out)); }
            await server.sql('postgres', `drop database ${database} with (force)`);
        }
    }
} finally { await server.down(); fs.rmSync(folder, { recursive: true, force: true }); }
process.exitCode = bad > 0 ? 1 : 0;
