// year.mjs — one change that a Hibernate project makes in a year, from the entity classes to two running versions of the application.
//
//   CP=<class path with Hibernate and the driver of PostgreSQL> RUNNER=<migace-runner> node year.mjs [word of a name …]
//   SPOIL=<SQL, run behind the upgrade: to see that the tool notices>
//   POSTGRESQL=18   WAY=plain|rolling (both without it)   SHOW=1 (what the commands say)   KEEP=<folder of the projects>   RESULTS=<file, one line of JSON for each play>
//   EXPORT=<folder: each change as one file, with both schemas, the todos, the answered snippets and the outcome; the README of tests/field/right-changes says how to read it>
//
// Every folder of year/ is a change: Before.java and After.java, and change.json with what the developer answers and what is the same
// under another name (README.md of year/ has its keys). Hibernate writes both schemas; the baseline and the release 1.0.0 come from
// the first; mig make, the answers, mig test and the release 1.1.0 follow. Then App.java is the application of each release:
//   plain    1.0.0 writes, goes, the database is upgraded, 1.1.0 reads what was written, writes and starts once more
//   rolling  1.0.0 writes the whole time; start; 1.1.0 writes beside it; 1.0.0 starts once more; each reads what the other wrote;
//            1.0.0 goes; finish while 1.1.0 writes; 1.1.0 reads everything
// At the end the schema is compared with a fresh install of 1.1.0, and a second run has nothing to do.
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { MORE } from '../odd/catalog-more.mjs';
import { Server, catalog, run } from '../search/play.mjs';

const HERE = import.meta.dirname, MIG = process.env.MIG ?? path.resolve(HERE, '../../../cli/bin/mig.mjs'), YEAR = path.join(HERE, 'year');
const FOLDER = process.env.KEEP ?? fs.mkdtempSync(path.join(os.tmpdir(), 'year-'));
const wanted = process.argv.slice(2), changes = fs.readdirSync(YEAR).filter(name => fs.existsSync(path.join(YEAR, name, 'Before.java')) && (wanted.length === 0 || wanted.some(word => name.includes(word)))).sort();
const ways = process.env.WAY ? [process.env.WAY] : ['plain', 'rolling'], server = new Server(Number(process.env.POSTGRESQL ?? 18), `year-${process.pid}`);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms)), ROWS = process.env.ROWS ?? '600';
const JAVA = ['-Xmx256m', '-XX:TieredStopAtLevel=1', `-Duser.timezone=${process.env.ZONE ?? 'Europe/Berlin'}`, '-Dfile.encoding=UTF-8'];

