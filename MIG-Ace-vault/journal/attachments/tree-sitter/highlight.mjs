// node highlight.mjs <label> <wasm> <set file> <scm file>[,<scm file>...] [index of the statement to print]
import fs from 'node:fs';
import path from 'node:path';
import { Parser, Language, Query } from 'web-tree-sitter';
const [label, wasm, setFile, scms, showIdx = '0'] = process.argv.slice(2);
await Parser.init();
const lang = await Language.load(path.resolve(wasm));
const parser = new Parser(); parser.setLanguage(lang);
let source = scms.split(',').map((f) => fs.readFileSync(f, 'utf8')).join('\n');
// JavaScript has no inline (?i): write every letter of such a pattern as a class, [aA]
if (process.env.FIX_INLINE_I) source = source.replace(/"\(\?i\)([^"]*)"/g, (_, re) => '"' + re.replace(/\\.|[A-Za-z]/g, (ch) => (ch.length === 2 ? ch : `[${ch.toLowerCase()}${ch.toUpperCase()}]`)) + '"');
let query;
try { query = new Query(lang, source); } catch (e) { console.log(`${label}: QUERY FAILED: ${String(e.message).split('\n')[0]}`); process.exit(0); }
const raw = fs.readFileSync(setFile, 'utf8');
const all = setFile.endsWith('.json') ? JSON.parse(raw).map((x) => x.sql) : raw.split(/^--#\s*$/m).map((s) => s.trim()).filter(Boolean);
const picks = [Number(showIdx), Math.floor(all.length / 2), all.length - 1];
console.log(`${label}: query of ${source.length} bytes compiled; patterns ${query.patternCount()}; capture names ${query.captureNames.length}: ${query.captureNames.join(' ')}`);
picks.forEach((i, k) => {
  const sql = all[i];
  const tree = parser.parse(sql);
  const t0 = performance.now();
  const caps = query.captures(tree.rootNode);
  const ms = performance.now() - t0;
  console.log(`  statement ${i}: ${caps.length} captures in ${ms.toFixed(2)} ms, hasError ${tree.rootNode.hasError}`);
  if (k === 0) {
    console.log('  ' + sql.replace(/\n/g, '\n  '));
    console.log('  ' + caps.map((c) => `${c.node.text.replace(/\s+/g, ' ').slice(0, 24)}→${c.name}`).join(' | '));
  }
});
