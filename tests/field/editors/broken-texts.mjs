// broken-texts.mjs <folder of a built tool> <snippet ...> — does any unfinished text throw in the parser or in the checks of MigQL?
// In one process, with the services of the language server: each beginning of each snippet, each line taken out, doubled, halved,
// indented or without its value, each word and each sign taken out. What throws here ends "mig ls" and "mig compile".
import * as fs from 'node:fs'; import * as path from 'node:path'; import { pathToFileURL } from 'node:url';
const [tool, ...files] = process.argv.slice(2), home = path.resolve(tool);
const langium = await import(pathToFileURL(path.join(home, 'node_modules/langium/lib/index.js'))), { createMigqlServices } = await import(pathToFileURL(path.join(home, 'migql/out/src/migql-module.js')));
console.error = () => {}; const warned = console.log; 
const thrown = new Map(); let texts = 0, services, builds = 0;
const fresh = () => { services = createMigqlServices(langium.EmptyFileSystem); builds = 0; }; fresh();
async function check(text) {
    texts++; const shared = services.shared; let document;
    try { document = shared.workspace.LangiumDocumentFactory.fromString(text, langium.URI.parse(`file:///${texts}.migql.yaml`)); shared.workspace.LangiumDocuments.addDocument(document); await shared.workspace.DocumentBuilder.build([document], { validation: true });
        // Langium turns a check that throws into a finding of its own.
        for (const each of document.diagnostics ?? []) { if (/error occurred during validation|cannot read prop|undefined|is not a function|is not iterable|\bNaN\b|\[object/i.test(each.message)) { keep(`a finding says: ${each.message.split('\n')[0].slice(0, 200)}`, text); } }
    } catch (error) { keep(`${error.message.split('\n')[0]} at ${[...error.stack.matchAll(/at (?:async )?([\w.]+) \(/g)].slice(0, 2).map(hit => hit[1]).join(' < ')}`, text); fresh(); return; }
    try { shared.workspace.LangiumDocuments.deleteDocument?.(document.uri); await shared.workspace.DocumentBuilder.update([], [document.uri]); } catch { fresh(); } if (++builds > 150) { fresh(); }
}
const keep = (why, text) => { const key = why.replace(/"[^"]*"/g, '"…"'); const held = thrown.get(key); if (held === undefined) { thrown.set(key, { count: 1, text, why }); } else { held.count++; if (text.length < held.text.length) { held.text = text; held.why = why; } } };
for (const name of files) {
    const text = fs.readFileSync(name, 'utf8'), lines = text.split('\n'), before = texts;
    for (let at = 0; at <= text.length; at++) { await check(text.slice(0, at)); }
    for (let i = 0; i < lines.length; i++) { for (const own of [[], [lines[i], lines[i]], [lines[i].slice(0, Math.ceil(lines[i].length / 2))], [`  ${lines[i]}`], [lines[i].replace(/^ {2}/, '')], [lines[i].replace(/:.*$/, ':')]]) { await check([...lines.slice(0, i), ...own, ...lines.slice(i + 1)].join('\n')); } }
    for (const hit of text.matchAll(/[\w-]+|[^\w\s-]/g)) { await check(text.slice(0, hit.index) + text.slice(hit.index + hit[0].length)); }
    console.log(`${path.basename(name)}: ${texts - before} texts`);
}
for (const { count, text, why } of [...thrown.values()].sort((a, b) => b.count - a.count)) { console.log(`\n${count} times: ${why}\n${text.split('\n').slice(-7).map(each => `    ${each}`).join('\n')}`); }
console.log(`\n${texts} texts, ${thrown.size} kinds of throw`);
