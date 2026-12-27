// From results.json: how many of the procedural statements (those with BEGIN or DECLARE, or a dollar-quoted body) each grammar reads.
import fs from 'node:fs';
const r = JSON.parse(fs.readFileSync(new URL('./results.json', import.meta.url)));
const hand = (f) => fs.readFileSync(new URL('./sets/' + f, import.meta.url), 'utf8').split(/^--#\s*$/m).map((s) => s.trim()).filter(Boolean);
const sets = { mysql: hand('mysql.sql'), oracle: hand('oracle.sql'), sqlserver: hand('sqlserver.sql'), 'pg-general': hand('postgres-general.sql') };
for (const [name, stmts] of Object.entries(sets)) {
  const proc = stmts.map((s, i) => (/\b(BEGIN|DECLARE)\b\s*[^;]/i.test(s) && !/^\s*begin\s*;/i.test(s)) || /\$[a-z_]*\$/i.test(s) ? i : -1).filter((i) => i >= 0);
  console.log(`${name}: ${proc.length} procedural statements of ${stmts.length}`);
  for (const g of r.grammars) {
    if (g.loadError) continue;
    const ok = new Set(g.sets[name].okIdx);
    const n = proc.filter((i) => ok.has(i)).length;
    const rest = stmts.length - proc.length, restOk = g.sets[name].ok - n;
    console.log(`  ${g.id}: procedural ${n}/${proc.length}, other ${restOk}/${rest}`);
  }
}
