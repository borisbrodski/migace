#!/usr/bin/env node
// build-tree.mjs — the tree of releases of T7: a bookshop in a git repository of its own, with the lines 1.x, 2.x and 3.x.
//
//   MIG=<mig.mjs> [STORY=./story-2.mjs] node build-tree.mjs <folder>      makes <folder>/project (git) and <folder>/releases/<version>/ (what a host gets)
//
// What a team does is in LINES below, in the order in which it happens: a commit edits schema/ and lets "mig make" write
// the snippets, or writes one by hand; a merge brings the lower line into the higher; a release is proven, recorded and
// compiled. Nothing is repaired in silence: what the author has to do by hand is counted and said at the end.
// It needs no server. Everything that "mig" says is in <folder>/log/.
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ROOT = path.resolve(process.argv[2] ?? (console.error('build-tree.mjs <folder>'), process.exit(2)));
// The tool that makes the releases: of the product that is tested, which is seldom the build that lies in this repository.
const MIG = process.env.MIG ?? (console.error('build-tree.mjs needs MIG, the mig.mjs of the product to test'), process.exit(2));
const P = path.join(ROOT, 'project'), OUT = path.join(ROOT, 'releases'), LOG = path.join(ROOT, 'log');
if (fs.existsSync(P)) { console.error(`${P} exists. Take another folder.`); process.exit(2); }
for (const folder of [P, OUT, LOG]) { fs.mkdirSync(folder, { recursive: true }); }

