// all-at-once.mjs — five programs run the same phase of the same release on one database at the same moment (P4, P5 of T8).
//
//   RELEASES=<tree>/releases RUNNER=<migace-runner> node all-at-once.mjs [plays] [seed]
//
// Runner and psql are mixed. The program or the session that works is ended while a part runs (not with QUIET=yes).
// Every program that was not ended has to end well, every step of a part is done once, and the schema is that of one run.
import * as fs from 'node:fs';
import { Server, catalog, checksums, leftovers, migrate } from './play.mjs';
import { compatible, difference, said } from '../tree/checks.mjs';

const plays = Number(process.argv[2] ?? 20);
let state = Number(process.argv[3] ?? 1);
const chance = below => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor(state / 2147483648 * below); };
const releases = fs.readdirSync(process.env.RELEASES).filter(each => /^\d+\.\d+\.\d+$/.test(each)).sort();
const pairs = releases.flatMap(to => compatible(to).map(from => [from, to]));
const server = new Server(Number(process.env.POSTGRESQL ?? 18), `once-${process.pid}`);
const clean = async database => ({ schema: await catalog(server, database), rows: Object.entries(await checksums(server, database)).map(each => JSON.stringify(each)) });
const count = { ended: 0, waited: 0 };
await server.up();
let bad = 0;
try {
    for (let play = 0; play < plays; play++) {
        const [from, to] = pairs[chance(pairs.length)], phases = chance(3) === 0 ? ['all'] : ['start', 'finish'], ending = process.env.QUIET ? undefined : ['program', 'session'][chance(2)], wrong = [], story = [];
        for (const database of ['one', 'five']) {
            await server.sql('postgres', `create database ${database}${database === 'five' ? ' template one' : ''}`);
            if (database === 'one') { const run = await migrate(server, 'one', { upgrade: from, install: true }); if (run.code !== 0) { throw new Error(said(run.out)); } }
        }
        for (const phase of phases) {
            const children = [];
            const all = [0, 1, 2, 3, 4].map(i => { const by = chance(3) === 0 ? 'psql' : 'runner'; return migrate(server, 'five', { upgrade: to, phase, by, name: `migace-${i}` }, child => { children[i] = child; }).then(run => ({ ...run, by, i })); });
            let ended, sessions = 0;
            if (ending) {
                // The server itself waits for a part that runs: a look from outside takes longer than a small part.
                const last = Number(await server.sql('one', 'select coalesce(max(id), 0) from mig_part_run')) + chance(6);
                const met = /met (\S+) (\d+)/.exec((await server.psql('five', `do $$ declare n text; p int; begin
                    for i in 1..1500 loop
                        if exists (select 1 from mig_part_run where id > ${last}) then
                            perform pg_stat_clear_snapshot();
                            select a.application_name, a.pid into n, p from pg_stat_activity a join pg_locks l on l.pid = a.pid and l.locktype = 'advisory' and l.granted where a.datname = current_database() and a.application_name like 'migace-%' limit 1;
                            if n is not null then
                                ${ending === 'session' ? 'perform pg_terminate_backend(p);' : ''}
                                raise notice 'met % %', n, p; return;
                            end if;
                        end if;
                        commit; perform pg_sleep(0.002);
                    end loop; end $$`)).out);
                if (met && ending === 'session') { sessions = 1; }
                if (met && ending === 'program') { const i = Number(met[1].split('-')[1]); if (children[i]?.exitCode === null) { children[i].kill('SIGKILL'); ended = i; } }
            }
            const runs = await Promise.all(all), failed = runs.filter(run => run.code !== 0 && run.i !== ended);
            story.push(`${phase}: ${runs.map(run => `${run.by} ${run.code ?? 'killed'}`).join(', ')}${sessions ? `, ${sessions} session ended` : ''}`);
            count.waited += runs.filter(run => /waiting|[Aa]nother run|up to date/.test(run.out)).length;
            if (ended !== undefined || sessions > 0) { count.ended++; }
            if (failed.length > sessions) { wrong.push(...failed.map(run => `${run.by} ${phase}: ${run.code} ${said(run.out).split('\n').filter(line => /ERROR|FAILED|closed/.test(line)).join(' / ').slice(0, 400)}`)); }
            // Where the only one that worked was ended, somebody starts it once more.
            const last = await migrate(server, 'five', { upgrade: to, phase });
            if (last.code !== 0) { wrong.push(`${phase} once more: ${said(last.out).slice(-400)}`); }
            const single = await migrate(server, 'one', { upgrade: to, phase });
            if (single.code !== 0) { throw new Error(said(single.out)); }
        }
        const twice = await server.json('five', "select snippet_name, part, step, count(*) as times from mig_part_run where state = 'done' group by 1, 2, 3 having count(*) > 1");
        wrong.push(...twice.filter(each => each.snippet_name !== 'objects').map(each => `done ${each.times} times: ${each.snippet_name} ${each.part} step ${each.step}`));
        const one = await clean('one'), five = await clean('five');
        wrong.push(...difference(five.schema, one.schema), ...difference(five.rows, one.rows).map(line => `rows ${line}`));
        const left = await leftovers(server, 'five');
        wrong.push(...left.map(each => `left behind: ${JSON.stringify(each)}`));
        if (wrong.length > 0) { bad++; }
        console.log(`${wrong.length === 0 ? 'ok    ' : 'BROKEN'} ${play} ${from} > ${to}; ${story.join('; ')}`);
        wrong.slice(0, 6).forEach(line => console.log(`       ${line}`));
        for (const database of ['five', 'one']) { await server.sql('postgres', `drop database ${database} with (force)`); }
    }
    console.log(`${plays} plays, ${count.ended} phases in which something was ended, ${bad} broken`);
} finally { await server.down(); }
process.exitCode = bad > 0 ? 1 : 0;
