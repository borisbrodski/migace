// first-hour.mjs — the first hour of a new user, for every kind of entity in Kinds.java, each in a project of its own.
//
//   CP=<class path with Hibernate and the driver of PostgreSQL> RUNNER=<migace-runner> node first-hour.mjs [kind …]
//   POSTGRESQL=18   HA=1 (rolling upgrades: start, both applications at once, finish)   SHOW=1 (what the commands say)   KEEP=<folder for the projects>
//
// Hibernate writes schema/101-generated.sql from <Kind>1; mig baseline 1.0.0, mig release 1.0.0; Hibernate writes it again from
// <Kind>2; mig make, the answers of ANSWERS for its questions, mig test, mig release 1.1.0. Then on a server: the script of 1.0.0
// installs a database, the application of <Kind>1 starts with ddl-auto=validate and writes, the script of 1.1.0 upgrades it, the
// application of <Kind>2 starts and writes, and a second run has nothing to do.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Server, catalog, run } from '../search/play.mjs';

const HERE = import.meta.dirname, REPO = path.resolve(HERE, '../../..'), MIG = process.env.MIG ?? path.join(REPO, 'cli/bin/mig.mjs');
const FOLDER = process.env.KEEP ?? fs.mkdtempSync(path.join(os.tmpdir(), 'first-hour-')), CLASSES = path.join(FOLDER, 'classes');
const ALL = [...new Set([...fs.readFileSync(path.join(HERE, 'Kinds.java'), 'utf8').matchAll(/^class (\w+)1 /gm)].map(each => each[1]))];
const SETTINGS = { DefaultSchema: ['hibernate.default_schema=shop'], TwoSchemas: ['jakarta.persistence.create-database-schemas=true'], OwnSchema: ['jakarta.persistence.create-database-schemas=true'] }, SCHEMA = { DefaultSchema: 'shop' };
/** What the developer writes for a `todo`: [what stands in the file, what comes in its place]. */
const ANSWERS = JSON.parse(fs.readFileSync(path.join(HERE, 'answers.json'), 'utf8'));

const wanted = process.argv.slice(2), kinds = wanted.length > 0 ? wanted : ALL;
fs.mkdirSync(CLASSES, { recursive: true });
const built = await run('javac', ['-nowarn', '-parameters', '-cp', process.env.CP, '-d', CLASSES, path.join(HERE, 'Schema.java'), path.join(HERE, 'Kinds.java')]);
if (built.code !== 0) { throw new Error(built.out); }
const server = new Server(Number(process.env.POSTGRESQL ?? 18), `hour-${process.pid}`);
const java = (...args) => run('java', ['-Xmx256m', '-cp', `${process.env.CP}:${CLASSES}`, 'Schema', ...args], { env: { MIGACE_PASSWORD: server.password } });
const words = text => text.split('\n').filter(line => line.trim() !== '' && !/warning: .*(uid|npm)/.test(line));
let bad = 0;

