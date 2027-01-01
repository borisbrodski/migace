// check.mjs — what can be held against the tools on every page of the website at once.
//
//   RUNNER=<migace-runner> [MIG=<mig.mjs>] node check.mjs
//
// 1. Every link inside the website names a page that is there, and a heading of it.
// 2. Every command and option of "mig" and "migace-runner" in a block or between backticks is one that the help of the tool knows.
// 3. Every page of docs/ is in the navigation.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';

const SITE = path.resolve(import.meta.dirname, '../../../website/src'), DOCS = path.join(SITE, 'pages/docs');
const MIG = process.env.MIG ?? path.resolve(import.meta.dirname, '../../../cli/bin/mig.mjs'), RUNNER = process.env.RUNNER;
const files = fs.readdirSync(DOCS, { recursive: true }).filter(name => /\.mdx?$/.test(name)).map(name => path.join(DOCS, name));
const address = file => `/docs/${path.relative(DOCS, file).replace(/\.mdx?$/, '').replace(/(^|\/)index$/, '$1')}`.replace(/\/?$/, '/');
const slug = text => text.replace(/`/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
const pages = new Map(files.map(file => { const text = fs.readFileSync(file, 'utf8'), plain = text.replace(/^```[\s\S]*?^```/gm, ''); return [address(file), { file, text, heads: new Set([...plain.matchAll(/^#{1,6} (.*)$/gm)].map(hit => slug(hit[1]))) }]; }));
const problems = [], say = (page, what) => problems.push(`${page}  ${what}`);

const all = fs.existsSync(path.join(SITE, 'pages')) ? fs.readdirSync(path.join(SITE, 'pages'), { recursive: true }).filter(name => /\.(astro|html|ts|md)$/.test(name) && !name.startsWith('docs')).map(name => `/${name.replace(/\.(astro|html|ts|md)$/, '').replace(/(^|\/)index$/, '$1')}`.replace(/\/?$/, '/')) : [];
for (const [page, { text, heads }] of pages) {
    for (const [, , to] of text.replace(/^```[\s\S]*?^```/gm, '').matchAll(/\[([^\]]*)\]\(([^)\s]+)\)/g)) {
        if (/^(https?:|mailto:)/.test(to)) { continue; }
        if (/\.(png|svg)$/.test(to)) { if (!fs.existsSync(path.join(SITE, '../public', to))) { say(page, `no picture ${to}`); } continue; }
        const [where, anchor] = to.split('#'), target = where === '' ? { heads } : pages.get(where.replace(/\/?$/, '/'));
        if (target === undefined) { if (!all.includes(where.replace(/\/?$/, '/'))) { say(page, `link to ${to}: no such page`); } continue; }
        if (anchor !== undefined && !target.heads.has(anchor)) { say(page, `link to ${to}: no such heading`); }
    }
}
const nav = fs.readFileSync(path.join(SITE, 'lib/nav.ts'), 'utf8');
for (const page of pages.keys()) { if (!nav.includes(`'${page}'`)) { say(page, 'is not in the navigation'); } }

const help = new Map(), ask = (tool, command) => { const key = `${tool} ${command}`; if (!help.has(key)) { const said = tool === 'mig' ? spawnSync(process.execPath, [MIG, ...(command ? [command] : []), '--help'], { encoding: 'utf8' }) : spawnSync(RUNNER, [...(command ? [command] : []), '--help'], { encoding: 'utf8' }); help.set(key, { code: said.status, text: said.stdout + said.stderr }); } return help.get(key); };
let commands = 0;
for (const [page, { text }] of pages) {
    const lines = [...text.matchAll(/^```[\s\S]*?^```/gm)].flatMap(hit => hit[0].replace(/\\\n\s*/g, ' ').split('\n')).map(line => line.replace(/^\s*(\$|run:|-)\s*/, '').trim()), inline = [...text.replace(/^```[\s\S]*?^```/gm, '').matchAll(/`([^`\n]+)`/g)].map(hit => hit[1]);
    for (const line of new Set([...lines, ...inline])) {
        const hit = /^(?:\w+=\S+ )*(?:npx (?:--no-install )?|\.\/|bin\/)*(mig|migace-runner) ([a-z][\w-]*)?(.*)$/.exec(line); if (hit === null || line.startsWith('mig test: ') || (hit[1] !== 'mig' && RUNNER === undefined)) { continue; }
        const [, tool, command = '', rest] = hit, top = ask(tool, ''); commands++;
        if (command !== '' && !new RegExp(`^\\s+(mig )?${command}\\b`, 'm').test(top.text)) { say(page, `"${line.slice(0, 110)}": the help has no command ${command}`); continue; }
        const own = command === '' ? top : ask(tool, command);
        for (const [option] of rest.replace(/#.*$/, '').matchAll(/(?<=\s)--[a-z][\w-]*/g)) { if (!own.text.includes(option) && !top.text.includes(option)) { say(page, `"${line.slice(0, 110)}": the help does not know ${option}`); } }
    }
}
console.log(problems.join('\n')); console.log(`${pages.size} pages, ${commands} commands, ${problems.length} problems`);
