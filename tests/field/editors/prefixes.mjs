// prefixes.mjs <project> <snippet ...> — each beginning of each snippet, and each snippet with a line taken out, doubled or cut in
// the middle: after every text the editor asks for completion and hover at the place. A server that ends is started again, and the text noted.
import * as fs from 'node:fs'; import * as path from 'node:path'; import { Editor, wait } from './client.mjs';
const [home, ...files] = process.argv.slice(2), file = path.join(home, 'migrations/20270201-0900-typed.migql.yaml'), STEP = Number(process.env.STEP ?? 1); fs.writeFileSync(file, '');
let editor; const begin = async () => { editor = await new Editor(home).start({ node: ['--max-old-space-size=700'] }); editor.show(file, ''); }; await begin();
let tried = 0, slow = []; const ends = new Map(), refused = new Map();
const note = (map, key, text) => map.set(key, [...(map.get(key) ?? []), text]);
async function look(text, offset) {
    tried++; editor.change(file, text); const begun = performance.now();
    try { await Promise.race([editor.complete(file, offset), wait(15000).then(() => { throw new Error('no answer in 15 s'); })]); await Promise.race([editor.hover(file, Math.max(0, offset - 2)), wait(15000).then(() => { throw new Error('no answer in 15 s'); })]); } catch (error) { if (!editor.ended) { note(refused, error.message.split('\n')[0].slice(0, 160), text.slice(Math.max(0, offset - 60), offset)); } }
    const took = performance.now() - begun; if (took > 1000) { slow.push([Math.round(took), text.slice(Math.max(0, offset - 40), offset)]); }
    await wait(0); if (editor.ended) { const why = `${/^\w*Error.*$/m.exec(editor.said)?.[0] ?? JSON.stringify(editor.ended)} ${[...editor.said.matchAll(/at ([\w.]+) \(/g)].slice(0, 2).map(hit => hit[1]).join(' < ')}`; note(ends, why, text.slice(Math.max(0, offset - 60), offset)); await begin(); }
}
for (const name of files) {
    const text = fs.readFileSync(name, 'utf8'), lines = text.split('\n'); const before = tried;
    for (let at = 0; at <= text.length; at += STEP) { await look(text.slice(0, at), at); }
    for (let i = 0; i < lines.length; i++) { const upTo = lines.slice(0, i).join('\n').length + 1, half = Math.ceil(lines[i].length / 2); for (const [own, offset] of [[[], upTo - 1], [[lines[i], lines[i]], upTo + lines[i].length], [[lines[i].slice(0, half)], upTo + half], [[`  ${lines[i]}`], upTo + 2], [[lines[i].replace(/:.*$/, ':')], upTo + lines[i].replace(/:.*$/, ':').length]]) { const made = [...lines.slice(0, i), ...own, ...lines.slice(i + 1)].join('\n'); await look(made, Math.min(offset, made.length)); } }
    console.log(`${path.basename(name)}: ${tried - before} texts, memory ${editor.memory()} MB`);
}
for (const [what, map] of [['THE SERVER ENDED', ends], ['refused', refused]]) { for (const [why, texts] of map) { console.log(`${what}, ${texts.length} times: ${why}\n   such as ${[...new Set(texts)].slice(0, 6).map(each => JSON.stringify(each)).join('\n           ')}`); } }
console.log(`${tried} texts; slower than a second: ${slow.length} ${JSON.stringify(slow.slice(0, 5))}`); await editor.stop(); fs.rmSync(file);
