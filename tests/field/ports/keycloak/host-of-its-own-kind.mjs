// host-of-its-own-kind.mjs — the filled database of Keycloak 20.0.5 goes to 26.8.4 on a server as a host in Germany has it: made with a German locale
// (messages, dates, sorting), by a user who is no superuser and owns nothing but its schema, by psql on a computer whose locale is another again, and by
// the runner. No server of Keycloak runs. The measure is the same upgrade on a plain server by the superuser. Same schema, same rows, same messages?
//   RUNNER= PROJECT=<WORK of replay.mjs> ORIGIN=<OUT of fill.mjs> [V=18] [FROM=20.0.5] [TO=26.8.4] [STEPS=yes: release by release] [HA=1: in two phases] node host-of-its-own-kind.mjs
import * as fs from 'node:fs';
import { run, Server } from '../../search/play.mjs';

const { RUNNER, PROJECT, ORIGIN, FROM = '20.0.5', TO = '26.8.4' } = process.env;
const server = new Server(Number(process.env.V ?? 18), `kchost-${process.pid}`), pause = ms => new Promise(done => setTimeout(done, ms));
const sh = async (line, input) => run('podman', ['exec', ...(input ? ['-i'] : []), server.box, 'sh', '-c', line], input ? { input } : {});
const must = async (line, input) => { const said = await sh(line, input); if (said.code) { throw new Error(`${line.slice(0, 120)}: ${said.out.slice(-700)}`); } return said.out; };
const releases = fs.readdirSync(PROJECT).filter(each => /^s-.*\.sql$/.test(each)).map(each => each.slice(2, -4)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
const between = process.env.STEPS ? releases.slice(releases.indexOf(FROM) + 1, releases.indexOf(TO) + 1) : [TO];
const user = 'keycloak_app', word = 'invented-word';
// by, the locale of the server, the one of the computer on which psql runs, and who comes.
const hosts = {
    'the measure: a plain server, the superuser, the runner': { by: 'runner', locale: 'C.UTF-8', who: 'postgres' },
    'a German server, a user with its schema alone, the runner': { by: 'runner', locale: 'de_DE.UTF-8', who: user },
    'a German server, a user with its schema alone, psql': { by: 'psql', locale: 'de_DE.UTF-8', here: 'de_DE.UTF-8', who: user },
    'a German server, the same user, psql on a computer with ISO-8859-1': { by: 'psql', locale: 'de_DE.UTF-8', here: 'de_DE.ISO-8859-1', encoding: 'LATIN1', who: user },
};
await server.up();
try {
    await must('localedef -i de_DE -c -f UTF-8 de_DE.UTF-8; localedef -i de_DE -c -f ISO-8859-1 de_DE.ISO-8859-1; true');
    await run('podman', ['restart', '-t', '5', server.box]);
    for (let i = 0; i < 40; i++) { await pause(500); await server.address(); if ((await server.psql('postgres', 'select 1')).code === 0) { break; } }
    await server.sql('postgres', `create role ${user} login password '${word}'`);
    await run('podman', ['cp', `${ORIGIN}/origin.dump`, `${server.box}:/tmp/o.dump`]);
    await server.sql('postgres', 'create database origin'); await must('pg_restore -U postgres -d origin /tmp/o.dump');
    const counted = {};
    let n = 0, right;
    for (const [name, host] of Object.entries(hosts)) {
        const db = `kc${++n}`, mine = host.who === user;
        await server.sql('postgres', `create database ${db} template template0 encoding 'UTF8' locale '${host.locale}'`);
        await server.sql('postgres', `alter database ${db} set lc_messages = '${host.locale}'`);
        // What initdb writes into postgresql.conf for this locale.
        if (host.locale.startsWith('de')) { for (const set of ["datestyle = 'ISO, DMY'", "lc_monetary = 'de_DE.UTF-8'", "lc_numeric = 'de_DE.UTF-8'", "lc_time = 'de_DE.UTF-8'", "default_text_search_config = 'pg_catalog.german'", "timezone = 'Europe/Berlin'"]) { await server.sql('postgres', `alter database ${db} set ${set}`); } }
        if (mine) { await server.sql(db, `alter schema public owner to ${user}`); }
        const send = async (version, install, phase) => {
            const file = `${PROJECT}/s-${version}.sql`, t = performance.now(), took = said => ({ ...said, s: ((performance.now() - t) / 1000).toFixed(1) });
            if (host.by === 'runner') { return took(await run(RUNNER, [phase ?? 'migrate', '--yes', ...(install ? ['--install'] : []), '--url', server.url(db), '--user', host.who, file], { env: { MIGACE_PASSWORD: mine ? word : server.password, JAVA_OPTS: '-Xmx200m' } })); }
            const given = { ...(install ? { install: 'yes' } : {}), ...(phase ? { phase } : {}) }, names = Object.keys(given), options = names.length ? `PGOPTIONS="-c migace.parameters=${names.join(',')} ${names.map(each => `-c migace.${each}=${given[each]}`).join(' ')}" ` : '';
            return took(await sh(`${options}LC_ALL=${host.here} ${host.encoding ? `PGCLIENTENCODING=${host.encoding} ` : ''}PGPASSWORD=${word} psql -Xq -o /dev/null -h 127.0.0.1 -U ${host.who} -d ${db} -f -`, fs.readFileSync(file)));
        };
        const word1 = said => said.out.split('\n').filter(line => /FAILED|ERROR|FEHLER|refused|Stopped/.test(line)).slice(0, 3).join(' | ').slice(0, 600);
        const first = await send(FROM, true);
        console.log(`== ${name}\n   ${FROM}: ${first.code} in ${first.s} s${first.code ? ` ${word1(first) || first.out.slice(-400)}` : ''}`);
        if (first.code) { continue; }
        await must(`pg_dump -U postgres --data-only --disable-triggers -T 'databasechangelog*' origin | psql -Xq -U postgres -v ON_ERROR_STOP=1 -d ${db}`);
        let last;
        for (const version of between) {
            for (const phase of process.env.HA ? ['start', 'finish'] : [undefined]) {
            last = await send(version, false, phase);
            console.log(`   ${phase ? `${phase} ` : ''}${version}: ${last.code} in ${last.s} s${last.code ? ` ${word1(last) || last.out.slice(-400)}` : ''}`);
            if (last.code) { break; }
            }
            if (last.code) { break; }
        }
        if (last.code) { continue; }
        const check = await run(RUNNER, ['check', '--url', server.url(db), '--user', host.who, `${PROJECT}/s-${TO}.sql`], { env: { MIGACE_PASSWORD: mine ? word : server.password, JAVA_OPTS: '-Xmx200m' } });
        // The schema without owners, and every row of every table that is not the ledger.
        const shape = (await must(`pg_dump -U postgres --schema-only --no-owner --no-privileges -T 'mig_*' ${db}`)).split('\n').filter(line => line && !/^(--|\\|SET |SELECT )/.test(line));
        const tables = (await server.sql(db, "select tablename from pg_tables where schemaname = 'public' and tablename !~ '^mig_' order by tablename collate \"C\"")).trim().split('\n');
        const rows = (await server.sql(db, `set timezone = 'UTC'; ${tables.map(t => `select '${t}' || ' ' || count(*) || ' ' || coalesce(md5(string_agg(x::text, '' order by x::text collate "C")), '-') from "${t}" x`).join(' union all ')}`)).trim().split('\n').filter(line => / \d+ /.test(line)).sort();
        const others = (await server.sql(db, `select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'v', 'S') and pg_get_userbyid(c.relowner) <> '${host.who}'`)).trim();
        counted[name] = rows.length;
        console.log(`   check ${check.code}; ${tables.length} tables, ${rows.reduce((sum, line) => sum + Number(line.split(' ')[1]), 0)} rows; ${others} objects of another owner`);
        if (!right) { right = { shape: shape.join('\n').split(/;\n/).sort(), rows }; continue; }
        const now = shape.join('\n').split(/;\n/).sort(), less = (a, b) => a.filter(each => !b.includes(each));
        const a = less(right.shape, now), b = less(now, right.shape), c = less(rows, right.rows);
        console.log(`   ${a.length + b.length + c.length ? '✗' : '✔'} against the measure: schema ${a.length} less, ${b.length} more; rows differ in ${c.length} tables${[...a.slice(0, 4).map(x => `\n      - ${x.replace(/\s+/g, ' ').slice(0, 220)}`), ...b.slice(0, 4).map(x => `\n      + ${x.replace(/\s+/g, ' ').slice(0, 220)}`), ...c.slice(0, 8).map(x => `\n      ${x}`)].join('')}`);
    }
} catch (error) { console.log(`STOPS: ${error.message}`); process.exitCode = 1; } finally { await server.down(); }