async function play(kind) {
    const home = path.join(FOLDER, `${kind}${process.env.HA ? '-ha' : ''}`), database = kind.toLowerCase(), settings = SETTINGS[kind] ?? [], schema = SCHEMA[kind] ?? 'public', told = [];
    fs.rmSync(home, { recursive: true, force: true });
    for (const folder of ['schema', 'migrations']) { fs.mkdirSync(path.join(home, folder), { recursive: true }); }
    fs.writeFileSync(path.join(home, 'migace.yaml'), 'dialects: [postgresql]\n');
    const mig = async (...args) => { const answer = await run('env', ['-C', home, process.execPath, MIG, ...args]); if (process.env.SHOW) { console.log(`$ mig ${args.join(' ')}\n${answer.out}`); } return answer; };
    const step = (name, answer, right = answer.code === 0) => { told.push([name, right, answer.out]); return right; };
    const hibernate = version => java('write', `${kind}${version}`, path.join(home, 'schema/101-generated.sql'), ...settings);
    const runner = (command, file, ...more) => run(process.env.RUNNER, [command, ...more, '--url', server.url(database), '--user', 'postgres', ...(schema === 'public' ? [] : ['--schema', schema]), file], { env: { MIGACE_PASSWORD: server.password } });
    const starts = (version, ...more) => java('start', `${kind}${version}`, server.url(database), ...settings, ...more);
    const script = release => path.join(home, `${release}.sql`);

    if (!step('schema of 1', await hibernate(1))) { return told; }
    await server.sql('postgres', `create database ${database}`); if (schema !== 'public') { await server.sql(database, `create schema ${schema}`); }
    const baseline = step('mig baseline', await mig('baseline', '1.0.0', '--no-llm'));
    if (!step('mig compile', await mig('compile', '--output', script('1.0.0')))) { return told; }
    if (!step('install 1.0.0', await runner('migrate', script('1.0.0'), '--install', '--yes'))) { return told; }
    if (!step('application 1 starts and writes', await starts(1))) { return told; }
    if (!baseline) {
        // The way round: a dump of the database that the application of 1.0.0 has worked with.
        const dump = await run('podman', ['exec', server.box, 'pg_dump', '-U', 'postgres', '--inserts', '--no-owner', database]);
        fs.mkdirSync(path.join(home, 'baselines/1.0.0'), { recursive: true }); fs.writeFileSync(path.join(home, 'baselines/1.0.0/1.0.0.sql'), dump.out);
    }
    if (!step('mig test of 1', await mig('test'))) {
        if (baseline) { return told; }
        // To see the rest too: a dump writes "in (…)" in another form than an install has it. Back to the words of schema/.
        const file = path.join(home, 'baselines/1.0.0/1.0.0.sql');
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\(\((\w+)\)::text = ANY \(\(ARRAY\[(.*?)\]\)::text\[\]\)\)/g, (_, column, list) => `(${column} in (${list.replaceAll('::character varying', '')}))`));
        if (!step('mig test of 1, the dump corrected by hand', await mig('test'))) { return told; }
    }
    if (process.env.HA) { step('mig ha enable', await mig('ha', 'enable', '--name', 'bookshop', '--yes')); }
    if (!step('mig release 1.0.0', await mig('release', '1.0.0', ...(process.env.HA ? ['--ha-relevant'] : [])))) { return told; }
    if (process.env.HA) {
        if (!step('mig ha-baseline', await mig('ha-baseline', '1.0.0'))) { return told; }
        // The database of a customer is at the release as it was made, which is the one with phases.
        await mig('compile', '--output', script('1.0.0')); await server.sql('postgres', `drop database ${database}`); await server.sql('postgres', `create database ${database}`); if (schema !== 'public') { await server.sql(database, `create schema ${schema}`); }
        if (!step('install 1.0.0 as released', await runner('migrate', script('1.0.0'), '--install', '--yes')) || !step('application 1 writes', await starts(1))) { return told; }
    }

    if (!step('schema of 2', await hibernate(2))) { return told; }
    const made = await mig('make', '--no-llm', '--batch');
    if (!step('mig make', made, made.code === 0 || /every todo is resolved/.test(made.out))) { return told; }
    const files = fs.readdirSync(path.join(home, 'migrations')).map(name => path.join(home, 'migrations', name));
    const todos = files.flatMap(file => fs.readFileSync(file, 'utf8').split('\n').filter(line => /^\s*(todo:|.*\?$)/.test(line)).map(line => line.trim()));
    for (const file of files) { let text = fs.readFileSync(file, 'utf8'); for (const [from, to] of ANSWERS[kind] ?? []) { text = text.replaceAll(new RegExp(from, 'gm'), to); }
        text = text.replace(/^ *todo: .*\n/gm, ''); fs.writeFileSync(file, text); }
    if (todos.length > 0) { step(`todo: ${todos.length}`, { code: 0, out: todos.join('\n') }); }
    // What the proof of a rolling upgrade says is done as it says it: "add phase: finish to it", part after part.
    let proof = await mig('test'), late = [];
    for (let i = 0; i < 12 && proof.code !== 0; i++) {
        const part = /, part ([\w-]+): an application of the release/.exec(proof.out)?.[1]; if (part === undefined || late.includes(part)) { break; }
        late.push(part); for (const file of files) { fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(`  - ${part}:\n`, `  - ${part}:\n      phase: finish\n`)); }
        // Inside a snippet the parts of start stand first: a developer moves them, as the next message asks.
        for (const file of files) {
            const [, head, body, tail] = /^([\s\S]*?\nparts:\n)([\s\S]*?)(\ntestdata:[\s\S]*|$)/.exec(fs.readFileSync(file, 'utf8')) ?? []; if (body === undefined) { continue; }
            const parts = body.split(/\n(?=  - )/).map(one => one.trimEnd()), last = parts.filter(one => /^      phase: finish$/m.test(one));
            fs.writeFileSync(file, `${head}${[...parts.filter(one => !last.includes(one)), ...last].join('\n\n')}\n${tail}`);
        }
        proof = await mig('test');
    }
    if (late.length > 0) { told.push([`phase: finish added at ${late.length}`, true, '']); }
    if (!step('mig test of 2', proof)) { return told; }
    step('mig make again finds nothing', await mig('make', '--no-llm', '--batch'), fs.readdirSync(path.join(home, 'migrations')).length === files.length);
    if (!step('mig release 1.1.0', await mig('release', '1.1.0', ...(process.env.HA ? ['--ha-relevant'] : [])))) { return told; }
    await mig('compile', '--output', script('1.1.0'));
    if (process.env.HA) {
        // An instance of 1.0.0 runs from before the phase start until behind the first writes of 1.1.0.
        const running = starts(1, 'rows=300', 'pause=60'); await new Promise(resolve => setTimeout(resolve, 5000));
        const started = await runner('start', script('1.1.0'), '--yes'), beside = started.code === 0 ? await starts(2, 'rows=150', 'pause=20') : started;
        step('1 runs through start', await running); if (!step('start', started)) { return told; } step('2 works beside it', beside);
        step('a new instance of 1 after start', await starts(1));
        if (!step('finish', await runner('finish', script('1.1.0'), '--yes'))) { return told; }
    } else if (!step('upgrade to 1.1.0', await runner('migrate', script('1.1.0'), '--yes'))) { return told; }
    // The same release on a new database: what the upgrade has not brought. Casts and rows apart, which catalog() does not know.
    const fresh = `${database}_fresh`, more = async name => JSON.stringify([await server.sql(name, "select string_agg(castsource::regtype || ' as ' || casttarget::regtype, ', ' order by 1) from pg_cast where oid > 16384"),
        await server.sql(name, `select string_agg(format('%s: %s', c.relname, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %s', c.oid::regclass), false, true, '')))[1]), ', ' order by c.relname) from pg_class c where c.relkind = 'r' and c.relnamespace = '${schema}'::regnamespace and c.relname ~ 'sequences'`)]);
    await server.sql('postgres', `create database ${fresh}`); if (schema !== 'public') { await server.sql(fresh, `create schema ${schema}`); }
    const install = await run(process.env.RUNNER, ['migrate', '--install', '--yes', '--url', server.url(fresh), '--user', 'postgres', ...(schema === 'public' ? [] : ['--schema', schema]), script('1.1.0')], { env: { MIGACE_PASSWORD: server.password } });
    const [has, wants] = [await catalog(server, database), await catalog(server, fresh)].map(each => JSON.stringify(each)), [hasMore, wantsMore] = [await more(database), await more(fresh)];
    step('the same as a fresh install', { code: install.code, out: install.code === 0 ? `differ: upgraded ${hasMore}, fresh ${wantsMore}${has === wants ? '' : ', and the catalog'}` : install.out }, install.code === 0 && has === wants && hasMore === wantsMore);
    step('application 2 starts and writes', await starts(2));
    const again = await runner('migrate', script('1.1.0'), '--yes', '--always'); step('a second run has nothing to do', again, again.code === 0 && /Nothing to do|already/.test(again.out));
    return told;
}

await server.up();
try {
    for (const kind of kinds) {
        const told = await play(kind), wrong = told.filter(([, right]) => !right);
        if (wrong.length > 0) { bad++; }
        console.log(`${wrong.length === 0 ? 'ok    ' : 'BROKEN'} ${kind}: ${told.map(([name, right]) => right ? name : `${name.toUpperCase()}`).join(', ')}`);
        for (const [name, , out] of told.filter(([name, right]) => !right || name.startsWith('todo'))) { console.log(words(out).filter(line => name.startsWith('todo') || /error|exception|refused|cannot|✗|not proven|FAILED|differ|missing|only in|\bno\b/i.test(line)).slice(0, 7).map(line => `         ${name}: ${line.trim().slice(0, 420)}`).join('\n')); }
    }
} finally { await server.down(); if (!process.env.KEEP) { fs.rmSync(FOLDER, { recursive: true, force: true }); } }
console.log(`${kinds.length} kinds, ${bad} broken`); process.exitCode = bad > 0 ? 1 : 0;
