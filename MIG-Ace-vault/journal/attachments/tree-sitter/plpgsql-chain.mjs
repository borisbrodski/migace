// PL/pgSQL in three steps with the two grammars of gmr/tree-sitter-postgres:
// 1. the statement with the postgres grammar, 2. the dollar-quoted body with the plpgsql grammar,
// 3. every sql_expression node of the body again with the postgres grammar (as the injection query asks).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Parser, Language } from 'web-tree-sitter';
const here = path.dirname(fileURLToPath(import.meta.url));
await Parser.init();
const pg = new Parser(); pg.setLanguage(await Language.load(path.join(here, 'dl/gmr-postgres/tree-sitter-postgres.wasm')));
const pl = new Parser(); pl.setLanguage(await Language.load(path.join(here, 'built/tree-sitter-plpgsql.wasm')));
const bodies = JSON.parse(fs.readFileSync(path.join(here, 'sets/plpgsql-bodies.json'), 'utf8'));
const short = (s, n = 120) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
let bodyOk = 0, frag = 0, asIs = 0, wrapped = 0; const bad = [];
for (const b of bodies) {
  const t = pl.parse(b.sql);
  if (t.rootNode.hasError) continue;
  bodyOk++;
  for (const n of t.rootNode.descendantsOfType('sql_expression')) {
    frag++;
    const text = n.text;
    if (!pg.parse(text).rootNode.hasError) asIs++;
    else if (!pg.parse('select ' + text).rootNode.hasError) wrapped++;
    else bad.push(short(text));
  }
}
console.log(`bodies read by plpgsql without error: ${bodyOk}/${bodies.length}`);
console.log(`sql_expression fragments: ${frag}; read by postgres as they are: ${asIs}; only after "select " is put in front: ${wrapped}; not read: ${bad.length}`);
for (const x of [...new Set(bad)].slice(0, 10)) console.log('  not read: ' + x);
