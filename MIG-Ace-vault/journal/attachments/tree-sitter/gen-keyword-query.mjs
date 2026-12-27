// Writes a highlights query for a grammar that ships none: every anonymous token made of letters is a keyword.
// node gen-keyword-query.mjs <wasm> <out.scm> [extra pattern lines...]
import fs from 'node:fs';
import path from 'node:path';
import { Parser, Language } from 'web-tree-sitter';
const [wasm, out, ...extra] = process.argv.slice(2);
await Parser.init();
const lang = await Language.load(path.resolve(wasm));
const words = new Set();
for (let i = 0; i < lang.nodeTypeCount; i++) { const n = lang.nodeTypeForId(i); if (n && !lang.nodeTypeIsNamed(i) && /^[A-Za-z][A-Za-z_]*$/.test(n) && lang.idForNodeType(n, false) !== null) words.add(n); }
fs.writeFileSync(out, `[\n${[...words].map((w) => `  "${w}"`).join('\n')}\n] @keyword\n` + extra.join('\n') + '\n');
console.log(`${words.size} keyword tokens written to ${out}`);
