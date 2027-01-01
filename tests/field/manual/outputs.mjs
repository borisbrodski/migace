// outputs.mjs — lines of the output blocks of the website whose words are in no text of the product.
//
//   node outputs.mjs [word of a page ...]
//
// A line is a suspect when none of its runs of three words (names, numbers and paths taken out) is found in the sources of the
// command line, of MigQL, of the runner and of the chart. A suspect is then tried by hand: the list is a help, and no proof.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '../../..'), DOCS = path.join(ROOT, 'website/src/pages/docs'), wanted = process.argv.slice(2);
const sources = execFileSync('git', ['-C', ROOT, 'ls-files', '*.ts', '*.mjs', '*.java', '*.sql', '*.tpl', '*.yaml', '*.kt', '*.kts', '*.txt', '*.sh'], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter(name => name !== '' && !/^(tests\/field|website|MIG-Ace-vault)\//.test(name) && !/(^|\/)(test|tests)\//.test(name));
const plain = text => text.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, ' ').replace(/['"`+]/g, ' ').toLowerCase().replace(/[^\p{L}]+/gu, ' ');
const known = sources.map(name => plain(fs.readFileSync(path.join(ROOT, name), 'utf8'))).join(' ');
for (const name of fs.readdirSync(DOCS, { recursive: true }).filter(each => each.endsWith('.md') && (wanted.length === 0 || wanted.some(word => each.includes(word))))) {
    const lines = fs.readFileSync(path.join(DOCS, name), 'utf8').split('\n'); let block = '', command = '';
    lines.forEach((line, i) => {
        if (line.startsWith('```')) { block = block === '' ? line.slice(3) || 'none' : ''; command = ''; return; }
        if (block !== 'text') { return; } if (/^\$ /.test(line)) { command = line; return; }
        const words = plain(line.replace(/\S*[\d_/.:-]\S*/g, ' | ').replace(/\s\|\s/g, ' ')).trim().split(' ').filter(word => word !== ''); if (words.length < 3) { return; }
        const runs = words.slice(0, -2).map((_, at) => words.slice(at, at + 3).join(' '));
        if (!runs.some(run => known.includes(run))) { console.log(`${name}:${i + 1}: ${line.trim().slice(0, 150)}${command === '' ? '' : `      [${command.slice(2, 50)}]`}`); }
    });
}
