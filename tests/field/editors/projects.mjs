// projects.mjs — several projects in one window: does anything of one show in another?
import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path'; import { execFileSync } from 'node:child_process'; import { Editor, line, wait } from './client.mjs';
const MIG = process.env.MIG, home = fs.mkdtempSync(path.join(os.tmpdir(), 'projects-')), uid = end => `01MB7XFQKTTZD3EZ1C9XAPVC${end}`;
const put = (name, text) => { const file = path.join(home, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };
const mig = (folder, ...args) => execFileSync(process.execPath, [MIG, ...args], { cwd: path.join(home, folder), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const project = (folder, table, ha = '') => { put(`${folder}/migace.yaml`, `dialects: [ postgresql ]\nname: ${table}\n${ha}`); put(`${folder}/migrations/.keep`, ''); put(`${folder}/schema/101.sql`, `create table ${table} (id bigint primary key, ${table}_name varchar(50));\n`); mig(folder, 'baseline', '1.0.0', '--no-llm'); mig(folder, 'release', '1.0.0', ...(ha ? ['--ha-relevant'] : [])); };
project('shop', 'book'); project('stall', 'flower', 'ha:\n  enabled: true\n'); mig('stall', 'ha-baseline', '1.0.0'); project('shop/inside', 'pet'); fs.mkdirSync(path.join(home, 'bare/migrations'), { recursive: true });
const text = (name, end, sql) => `migration: ${name}\nuid: ${uid(end)}\ndoc: A change\n\nparts:\n  - one:\n      do: ${sql}\n`;
const files = { shop: put('shop/migrations/20270101-0900-a.migql.yaml', text('20270101-0900-a', '5A', 'update book set book_name = ')), stall: put('stall/migrations/20270101-0900-a.migql.yaml', text('20270101-0900-a', '5A', 'update flower set flower_name = ')), inside: put('shop/inside/migrations/20270101-0900-a.migql.yaml', text('20270101-0900-a', '5A', 'update pet set pet_name = ')), bare: put('bare/migrations/20270101-0900-a.migql.yaml', text('20270101-0900-a', '5A', 'update book set id = ')) };
const window = async (folders, name) => {
    const editor = await new Editor(folders.map(each => path.join(home, each)), MIG).start(); console.log(`\n=== ${name}`);
    for (const file of Object.values(files)) { editor.show(file); } await wait(1000);
    for (const [who, file] of Object.entries(files)) { const held = fs.readFileSync(file, 'utf8'); editor.change(file, held.replace(/do: .*/, 'do: update ')); await wait(5000); const offers = async () => (await editor.complete(file, editor.open.get(file).text.length - 1)).map(each => each.label).filter(label => /book|flower|pet/.test(label)).join(' '); const tables = await offers(); const table = { shop: 'book', stall: 'flower', inside: 'pet', bare: 'book' }[who]; editor.change(file, held.replace(/do: .*/, `do: update ${table} set `)); await wait(900); const columns = await offers();
        editor.change(file, held.replace(/do: .*/, `do: alter table ${table} drop column ${table}_name`)); const list = await editor.settled(file, 2500); console.log(`${who}: tables: ${tables || '-'}; columns: ${columns || '-'}; findings of "drop column": ${list.map(line).join(' | ').slice(0, 330) || 'none'}`); }
    console.log('memory', editor.memory(), 'MB', editor.ended ? `ENDED ${editor.said.slice(0, 300)}` : ''); await editor.stop(); if (editor.said) { console.log('stderr:', editor.said.slice(0, 300)); }
};
const only = process.env.ONLY ? Object.keys(files).filter(each => each !== process.env.ONLY) : []; for (const each of only) { delete files[each]; } // ONLY=shop: one server for one project, as the extension of VS Code starts it
if (only.length) { await window([process.env.ONLY], `the project ${process.env.ONLY} alone`); fs.rmSync(home, { recursive: true, force: true }); process.exit(0); }
await window(['shop', 'stall', 'shop/inside', 'bare'], 'four folders in one window'); await window(['.'], 'the folder above all of them');
fs.rmSync(home, { recursive: true, force: true });
