// odd.mjs — projects that do not look like the bookshop, each from its first baseline to the upgrade of a server.
//
//   RUNNER=<migace-runner> [POSTGRESQL=18] [SHOW=1] [KEEP=<folder>] [HA=1] node odd.mjs [word of a name ...]
//
// A case of cases.mjs has a schema "before" and a schema "after", and rows that the database of a customer has. For each case:
// mig baseline, mig test, mig release 1.0.0; the schema changes; mig make; the answers of the case for its questions; mig test;
// mig make again, which must find nothing; mig release 1.1.0. Then on a server: two databases are installed at 1.0.0 and get the
// rows; one is upgraded by the runner, the other by psql; both must be equal to a fresh install of 1.1.0, and a second run has
// nothing to do. With HA=1 the project has rolling upgrades, and the runner goes by start and finish.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Server, catalog, run } from '../search/play.mjs';
import { CASES } from './cases.mjs';

const MIG = path.resolve(import.meta.dirname, '../../../cli/bin/mig.mjs');
const FOLDER = process.env.KEEP ?? fs.mkdtempSync(path.join(os.tmpdir(), 'odd-'));
const wanted = process.argv.slice(2), cases = CASES.filter(each => wanted.length === 0 || wanted.some(word => each.name.includes(word)));
const server = new Server(Number(process.env.POSTGRESQL ?? 18), `odd-${process.pid}`);
const HA = process.env.HA !== undefined;
/** The lines of an output that say what went wrong; the output of psql has thousands of others. */
const telling = out => { const all = words(out).filter(line => !/^\s+at /.test(line)), hits = all.filter(line => /error|differ|✗|refused|FAILED|cannot|not proven|hint|detail/i.test(line)); return (hits.length > 0 ? hits : all.slice(-8)).slice(0, 12); };
const words = text => text.split('\n').filter(line => line.trim() !== '');

/** What catalog() of play.mjs does not look at, because the bookshop has none. */
const MORE = `select 'child '||inhrelid::regclass||' of '||inhparent::regclass||coalesce(' '||pg_get_expr(c.relpartbound, c.oid), '') from pg_inherits join pg_class c on c.oid = inhrelid where c.relkind in ('r','p') and c.relnamespace = 'public'::regnamespace
    union all select 'key of a partitioned table '||partrelid::regclass||' '||pg_get_partkeydef(partrelid) from pg_partitioned_table
    union all select 'aggregate '||oid::regprocedure from pg_proc where prokind = 'a' and pronamespace = 'public'::regnamespace
    union all select 'start of '||sequencename||' '||start_value||' cache '||cache_size||' cycle '||cycle from pg_sequences where schemaname = 'public' and sequencename !~ '^mig_' order by 1`;

