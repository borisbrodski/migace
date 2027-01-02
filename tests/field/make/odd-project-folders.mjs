// odd-project-folders.mjs — the folder of a project is not an ordinary one: reached by a symbolic link, its schema/ or a file in it is a link,
// a file of schema/ has the line ends of Windows, a name with blanks, a folder that nobody may write to, a file that nobody may read.
//   MIG= node odd-project-folders.mjs
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Project } from '../stories/book.mjs';

const before = 'create table book (id bigint primary key, title varchar(50) not null);\n';
const after = 'create table book (id bigint primary key, title varchar(50) not null, pages integer);\n';
const mig = (cwd, ...args) => {
    const r = spawnSync(process.execPath, [process.env.MIG, ...args], { cwd, encoding: 'utf8', timeout: 120000 });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const last = r => `${r.code} ${r.out.trim().split('\n').filter(line => line.trim()).slice(-2).join(' | ').slice(0, 260)}`;
const snippets = home => fs.readdirSync(path.join(home, 'migrations')).filter(name => name.endsWith('.yaml'));

const cases = {
    'an ordinary folder (the measure)': home => home,
    'reached by a link': home => { const link = `${home}-link`; fs.symlinkSync(home, link); return link; },
    'schema/ is a link to a folder outside': home => { fs.renameSync(path.join(home, 'schema'), `${home}-schema`); fs.symlinkSync(`${home}-schema`, path.join(home, 'schema')); return home; },
    'a file of schema/ is a link': home => { const name = fs.readdirSync(path.join(home, 'schema')).find(each => each.endsWith('.sql')); fs.renameSync(path.join(home, 'schema', name), `${home}-${name}`); fs.symlinkSync(`${home}-${name}`, path.join(home, 'schema', name)); return home; },
    'a link in schema/ that leads nowhere': home => { fs.symlinkSync(`${home}-nothing`, path.join(home, 'schema', '900-gone.sql')); return home; },
    'line ends of Windows in schema/': home => { for (const name of fs.readdirSync(path.join(home, 'schema'))) { const at = path.join(home, 'schema', name); fs.writeFileSync(at, fs.readFileSync(at, 'utf8').replaceAll('\n', '\r\n')); } return home; },
    'a path with blanks, quotes and umlauts': home => { const odd = path.join(path.dirname(home), `my "böok" shop's ${process.pid}`); fs.symlinkSync(home, odd); return odd; },
    'migrations/ may not be written to': home => { fs.chmodSync(path.join(home, 'migrations'), 0o555); return home; },
    'a file of schema/ may not be read': home => { const at = path.join(home, 'schema', '900-secret.sql'); fs.writeFileSync(at, '-- nothing\n'); fs.chmodSync(at, 0o000); return home; },
    'an empty file in schema/': home => { fs.writeFileSync(path.join(home, 'schema', '900-empty.sql'), ''); return home; },
    'a folder with the name of a file in schema/': home => { fs.mkdirSync(path.join(home, 'schema', '900-folder.sql')); return home; },
};
for (const [name, change] of Object.entries(cases)) {
    const p = new Project('bookshop', {});
    try {
        p.schema(before).baseline('1.0.0');
        p.schema(after);
        fs.mkdirSync(path.join(p.home, 'migrations'), { recursive: true });
        const cwd = change(p.home);
        const make = mig(cwd, 'make', '--batch', '--no-llm');
        const written = snippets(p.home).length;
        console.log(`== ${name}\n   make: ${last(make)}; ${written} snippets\n   test: ${last(mig(cwd, 'test'))}\n   compile: ${last(mig(cwd, 'compile'))}`);
        fs.chmodSync(path.join(p.home, 'migrations'), 0o755);
    } catch (error) {
        console.log(`== ${name}: ${error.message.slice(0, 250)}`);
    }
}