/** A running instance of one version. Its lines go into `log`; ask() gives the answer to one command. */
class Application {
    constructor(who, classes, kind, database, role, settings, env, cp) {
        Object.assign(this, { who, log: [], errors: [], waiting: [] });
        this.child = spawn('java', [...JAVA, '-cp', `${classes}:${cp}`, 'App', 'work', kind, `${server.url(database)}?autosave=conservative`, String(role), ...settings], { env: { ...process.env, MIGACE_PASSWORD: server.password, ...env } });
        let rest = ''; this.noise = '';
        this.child.stdout.setEncoding('utf8'); this.child.stderr.on('data', data => { this.noise += data; });
        this.child.stdout.on('data', data => { rest += data; const lines = rest.split('\n'); rest = lines.pop(); for (const line of lines) { this.#line(line); } });
        this.child.on('close', () => { for (const each of this.waiting.splice(0)) { each(`failed: the program ended. ${this.noise.slice(-400)}`); } });
        this.opened = this.#answer();
    }
    #answer() { return new Promise(resolve => this.waiting.push(resolve)); }
    #line(line) {
        if (/^(done|failed) /.test(line)) { this.waiting.shift()?.(line); return; }
        if (!line.startsWith('{')) { return; } const one = JSON.parse(line); one.who = this.who;
        if (one.op === 'error') { one.phase = this.phase; this.errors.push(one); } else { this.log.push(one); }
    }
    ask(command) { const answer = this.#answer(); this.child.stdin.write(`${command}\n`); return answer; }
    /** The rows that it sees now. */
    async read() { const from = this.log.length, said = await this.ask('read'); return { said, rows: this.log.splice(from).filter(each => each.op === 'read') }; }
    end() { if (this.child.exitCode === null) { this.child.kill(); } }
}

/** The copy that the todo of mig make proposes, where it says: in a part before this one; with rolling upgrades once more in the phase finish. */
function copied(text, change, rolling, count) {
    const [, head, body, tail] = /^([\s\S]*?\nparts:\n)([\s\S]*?)(\ntestdata:[\s\S]*|$)/.exec(text) ?? []; if (body === undefined || change.copies === 'none') { return text; }
    const parts = []; let n = 0;
    for (const part of body.split(/\n(?=  - )/).map(one => one.trimEnd())) {
        const todo = /^ *todo: (Copy the (?:rows|links) first.*)$/m.exec(part)?.[1], slug = /^  - ([\w-]+):/.exec(part)?.[1], own = change.copies?.[slug];
        if (own === undefined && (todo === undefined || change.copies !== undefined)) { parts.push(part); continue; }
        // One statement for two columns stands in two todos; the developer writes it once.
        const said = (own ?? [...todo.matchAll(/"((?:insert|update) [^"]*)"/g)].map(each => each[1])).filter(each => !parts.some(one => one.endsWith(each))), block = (name, sql, phase) => `  - ${name}:\n${phase}      doc: Copies the values before they go.\n      native:\n        postgresql: |\n          ${sql}`;
        for (const sql of said) { count(); parts.push(block(`copy-${++n}`, sql, '')); }
        if (rolling && !change.onceOnly) {
            for (const sql of said) {
                const into = /^insert into (\S+) \(([^)]*)\)/.exec(sql), names = into?.[2].split(',').map(one => one.trim());
                parts.push(block(`copy-${++n}-again`, into === null || /on conflict/.test(sql) ? sql : `${sql} on conflict (${names[0]}) do ${names.length > 1 ? `update set ${names.slice(1).map(one => `${one} = excluded.${one}`).join(', ')}` : 'nothing'}`, '      phase: finish\n'));
            }
            parts.push(part.replace(/^(  - [\w-]+:)/, '$1\n      phase: finish'));
        } else { parts.push(part); }
    }
    const late = parts.filter(one => /^      phase: finish$/m.test(one)), again = late.filter(one => /^  - copy-\d+-again:/.test(one)), last = [...again, ...late.filter(one => !again.includes(one))]; return `${head}${[...parts.filter(one => !last.includes(one)), ...last].join('\n\n')}\n${tail}`;
}

/** The files of a folder by their names. */
const textsOf = folder => Object.fromEntries((fs.existsSync(folder) ? fs.readdirSync(folder, { withFileTypes: true }) : []).filter(each => each.isFile()).map(each => each.name).sort().map(each => [each, fs.readFileSync(path.join(folder, each), 'utf8')]));
/** One change as data, for a test that needs no Hibernate. Both ways of it go into one file. */
function exported(name, way, record) {
    const file = path.join(process.env.EXPORT, `${name}.json`), home = path.join(FOLDER, `${name}-${way}`), change = fs.existsSync(path.join(YEAR, name, 'change.json')) ? JSON.parse(fs.readFileSync(path.join(YEAR, name, 'change.json'), 'utf8')) : {};
    const verdicts = JSON.parse(fs.readFileSync(path.join(YEAR, 'verdicts.json'), 'utf8')), verdict = verdicts[way].find(([pattern]) => new RegExp(`^(?:${pattern})$`).test(name)), wrong = record.steps.filter(each => !each.right);
    const proof = record.steps.find(each => each.what === 'mig test of 1.1.0'), all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { change: name, doc: change.doc ?? '' };
    Object.assign(all, { settings: change.yaml, baselineRows: change.rows, before: textsOf(path.join(home, 'schema-before')), after: textsOf(path.join(home, 'schema')) });
    // A name of a file and a uid are new in every run, so the snippets are a list, without them.
    const snippets = folder => Object.entries(textsOf(path.join(home, folder))).filter(([each]) => each.endsWith('.yaml')).map(([, text]) => text.replace(/^#.*\n/gm, '').replace(/^uid: .*\n/m, '').trim());
    all[way] = { outcome: verdict?.[1] ?? 'right', note: verdict?.[2], todos: record.todos, parts: record.parts, answered: snippets('migrations'), proof: proof === undefined ? 'not reached' : proof.right ? 'proven' : 'refused', says: proof?.right === false ? proof.out.split('\n').filter(line => /✗|error:|ERROR/.test(line)).map(line => line.trim().slice(0, 300)).slice(0, 4) : undefined, broken: wrong.length > 0 ? wrong.map(each => each.what) : undefined };
    fs.mkdirSync(process.env.EXPORT, { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
}

/** What the developer does with the snippets of mig make. Gives the number of places that were touched by hand. */
function answer(files, change, rolling) {
    let touched = 0;
    for (const file of files) {
        let text = fs.readFileSync(file, 'utf8'); const before = text;
        for (const [from, to] of [...change.edits ?? [], ...(rolling ? change.editsRolling ?? [] : change.editsPlain ?? [])]) { const next = text.replace(new RegExp(from, 'gm'), to); if (next !== text) { touched++; text = next; } }
        // update t set c = ? where c is null
        text = text.replace(/update ("?[\w ]+"?) set ("?[\w ]+"?) = \?/g, (all, table, column) => { const value = change.values?.[`${table}.${column}`.replaceAll('"', '')]; if (value === undefined) { return all; } touched++; return `update ${table} set ${column} = ${value}`; });
        text = copied(text, change, rolling, () => touched++);
        if (rolling) {
            // The first table of "Zero-downtime changes": a new mandatory column comes with a default, which goes in the phase finish; an old
            // column becomes mandatory in the phase finish, after the rows that the version before has written meanwhile are filled.
            const [, head, body, tail] = /^([\s\S]*?\nparts:\n)([\s\S]*?)(\ntestdata:[\s\S]*|$)/.exec(text) ?? [];
            if (body !== undefined) {
                let parts = body.split(/\n(?=  - )/).map(one => one.trimEnd()); const late = [];
                for (const rule of parts.filter(one => /column-set-not-null:/.test(one))) {
                    const [, table, column] = /column-set-not-null: \{ table: ("?[\w ]+"?), column: ("?[\w ]+"?) \}/.exec(rule) ?? []; if (column === undefined) { continue; }
                    const fill = parts.find(one => one.includes(`update ${table} set ${column} = `)), added = parts.find(one => !/column-rename:/.test(one) && one.includes(`alter table ${table} add column ${column} `)), value = fill === undefined ? undefined : /set .*? = ([\s\S]*?) where .* is null/.exec(fill)?.[1];
                    if (value === undefined || value === '?') { continue; } touched++;
                    if (added !== undefined) { const at = parts.indexOf(added); parts[at] = `${added} default ${value} not null`; parts = parts.filter(one => one !== fill && one !== rule); late.push(`  - ${/^  - ([\w-]+)-add-column/.exec(added)?.[1] ?? 'x'}-drop-default-${column.replaceAll(/\W+/g, '-').toLowerCase().replaceAll('_', '-').replace(/^-|-$/g, '')}:\n      phase: finish\n      doc: The version before is gone, and the default with it.\n      do: alter table ${table} alter column ${column} drop default`); }
                    else { parts = parts.filter(one => one !== rule); late.push(fill.replace(/^  - ([\w-]+):/, '  - $1-again:\n      phase: finish'), rule.replace(/^(  - [\w-]+:)/, '$1\n      phase: finish')); }
                }
                text = `${head}${[...parts, ...late].join('\n\n')}\n${tail}`;
            }
        }
        text = text.replace(/^ *todo: .*\n/gm, () => ''); if (text !== before) { fs.writeFileSync(file, text); }
    }
    return touched;
}
const finishAt = (files, part) => {
    for (const file of files) {
        const [, head, body, tail] = /^([\s\S]*?\nparts:\n)([\s\S]*?)(\ntestdata:[\s\S]*|$)/.exec(fs.readFileSync(file, 'utf8')) ?? []; if (body === undefined || !body.includes(`  - ${part}:\n`)) { continue; }
        const parts = body.replace(`  - ${part}:\n`, `  - ${part}:\n      phase: finish\n`).split(/\n(?=  - )/).map(one => one.trimEnd()), last = parts.filter(one => /^      phase: finish$/m.test(one));
        fs.writeFileSync(file, `${head}${[...parts.filter(one => !last.includes(one)), ...last].join('\n\n')}\n${tail}`);
    }
};

/** What `reader` has to see, from what both have written: one value for each field of each row. */
function expected(log, change, reader) {
    const rows = new Map(), same = change.same ?? {}, other = Object.fromEntries(Object.entries(same).map(([from, to]) => [to, from]));
    const names = (who, entity, field) => { if (who === reader) { return [entity, field]; } const map = reader === 'new' ? same : other, to = map[`${entity}.${field}`]; if (to !== undefined) { return to.split(/\.(.*)/s); } return [map[entity] ?? entity, field]; };
    const turn = (who, entity, field, value) => { const code = who === reader ? undefined : (reader === 'new' ? change.expect : change.back)?.[`${entity}.${field}`]; return code === undefined || value === null && !code.includes('??') ? value : new Function('v', `return ${code}`)(value); };
    for (const each of [...log].sort((a, b) => a.t - b.t)) {
        const key = `${names(each.who, each.e, '')[0]}#${each.id}`;
        if (each.op === 'delete') { rows.set(key, 'deleted'); continue; }
        const row = rows.get(key) ?? {}; if (row === 'deleted') { continue; }
        for (const [field, value] of Object.entries(each.v)) { const [entity, name] = names(each.who, each.e, field); row[name] = { value: turn(each.who, entity, name, value), who: each.who, written: value }; }
        rows.set(key, row);
    }
    return rows;
}
const number = text => text !== null && /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : undefined;
/** A collection without elements is saved as nothing and read as an empty one. */
const alike = (a, b) => a === b || (a ?? '[]') === '[]' && (b ?? '[]') === '[]' || number(a ?? null) !== undefined && number(a) === number(b ?? null);
/** The values that are not where the reader looks, one line for each field with the first example. */
function compare(log, change, reader, read) {
    const rows = expected(log, change, reader), seen = new Map(read.map(each => [`${each.e}#${each.id}`, each.v])), wrong = new Map(); let values = 0;
    const note = (what, example) => { const at = wrong.get(what) ?? { n: 0, example }; at.n++; wrong.set(what, at); };
    for (const [key, row] of rows) {
        const now = seen.get(key), entity = key.split('#')[0];
        if (row === 'deleted') { if (now !== undefined) { note(`${entity}: a deleted row is there`, key); } continue; }
        if (now === undefined) { note(`${entity}: a row is missing`, key); continue; }
        for (const [field, { value, who, written }] of Object.entries(row)) { if (!(field in now)) { continue; } values++; if (!alike(value, now[field])) { note(`${entity}.${field}, written by the ${who} version`, `${JSON.stringify(written)} is read as ${JSON.stringify(now[field])}`); } }
    }
    return { values, wrong: [...wrong].map(([what, { n, example }]) => `${what}: ${n} times, such as ${example}`) };
}
const errorsOf = application => { const by = new Map(); for (const each of application.errors) { const text = `${each.phase ? `${each.phase}: ` : ''}${each.what}: ${each.error.replaceAll(/=\([^)]*\)/g, '=(…)').replaceAll(/\b\d{3,}\b/g, 'N').replace(/ \[(insert|update|delete|select)[\s\S]*/, '').slice(0, 330)}`; by.set(text, (by.get(text) ?? 0) + 1); } return [...by].map(([text, n]) => `${n} times ${text}`); };

async function play(name, way, index) {
    const from = path.join(YEAR, name), home = path.join(FOLDER, `${name}-${way}`), rolling = way === 'rolling', told = [], change = JSON.parse(fs.existsSync(path.join(from, 'change.json')) ? fs.readFileSync(path.join(from, 'change.json'), 'utf8') : '{}');
    const record = { change: name, way, postgresql: server.version, steps: told, todos: [], parts: [], byHand: 0, finish: 0, compared: 0 }, step = (what, answer, right = answer.code === 0) => { told.push({ what, right, out: right ? undefined : answer.out }); return right; };
    fs.rmSync(home, { recursive: true, force: true }); for (const folder of ['schema', 'migrations', 'classes/before', 'classes/after']) { fs.mkdirSync(path.join(home, folder), { recursive: true }); }
    fs.writeFileSync(path.join(home, 'migace.yaml'), `dialects: [postgresql]\n${change.yaml ?? ''}`);
    const cp = { before: change.hibernateBefore ? process.env[change.hibernateBefore] : process.env.CP, after: process.env.CP }, settings = { before: [...change.settings ?? [], ...change.settingsBefore ?? []], after: [...change.settings ?? [], ...change.settingsAfter ?? []] }, env = change.noedge ? { NOEDGE: '1' } : {};
    for (const [side, file] of [['before', 'Before.java'], ['after', 'After.java']]) { const built = await run('javac', ['-nowarn', '-parameters', '-cp', cp[side], '-d', path.join(home, 'classes', side), path.join(HERE, 'App.java'), path.join(from, file)]); if (!step(`javac ${file}`, built)) { return record; } }
    const mig = async (...args) => { const said = await run('env', ['-C', home, process.execPath, MIG, ...args]); if (process.env.SHOW) { console.log(`$ mig ${args.join(' ')}\n${said.out}`); } return said; };
    const hibernate = side => run('java', [...JAVA, '-cp', `${path.join(home, 'classes', side)}:${cp[side]}`, 'App', 'write', side === 'before' ? 'Before' : 'After', path.join(home, 'schema/101-generated.sql'), ...settings[side]]);
    const script = release => path.join(home, `${release}.sql`), runner = (command, file, database, ...args) => run(process.env.RUNNER, [command, ...args, '--url', server.url(database), '--user', 'postgres', file], { env: { MIGACE_PASSWORD: server.password } });
    const extra = side => { for (const [file, text] of Object.entries(change[side] ?? {})) { fs.writeFileSync(path.join(home, 'schema', file), text); } };

    if (!step('Hibernate writes the schema of 1.0.0', await hibernate('before'))) { return record; } extra('schemaBefore');
    // The rows of the baseline that the developer gives, where a made-up one stands in the way of the change.
    if (change.rows) { fs.writeFileSync(path.join(home, 'rows.yaml'), `testdata:\n${change.rows}\n`); }
    const baseline = await mig('baseline', '1.0.0', '--no-llm', ...(change.rows ? ['--rows', 'rows.yaml'] : [])); if (!step('mig baseline', baseline)) { return record; }
    if (/rows could not be made/.test(baseline.out)) { record.baseline = baseline.out.split('\n').filter(line => /^ {2}\w/.test(line)).map(line => line.trim()); }
    if (!step('mig test of 1.0.0', await mig('test'))) { return record; }
    if (rolling && !step('mig ha enable', await mig('ha', 'enable', '--name', 'bookshop', '--yes'))) { return record; }
    if (!step('mig release 1.0.0', await mig('release', '1.0.0', ...(rolling ? ['--ha-relevant'] : [])))) { return record; }
    if (rolling && !step('mig ha-baseline', await mig('ha-baseline', '1.0.0'))) { return record; }
    if (!step('mig compile of 1.0.0', await mig('compile', '--output', script('1.0.0')))) { return record; }

    fs.cpSync(path.join(home, 'schema'), path.join(home, 'schema-before'), { recursive: true });
    if (!step('Hibernate writes the schema of 1.1.0', await hibernate('after'))) { return record; } extra('schemaAfter');
    const files = () => fs.readdirSync(path.join(home, 'migrations')).filter(each => each.endsWith('.yaml')).map(each => path.join(home, 'migrations', each));
    const made = await mig('make', '--no-llm', '--batch'); if (!step('mig make', made, files().length > 0 || /Nothing to generate/.test(made.out))) { return record; }
    record.todos = files().flatMap(file => fs.readFileSync(file, 'utf8').split('\n').filter(line => /^\s*todo:/.test(line)).map(line => line.trim().slice(6)));
    record.parts = files().flatMap(file => [...fs.readFileSync(file, 'utf8').matchAll(/^  - ([\w-]+):$/gm)].map(each => each[1]));
    fs.cpSync(path.join(home, 'migrations'), path.join(home, 'as-made'), { recursive: true });
    record.byHand = answer(files(), change, rolling);
    let proof = await mig('test'); const late = [];
    for (let i = 0; rolling && i < 15 && proof.code !== 0; i++) {
        const part = /, part ([\w-]+): an application of the release/.exec(proof.out)?.[1]; if (part === undefined || late.includes(part)) { break; }
        late.push(part); finishAt(files(), part); proof = await mig('test');
    }
    record.finish = late.length; record.proof = proof.out.split('\n').filter(line => /warning|note:/i.test(line)).map(line => line.trim()).filter(line => !/uid|npm|PostgreSQL 1\d/.test(line)).slice(0, 6);
    if (!step('mig test of 1.1.0', proof)) { return record; }
    const before = files().length; step('mig make again finds nothing', await mig('make', '--no-llm', '--batch'), files().length === before);
    if (!step('mig release 1.1.0', await mig('release', '1.1.0', ...(rolling ? ['--ha-relevant'] : [])))) { return record; }
    if (!step('mig compile of 1.1.0', await mig('compile', '--output', script('1.1.0')))) { return record; }

    const database = `y${index}_${way}`, fresh = `${database}_fresh`; for (const each of [database, fresh]) { await server.sql('postgres', `create database ${each}`); if (change.prepare) { await server.sql(each, change.prepare); } }
    if (!step('install of 1.0.0', await runner('migrate', script('1.0.0'), database, '--install', '--yes'))) { return record; }
    const start = (who, side, role) => new Application(who, path.join(home, 'classes', side), side === 'before' ? 'Before' : 'After', database, role, settings[side], env, cp[side]);
    const old = start('old', 'before', 0); let young; const log = () => [...old.log, ...young?.log ?? []];
    const said = (what, text, from) => step(what, { out: `${text}${from ? ` ${from.noise.split('\n').filter(line => /ERROR|Caused|Schema/.test(line)).slice(0, 3).join(' ')}` : ''}` }, text.startsWith('done'));
    const look = (what, reader, answer) => { if (!said(`${what}: it reads`, answer.said)) { return; } const found = compare(log(), change, reader, answer.rows); record.compared += found.values; step(what, { out: found.wrong.join('\n') }, found.wrong.length === 0); };
    const quiet = (what, application) => { const found = errorsOf(application); application.errors.length = 0; step(what, { out: found.join('\n') }, found.length === 0); };
    try {
        if (!said('the version before starts', await old.opened, old)) { return record; }
        said('the version before writes for a year', await old.ask(`seed ${ROWS}`)); await old.ask('burst 20'); quiet('the version before works', old);
        if (rolling) {
            old.phase = 'during start'; await old.ask('run'); await wait(400);
            const started = await runner('start', script('1.1.0'), database, '--yes');
            if (!step('start', started)) { await old.ask('stop'); return record; }
            old.phase = 'after start'; young = start('new', 'after', 1);
            if (!said('the new version starts after start', await young.opened, young)) { await old.ask('stop'); quiet('the version before works on', old); return record; }
            young.phase = 'beside the version before'; await young.ask('run'); await wait(1500); await old.ask('stop');
            said('the version before starts again after start', await old.ask('restart')); await old.ask('burst 15'); await young.ask('stop');
            look('the new version reads what both wrote', 'new', await young.read()); look('the version before reads what both wrote', 'old', await old.read());
            await old.ask('burst 15'); await young.ask('burst 5'); quiet('the version before works on', old); quiet('the new version works', young);
            await old.ask('quit'); young.phase = 'during finish'; await young.ask('run'); await wait(200);
            const finished = await runner('finish', script('1.1.0'), database, '--yes'); if (!step('finish', finished)) { await young.ask('stop'); return record; }
            young.phase = 'after finish'; await wait(200); await young.ask('stop');
        } else {
            await old.ask('quit'); if (!step('the upgrade', await runner('migrate', script('1.1.0'), database, '--yes'))) { return record; }
            young = start('new', 'after', 1); if (!said('the new version starts', await young.opened, young)) { return record; }
            look('the new version reads what the one before wrote', 'new', await young.read()); await young.ask('burst 30');
        }
        if (process.env.SPOIL) { await server.sql(database, process.env.SPOIL); }
        said('the new version starts again', await young.ask('restart')); await young.ask('burst 10'); quiet('the new version works', young); look('the new version reads everything', 'new', await young.read()); await young.ask('quit');
    } finally { old.end(); young?.end(); }
    const install = await runner('migrate', script('1.1.0'), fresh, '--install', '--yes'); if (!step('fresh install of 1.1.0', install)) { return record; }
    const casts = "select 'cast '||castsource::regtype||' as '||casttarget::regtype from pg_cast where oid > 16384 order by 1", states = [];
    for (const each of [database, fresh]) { states.push([...await catalog(server, each), ...(await server.sql(each, MORE)).split('\n'), ...(await server.sql(each, casts)).split('\n')].filter(line => line !== '')); }
    step('the schema of a fresh install', { out: [...states[1].filter(line => !states[0].includes(line)).map(line => `missing: ${line}`), ...states[0].filter(line => !states[1].includes(line)).map(line => `extra: ${line}`)].join('\n') }, JSON.stringify(states[0]) === JSON.stringify(states[1]));
    const again = await runner('migrate', script('1.1.0'), database, '--yes', '--always'); step('a second run has nothing to do', again, again.code === 0 && /Nothing to do|already|up to date/i.test(again.out));
    for (const each of [database, fresh]) { await server.sql('postgres', `drop database ${each} with (force)`); }
    return record;
}

await server.up(); let bad = 0, n = 0; const begun = Date.now();
try {
    for (const [i, name] of changes.entries()) {
        for (const way of ways) {
            const change = path.join(YEAR, name, 'change.json'); if (fs.existsSync(change) && JSON.parse(fs.readFileSync(change, 'utf8')).only?.includes(way) === false) { continue; }
            let record; try { record = await play(name, way, i); } catch (error) { record = { change: name, way, todos: [], parts: [], steps: [{ what: 'the tool', right: false, out: String(error.stack) }] }; }
            n++; const wrong = record.steps.filter(each => !each.right); if (wrong.length > 0) { bad++; }
            console.log(`${wrong.length === 0 ? 'ok    ' : 'BROKEN'} ${name}, ${way}: ${record.parts.length} parts, ${record.todos.length} todo, ${record.byHand} by hand, ${record.finish} moved to finish, ${record.compared} values${wrong.length > 0 ? `; ${wrong.map(each => each.what).join('; ')}` : ''}`);
            for (const each of record.baseline ?? []) { console.log(`         no row in the baseline: ${each}`); }
            if (wrong.length > 0) { for (const each of record.todos) { console.log(`         todo: ${each.slice(0, 220)}`); } }
            for (const each of wrong) { const lines = (each.out ?? '').split('\n').filter(line => line.trim() !== '' && !/^\s+at |warning: .*(uid|npm)/.test(line)), hits = lines.filter(line => /error|exception|times|✗|refused|FAILED|cannot|\?|missing|extra|failed|differ|no longer|not /i.test(line)); for (const line of (hits.length > 0 ? hits : lines.slice(-6)).slice(0, 8)) { console.log(`         ${each.what}: ${line.trim().slice(0, 460)}`); } }
            if (process.env.EXPORT) { exported(name, way, record); }
            if (!process.env.KEEP) { fs.rmSync(path.join(FOLDER, `${name}-${way}`), { recursive: true, force: true }); }
            if (process.env.RESULTS) { fs.appendFileSync(process.env.RESULTS, `${JSON.stringify(record)}\n`); }
        }
    }
} finally { await server.down(); if (!process.env.KEEP) { fs.rmSync(FOLDER, { recursive: true, force: true }); } }
console.log(`${n} plays, ${bad} broken, PostgreSQL ${server.version}, ${Math.round((Date.now() - begun) / 1000)} s`); process.exitCode = bad > 0 ? 1 : 0;