async function play(each, number) {
    const home = path.join(FOLDER, `${number}-${each.name.replace(/\W+/g, '-')}`), told = [], schema = each.schema ?? 'public';
    fs.rmSync(home, { recursive: true, force: true });
    for (const folder of ['schema', 'migrations']) { fs.mkdirSync(path.join(home, folder), { recursive: true }); }
    fs.writeFileSync(path.join(home, 'migace.yaml'), `dialects: [postgresql]\n${each.yaml ?? ''}`);
    const mig = async (...args) => { const answer = await run('env', ['-C', home, process.execPath, MIG, ...args]); if (process.env.SHOW) { console.log(`$ mig ${args.join(' ')}\n${answer.out}`); } return answer; };
    const step = (name, answer, right = answer.code === 0) => { told.push([name, right, answer.out]); return right; };
    const script = release => path.join(home, `${release}.sql`), write = text => fs.writeFileSync(path.join(home, 'schema/101.sql'), text);
    const more = each.runner ?? [];
    const runner = (command, file, database, ...args) => run(process.env.RUNNER, [command, ...args, ...more, '--url', server.url(database), '--user', 'postgres', file], { env: { MIGACE_PASSWORD: server.password } });
    // As the page "Running the script with psql" has it.
    const psql = (file, database, options = '') => run(process.env.ENGINE ?? 'podman', ['exec', '-i', '-e', `PGOPTIONS=${options}`, server.box, 'psql', '-X', '-q', '-o', '/dev/null', '-U', 'postgres', '-d', database, '-f', '-'], { input: fs.readFileSync(file, 'utf8') });

    write(each.before);
    if (!step('mig baseline', await mig('baseline', '1.0.0', '--no-llm'))) { return told; }
    if (!step('mig test of 1', await mig('test'))) { return told; }
    if (HA && !step('mig ha enable', await mig('ha', 'enable', '--name', 'odd', '--yes'))) { return told; }
    if (!step('mig release 1.0.0', await mig('release', '1.0.0', ...(HA ? ['--ha-relevant'] : [])))) { return told; }
    if (HA && !step('mig ha-baseline', await mig('ha-baseline', '1.0.0'))) { return told; }
    if (!step('mig compile of 1', await mig('compile', '--output', script('1.0.0')))) { return told; }
    step('no snippet without a change', await mig('make', '--no-llm', '--batch'), fs.readdirSync(path.join(home, 'migrations')).length === 0);

    write(each.after); const put = into => { for (const [name, text] of Object.entries(each.files ?? {}).filter(([name]) => name.startsWith('schema/') === into)) { fs.writeFileSync(path.join(home, name), text); } };
    put(true);
    const made = await mig('make', '--no-llm', '--batch'), files = () => fs.readdirSync(path.join(home, 'migrations')).filter(name => name.endsWith('.yaml')).map(name => path.join(home, 'migrations', name));
    // Views, functions and triggers need no snippet, as the page says; then the proof decides.
    if (!step('mig make', made, files().length > 0 || /Nothing to generate/.test(made.out))) { return told; }
    const todos = files().flatMap(file => fs.readFileSync(file, 'utf8').split('\n').filter(line => /^\s*(todo:|.*\?\s*$)/.test(line)).map(line => line.trim()));
    if (todos.length > 0) { told.push([`todo: ${todos.length}`, true, todos.join('\n')]); }
    for (const file of files()) {
        let text = fs.readFileSync(file, 'utf8');
        for (const [from, to] of each.answers ?? []) { text = text.replaceAll(from, to); }
        fs.writeFileSync(file, text.replace(/^ *todo: .*\n/gm, ''));
    }
    put(false);
    if (!step('mig test of 2', await mig('test'))) { return told; }
    const count = files().length; step('mig make again finds nothing', await mig('make', '--no-llm', '--batch'), files().length === count);
    if (!step('mig release 1.1.0', await mig('release', '1.1.0', ...(HA ? ['--ha-relevant'] : [])))) { return told; }
    if (!step('mig compile of 2', await mig('compile', '--output', script('1.1.0')))) { return told; }

    const names = ['runner', 'psql', 'fresh'].map(each => `c${number}_${each}`), [one, two, fresh] = names;
    for (const name of names) { await server.sql('postgres', `create database ${name}`); if (each.prepare) { await server.sql(name, each.prepare); } }
    if (!step('install 1.0.0', await runner('migrate', script('1.0.0'), one, '--install', '--yes'))) { return told; }
    if (!step('install 1.0.0 by psql', await psql(script('1.0.0'), two, '-c migace.parameters=install -c migace.install=yes'))) { return told; }
    if (each.seed) { for (const name of [one, two]) { if (!step('the rows of the customer', await server.psql(name, each.seed))) { return told; } } }
    if (HA) {
        if (!step('start', await runner('start', script('1.1.0'), one, '--yes'))) { return told; }
        if (!step('finish', await runner('finish', script('1.1.0'), one, '--yes'))) { return told; }
    } else if (!step('upgrade by the runner', await runner('migrate', script('1.1.0'), one, '--yes'))) { return told; }
    if (!step('upgrade by psql', await psql(script('1.1.0'), two))) { return told; }
    if (!step('fresh install of 1.1.0', await runner('migrate', script('1.1.0'), fresh, '--install', '--yes'))) { return told; }
    const states = []; for (const name of names) { states.push([...await catalog(server, name), ...(await server.sql(name, MORE)).split('\n').filter(line => line !== '')]); }
    for (const [i, who] of ['runner', 'psql'].entries()) {
        const lacks = states[2].filter(line => !states[i].includes(line)), extra = states[i].filter(line => !states[2].includes(line));
        step(`${who} ends as a fresh install`, { out: [...lacks.map(line => `differ, missing: ${line}`), ...extra.map(line => `differ, extra: ${line}`)].join('\n') }, lacks.length + extra.length === 0);
    }
    if (each.ask) { for (const name of [one, two]) { const got = (await server.psql(name, each.ask)).out.trim(); step('the rows afterwards', { out: `differ: ${got} in place of ${each.expect}` }, got === each.expect); } }
    const again = await runner('migrate', script('1.1.0'), one, '--yes', '--always'); step('a second run has nothing to do', again, again.code === 0 && /Nothing to do|already|up to date/i.test(again.out));
    step('the start check', await runner('check', script('1.1.0'), one));
    return told;
}

await server.up(); let bad = 0;
try {
    for (const [i, each] of cases.entries()) {
        let told; const begun = Date.now();
        try { told = await play(each, i); } catch (error) { told = [['the tool', false, `error: ${error.stack}`]]; }
        const wrong = told.filter(([, right]) => !right); if (wrong.length > 0) { bad++; }
        console.log(`${wrong.length === 0 ? 'ok    ' : 'BROKEN'} ${each.name} (${Math.round((Date.now() - begun) / 1000)} s)${wrong.length > 0 ? `: ${wrong.map(([name]) => name).join(', ')}; before it: ${told.filter(([, right]) => right).at(-1)?.[0]}` : ''}`);
        for (const [name, right, out] of told) {
            if (name.startsWith('todo')) { console.log(words(out).slice(0, 4).map(line => `         ${line.slice(0, 200)}`).join('\n')); }
            if (!right) { console.log(telling(out).map(line => `         ${name}: ${line.trim().slice(0, 400)}`).join('\n')); }
        }
    }
} finally { await server.down(); if (!process.env.KEEP) { fs.rmSync(FOLDER, { recursive: true, force: true }); } }
console.log(`${cases.length} cases, ${bad} broken, PostgreSQL ${server.version}${HA ? ', with rolling upgrades' : ''}`); process.exitCode = bad > 0 ? 1 : 0;