const TABLES = 'schema/101-generated.sql', INDEXES = 'schema/102-indexes.sql', VIEWS = 'schema/110-views.sql', FUNCTIONS = 'schema/120-functions.sql';
const said = [], notes = [];
let number = 0;
const git = (...args) => execFileSync('git', ['-c', 'user.name=Tree', '-c', 'user.email=tree@example.org', '-c', 'merge.renames=false', ...args], { cwd: P, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
function mig(args, { fails = false } = {}) {
    const begun = Date.now(), result = spawnSync(process.execPath, [MIG, ...args], { cwd: P, encoding: 'utf8' });
    const text = result.stdout + result.stderr;
    fs.writeFileSync(path.join(LOG, `${String(++number).padStart(3, '0')}-${args.slice(0, 2).join('-').replace(/[^\w.-]/g, '')}.log`), `$ mig ${args.join(' ')}\n${text}\nexit ${result.status} after ${Date.now() - begun} ms\n`);
    if (result.status !== 0 && !fails) { console.error(text.slice(-5000)); throw new Error(`mig ${args.join(' ')} ended with ${result.status}, on ${git('branch', '--show-current')}`); }
    return { code: result.status, text };
}
const read = file => fs.readFileSync(path.join(P, file), 'utf8');
const write = (file, text) => fs.writeFileSync(path.join(P, file), text);
const snippets = () => fs.readdirSync(path.join(P, 'migrations')).filter(each => each.endsWith('.yaml'));

/** Replaces text in a file of schema/; the text must be there once. An edit that is there already, after a merge, is left. */
function edit([file, from, to]) {
    const text = read(file);
    if (from === '') { if (!text.includes(to.trim())) { write(file, `${text.trimEnd()}\n${to}\n`); } return; }
    if (text.split(from).length !== 2) { throw new Error(`${file} has "${from}" ${text.split(from).length - 1} times on ${git('branch', '--show-current')}`); }
    write(file, text.replace(from, to));
}

/** The names get the time of the story and not of this computer: the order of the snippets is part of what is tested. */
function restamp(files, stamp) {
    const [day, minute] = stamp.split('-');
    return files.sort().map((file, i) => {
        const was = file.replace('.migql.yaml', ''), at = Number(minute.slice(0, 2)) * 60 + Number(minute.slice(2)) + i;
        const name = `${day}-${String(Math.floor(at / 60)).padStart(2, '0')}${String(at % 60).padStart(2, '0')}-${was.replace(/^\d+-\d+-/, '')}`;
        write(`migrations/${file}`, read(`migrations/${file}`).replace(`migration: ${was}`, `migration: ${name}`));
        fs.renameSync(path.join(P, 'migrations', file), path.join(P, 'migrations', `${name}.migql.yaml`));
        return `migrations/${name}.migql.yaml`;
    });
}

/** Gives the generated rows of the snippets that no release has a real reference, where a foreign key waits for finish. */
function nameRows() {
    const files = snippets().map(each => `migrations/${each}`), released = git('ls-files', 'releases').split('\n').filter(Boolean).map(read).join('\n');
    const keys = files.flatMap(file => [...read(file).matchAll(/phase: finish\n(?: {6}doc: .*\n)? {6}constraint-add-foreign-key: \{ name: \w+, table: (\w+), columns: (\w+), references: (\w+)/g)].map(each => ({ table: each[1], column: each[2], to: each[3], since: file })));
    let changed = 0;
    for (const file of files) {
        const text = read(file), at = text.indexOf('testdata:\n');
        if (at < 0 || released.includes(/^uid: (\S+)/m.exec(text)[1])) { continue; }
        const needs = new Set();
        const entries = text.slice(at + 'testdata:\n'.length).split(/(?=^ {2}- table: )/m).map(entry => {
            const table = /table: (\w+)/.exec(entry)?.[1], mine = keys.filter(key => key.table === table && !entry.includes(`${key.column}:`) && key.since <= file);
            if (!/fill: all/.test(entry) || mine.length === 0) { return entry; }
            mine.forEach(key => needs.add(key.to));
            const values = mine.map(key => `${key.column}: the_${key.to}.id`).join(', ');
            return /row: \{/.test(entry) ? entry.replace('row: { ', `row: { ${values}, `) : entry.replace('fill: all\n', `fill: all\n    row: { ${values} }\n`);
        });
        if (needs.size === 0) { continue; }
        write(file, `${text.slice(0, at)}testdata:\n${[...needs].map(each => `  - table: ${each}\n    as: the_${each}\n    fill: all\n`).join('')}${entries.join('')}`);
        notes.push(`named rows by hand in ${file}: a foreign key waits for finish`);
        changed++;
    }
    return changed;
}

/** Proves, and does what the message of a failed walk says: "add phase: finish" to the parts that it names, and to no other. */
function proven() {
    for (let round = 0; ; round++) {
        const { code, text } = mig(['test'], { fails: true });
        if (code === 0) { return text; }
        // A new column whose foreign key waits for finish: the generated row must name a row that is there, see the finding
        // 2026-12-31-new-reference-column-has-no-way-through-the-proof.md.
        const key = /✗ (\d{8}-\d{4}-[\w-]+), part [\w-]+ failed in the walk[^\n]*\n[^\n]*\n\s+ERROR: insert or update on table "(\w+)" violates foreign key/.exec(text);
        if (key && nameRows() > 0) { continue; }
        // "Inside a snippet the start parts come first": the parts of the phase finish go to the end.
        const order = /^(migrations\/\S+?):\d+:\d+: error: The part "[\w-]+" is in the phase start and stands after the part "([\w-]+)" of the phase finish/m.exec(text);
        if (order && round <= 5) {
            const [head, rest] = read(order[1]).split(/(?<=^parts:\n)/m), end = rest.search(/^\S/m), body = end < 0 ? rest : rest.slice(0, end);
            const parts = body.trimEnd().split(/\n*(?=^ {2}- )/m).filter(Boolean), waits = part => /^ {6}phase: finish$/m.test(part);
            write(order[1], `${head}${[...parts.filter(each => !waits(each)), ...parts.filter(waits)].join('\n\n')}\n\n${end < 0 ? '' : rest.slice(end)}`);
            notes.push(`the parts of the phase finish moved to the end in ${order[1]}`);
            continue;
        }
        const asked = [...text.matchAll(/✗ (\d{8}-\d{4}-[\w-]+), part ([\w-]+): an application of the release \S+ no longer works/g)].map(each => [each[1], each[2]]);
        const open = asked.filter(([snippet, part]) => !new RegExp(`- ${part}:\n {6}phase: finish`).test(read(`migrations/${snippet}.migql.yaml`)));
        if (open.length === 0 || round > 5) { console.error(text.slice(-5000)); throw new Error(`mig test fails on ${git('branch', '--show-current')} and names no part that could wait for finish`); }
        for (const [snippet, part] of new Map(open.map(each => [each.join(), each])).values()) {
            const file = `migrations/${snippet}.migql.yaml`;
            write(file, read(file).replace(`  - ${part}:\n`, `  - ${part}:\n      phase: finish\n`));
            notes.push(`the proof asked for phase: finish at ${file}, part ${part}`);
        }
    }
}

function commit({ id, at, title, edits = [], hand, after }) {
    const before = new Set(snippets());
    edits.forEach(edit);
    if (edits.length > 0) {
        const made = mig(['make', id, '--single-snippet', '--batch', '--no-llm'], { fails: true });   // 1 also when a todo is open. A name of its own: see 2026-12-31-merge-of-two-branches-ends-at-equal-slugs.md
        if (made.code !== 0 && !/^\d+ todo parts?:/m.test(made.text)) { console.error(made.text.slice(-3000)); throw new Error(`mig make fails at ${id}`); }
        for (const file of restamp(snippets().filter(each => !before.has(each)), at)) {
            let text = read(file);
            for (const todo of text.match(/^ {6}todo: .*$/gm) ?? []) { notes.push(`todo in ${file}: ${todo.trim()}`); }
            text = text.replace(/^ {6}todo: .*\n/gm, '');
            write(file, after ? after(text, file) : text);
            if (/^ {6}(?!doc).*[=:,] \?/m.test(read(file))) { throw new Error(`${file} asks for a value, and the story has none`); }
        }
    }
    for (const [name, text] of Object.entries(hand ?? {})) {
        const stamp = `${at.slice(0, 9)}${String(Number(at.slice(9)) + 30).padStart(4, '0')}-${name}`;
        write(`migrations/${stamp}.migql.yaml`, `migration: ${stamp}\nuid: ${uid(id)}\n${text.trim()}\n`);
    }
    git('add', '-A'); git('commit', '-q', '-m', `${id}: ${title}`);
    said.push(`${id.padEnd(8)} ${git('branch', '--show-current').padEnd(4)} ${title}`);
}
/** A uid that is the same every time the tree is made. */
const uid = id => `01MB${[...id.padEnd(22, 'X').slice(0, 22).toUpperCase()].map(each => /[0-9A-HJKMNP-TV-Z]/.test(each) ? each : '0').join('')}`;

function merge(from, { again = [] } = {}) {
    let how = 'clean';
    try { git('merge', '--no-ff', '-q', '-m', `Merge ${from}`, from); } catch {
        const open = git('diff', '--name-only', '--diff-filter=U').split('\n');
        how = `by hand: ${open.join(', ')}`;
        for (const file of open) { git('checkout', '--ours', '--', file); }
        again.filter(([file]) => open.includes(file)).forEach(edit);
        git('add', '-A'); git('commit', '-q', '-m', `Merge ${from}`);
    }
    said.push(`merge    ${git('branch', '--show-current').padEnd(4)} from ${from}, ${how}`);
}

function release(version, { relevant = true } = {}) {
    const test = proven(), ha = /enabled: true/.test(read('migace.yaml'));
    // What ships is the script from before "mig release": 2026-12-31-release-with-a-changed-line-is-not-the-script-of-its-commit.md
    const fingerprint = () => { mig(['compile']); return JSON.parse(read('build/migace/migration-script-pg.json')).fingerprint; }, shipped = fingerprint();
    fs.cpSync(path.join(P, 'build/migace'), path.join(OUT, version), { recursive: true });
    mig(['release', version, ...(ha ? [relevant ? '--ha-relevant' : '--not-ha-relevant'] : [])]);
    // The same script, now with the name of its release in it.
    if (fingerprint() === shipped) { fs.cpSync(path.join(P, 'build/migace'), path.join(OUT, version), { recursive: true }); }
    else { notes.push(`the script of ${version} is another one after "mig release"`); }
    fs.cpSync(path.join(P, 'schema'), path.join(OUT, version, 'schema'), { recursive: true });
    fs.copyFileSync(path.join(P, 'releases', `${version}.yaml`), path.join(OUT, version, 'release.yaml'));
    git('add', '-A'); git('commit', '-q', '-m', `Release ${version}`); git('tag', version);
    const made = JSON.parse(fs.readFileSync(path.join(OUT, version, 'migration-script-pg.json'), 'utf8'));
    said.push(`RELEASE  ${git('branch', '--show-current').padEnd(4)} ${version}, from ${(made.compatible ?? []).map(each => each.release).join(' ') || 'nothing'}; ${test.trim().split('\n').at(-1)}`);
}

const { LINES } = await import(process.env.STORY ?? './story.mjs');
fs.cpSync(path.join(REPO, 'examples/bookshop/schema'), path.join(P, 'schema'), { recursive: true });
fs.copyFileSync(path.join(REPO, 'examples/bookshop/migace.yaml'), path.join(P, 'migace.yaml'));
fs.mkdirSync(path.join(P, 'migrations')); fs.writeFileSync(path.join(P, 'migrations/.gitkeep'), '');
fs.writeFileSync(path.join(P, '.gitignore'), 'build/\n'); git('init', '-q', '-b', '1.x');
try { await LINES({ commit, merge, release, mig, git, said, notes, TABLES, INDEXES, VIEWS, FUNCTIONS, read, write }); }
finally { fs.writeFileSync(path.join(ROOT, 'story.txt'), `${said.join('\n')}\n\nBy hand:\n${notes.join('\n')}\n`); console.log(said.join('\n')); console.log(`\nby hand: ${notes.length}, see ${path.join(ROOT, 'story.txt')}`); }
