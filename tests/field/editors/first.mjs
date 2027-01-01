import * as fs from 'node:fs'; import * as path from 'node:path'; import { Editor, line, wait } from './client.mjs';
const home = process.argv[2], file = path.join(home, 'migrations/20270201-0900-typed.migql.yaml'); fs.writeFileSync(file, '');
const editor = await new Editor(home).start(); console.log(Object.keys(editor.can).join(' ')); editor.show(file, '');
const text = fs.readFileSync(process.argv[3], 'utf8'); let last = ''; const seen = new Map();
const given = /^.*\n/.exec(text)[0]; editor.change(file, given); // the name is pasted: typed, it ends the server
for (const part of text.slice(given.length).match(/[^\n]*\n/g)) {
    await editor.type(file, part, { pause: 35 }); await wait(250);
    const now = (editor.found.get(editor.uri(file))?.list ?? []).filter(each => each.severity <= 2).map(line); const key = now.join('\n'); if (key !== last) { console.log(`after "${part.trim()}"\n   ${now.join('\n   ')}`); last = key; }
}
const begun = performance.now(); const list = await editor.settled(file, 4000); console.log(`at the end, ${list.length} findings:`); list.forEach(each => console.log('   ' + line(each)));
console.log('last findings came', Math.round((editor.found.get(editor.uri(file))?.at ?? 0) - editor.open.get(file).at), 'ms after the last key; memory', editor.memory(), 'MB');
for (const event of editor.events.filter(each => /progress|showMessage|logMessage/.test(each.method)).slice(0, 12)) { console.log(event.method, JSON.stringify(event.params).slice(0, 200)); }
console.log(await editor.stop()); fs.rmSync(file); if (editor.said) { console.log('stderr', editor.said.slice(0, 600)); }
