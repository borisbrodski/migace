// Measures how many statements each tree-sitter SQL grammar (as .wasm) reads
// without an ERROR or MISSING node. Run:
//   cd <this folder> && node measure.mjs
// Writes sets/repo-*.json (the split statements), results.json and results.md
// next to this file. Reads the repository, never writes to it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const here = path.dirname(fileURLToPath(import.meta.url));
// The root of the repository, four folders above this one.
const REPO = process.env.MIGACE_REPOSITORY ?? new URL('../../../..', import.meta.url).pathname;

// ---------- statement sets ----------

/** Split a file at a `;` that ends a line; keep $$ … $$ / $tag$ … $tag$ and `begin atomic … end;` together. */
export function splitSql(text) {
  const out = [];
  let cur = [];
  let dollar = null; // open dollar tag
  let atomic = false;
  const flush = () => {
    const piece = cur.join('\n').trim();
    cur = [];
    const bare = piece.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '').trim();
    if (bare !== '') out.push(piece);
  };
  for (const line of text.split(/\r?\n/)) {
    cur.push(line);
    for (const m of line.matchAll(/\$[A-Za-z_][A-Za-z_0-9]*\$|\$\$/g)) {
      if (dollar === null) dollar = m[0];
      else if (dollar === m[0]) dollar = null;
    }
    if (dollar !== null) continue;
    if (!atomic && /\bbegin\s+atomic\b/i.test(line)) atomic = true;
    const ends = /;\s*$/.test(line);
    if (atomic) {
      if (/^\s*end\s*;\s*$/i.test(line)) { atomic = false; flush(); }
      continue;
    }
    if (ends) flush();
  }
  flush();
  return out;
}

function walk(dir, pred, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, pred, acc);
    else if (pred(p)) acc.push(p);
  }
  return acc;
}

function repoSet(files) {
  const stmts = [];
  for (const f of files) for (const s of splitSql(fs.readFileSync(f, 'utf8'))) stmts.push({ file: path.relative(REPO, f), sql: s });
  return stmts;
}

function handSet(name) {
  return fs.readFileSync(path.join(here, 'sets', name), 'utf8').split(/^--#\s*$/m).map((s) => s.trim()).filter(Boolean).map((sql) => ({ file: name, sql }));
}

const constructsDir = path.join(REPO, 'migql/constructs');
const constructFiles = fs.readdirSync(constructsDir).sort().flatMap((c) => {
  const g = path.join(constructsDir, c, 'generated');
  return fs.existsSync(g) ? walk(g, (p) => p.endsWith('.sql')) : [];
});
const bookshopDir = path.join(REPO, 'examples/bookshop/schema');
const bookshopFiles = fs.readdirSync(bookshopDir).sort().filter((n) => n.endsWith('.sql')).map((n) => path.join(bookshopDir, n));

const SETS = {
  'pg-repo-constructs': { dialect: 'postgres', stmts: repoSet(constructFiles), files: constructFiles.length },
  'pg-repo-bookshop': { dialect: 'postgres', stmts: repoSet(bookshopFiles), files: bookshopFiles.length },
  'pg-general': { dialect: 'postgres', stmts: handSet('postgres-general.sql') },
  mysql: { dialect: 'mysql', stmts: handSet('mysql.sql') },
  oracle: { dialect: 'oracle', stmts: handSet('oracle.sql') },
  sqlserver: { dialect: 'sqlserver', stmts: handSet('sqlserver.sql') },
};
// PL/pgSQL bodies: the text between the dollar quotes of every `do` block and every `language plpgsql` routine of the PostgreSQL sets
const bodies = [];
for (const k of ['pg-repo-constructs', 'pg-repo-bookshop', 'pg-general']) {
  for (const s of SETS[k].stmts) {
    const m = /(\$[A-Za-z_]*\$)([\s\S]*?)\1/.exec(s.sql);
    if (!m) continue;
    const bare = s.sql.replace(/--[^\n]*/g, '').trim();
    if (/^do\b/i.test(bare) ? !/language\s+sql\b/i.test(bare.replace(m[0], '')) : /language\s+plpgsql\b/i.test(bare.replace(m[0], ''))) bodies.push({ file: s.file, from: k, sql: m[2] });
  }
}
SETS['pg-plpgsql-bodies'] = { dialect: 'plpgsql', stmts: bodies };
SETS.negative = { dialect: 'none', stmts: handSet('negative.sql') };
fs.writeFileSync(path.join(here, 'sets/plpgsql-bodies.json'), JSON.stringify(bodies, null, 1));
fs.writeFileSync(path.join(here, 'sets/repo-constructs.json'), JSON.stringify(SETS['pg-repo-constructs'].stmts, null, 1));
fs.writeFileSync(path.join(here, 'sets/repo-bookshop.json'), JSON.stringify(SETS['pg-repo-bookshop'].stmts, null, 1));

// ---------- grammars ----------

const STD = 'web-tree-sitter';
const WB = '@willbooster/web-tree-sitter';
const nm = (p) => path.join(here, 'node_modules', p);
// catch-all rules: a statement that is read through one of them has no error, but also no structure
const WB_ALL = ['generic_statement'], WB_PART = ['generic_group', 'generic_action', 'token_group'];
const CATCH = {
  willbooster: { all: WB_ALL, part: WB_PART },
  'njank-plsql': { all: ['other_ddl_statement'], part: ['ddl_options'] },
  'grammar-grove-tsql': { all: ['object_statement'], part: [] },
};
const GRAMMARS = [
  { id: 'derekstride-sql', claims: ['generic'], wasm: 'dl/derekstride/tree-sitter-sql.wasm', runtime: STD },
  { id: 'm-novikov-sql', claims: ['generic', 'postgres'], wasm: 'dl/m-novikov/tree-sitter-sql.wasm', runtime: STD },
  { id: 'gmr-postgres', claims: ['postgres'], wasm: 'dl/gmr-postgres/tree-sitter-postgres.wasm', runtime: STD },
  { id: 'willbooster-postgresql', claims: ['postgres'], wasm: nm('@willbooster/tree-sitter-sql/tree-sitter-postgresql.wasm'), runtime: STD },
  { id: 'willbooster-mysql', claims: ['mysql'], wasm: nm('@willbooster/tree-sitter-sql/tree-sitter-mysql.wasm'), runtime: STD },
  { id: 'willbooster-oracle', claims: ['oracle'], wasm: nm('@willbooster/tree-sitter-sql/tree-sitter-oracle.wasm'), runtime: STD },
  { id: 'willbooster-postgresql@wb-runtime', claims: ['postgres'], wasm: nm('@willbooster/tree-sitter-sql/tree-sitter-postgresql.wasm'), runtime: WB },
  { id: 'willbooster-mysql@wb-runtime', claims: ['mysql'], wasm: nm('@willbooster/tree-sitter-sql/tree-sitter-mysql.wasm'), runtime: WB },
  { id: 'willbooster-oracle@wb-runtime', claims: ['oracle'], wasm: nm('@willbooster/tree-sitter-sql/tree-sitter-oracle.wasm'), runtime: WB },
  // built locally with tree-sitter-cli (see report); skipped when the file is absent
  { id: 'gmr-plpgsql (built)', claims: ['plpgsql'], wasm: 'built/tree-sitter-plpgsql.wasm', runtime: STD },
  { id: 'njank-plsql (built)', claims: ['oracle'], wasm: 'built/tree-sitter-plsql.wasm', runtime: STD },
  { id: 'grammar-grove-tsql (built)', claims: ['sqlserver'], wasm: 'built/tree-sitter-tsql.wasm', runtime: STD },
  { id: 'polyglot-postgres (built)', claims: ['postgres'], wasm: 'built/tree-sitter-postgres_sql.wasm', runtime: STD },
  { id: 'polyglot-mysql (built)', claims: ['mysql'], wasm: 'built/tree-sitter-mysql_sql.wasm', runtime: STD },
  { id: 'polyglot-mariadb (built)', claims: ['mysql'], wasm: 'built/tree-sitter-mariadb_sql.wasm', runtime: STD },
  { id: 'polyglot-oracle (built)', claims: ['oracle'], wasm: 'built/tree-sitter-oracle_sql.wasm', runtime: STD },
  { id: 'polyglot-tsql (built)', claims: ['sqlserver'], wasm: 'built/tree-sitter-tsql_polyglot.wasm', runtime: STD },
];

const only = process.argv.slice(2);
const short = (s, n = 120) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

function firstError(node) {
  return firstErrorPruned(node) ?? node.descendantsOfType('ERROR')[0] ?? null;
}
function firstErrorPruned(node) {
  // depth-first: the first ERROR or MISSING node
  const c = node.walk();
  for (;;) {
    const n = c.currentNode;
    if (n.isError || n.isMissing) return n;
    if (n.hasError && c.gotoFirstChild()) continue;
    while (!c.gotoNextSibling()) if (!c.gotoParent()) return null;
  }
}

/** Number of nodes that lie strictly inside the first dollar-quoted body; null when there is none. */
function nodesInsideDollarBody(tree, sql) {
  const m = /(\$[A-Za-z_]*\$)([\s\S]*?)\1/.exec(sql);
  if (!m) return null;
  const from = m.index + m[1].length, to = from + m[2].length;
  let count = 0;
  const c = tree.rootNode.walk();
  let down = true;
  for (;;) {
    if (down) {
      const n = c.currentNode;
      if (n.startIndex >= from && n.endIndex <= to && n.endIndex > n.startIndex) count++;
      if (n.endIndex > from && n.startIndex < to && c.gotoFirstChild()) continue;
    }
    if (c.gotoNextSibling()) { down = true; continue; }
    if (!c.gotoParent()) break;
    down = false;
  }
  return count;
}

const runtimes = {};
async function runtime(name) {
  if (!runtimes[name]) {
    const t0 = performance.now();
    const mod = await import(name);
    const t1 = performance.now();
    await mod.Parser.init();
    const t2 = performance.now();
    const pkg = JSON.parse(fs.readFileSync(nm(name + '/package.json'), 'utf8'));
    runtimes[name] = { mod, importMs: t1 - t0, initMs: t2 - t1, version: pkg.version, abi: mod.LANGUAGE_VERSION, minAbi: mod.MIN_COMPATIBLE_VERSION };
  }
  return runtimes[name];
}

const results = { node: process.version, date: new Date().toISOString(), runtimes: {}, sets: {}, grammars: [] };
for (const [k, v] of Object.entries(SETS)) results.sets[k] = { dialect: v.dialect, statements: v.stmts.length, files: v.files };

for (const g of GRAMMARS) {
  if (only.length && !only.some((o) => g.id.includes(o))) continue;
  const wasm = path.isAbsolute(g.wasm) ? g.wasm : path.join(here, g.wasm);
  if (!fs.existsSync(wasm)) continue;
  const entry = { id: g.id, claims: g.claims, wasm: path.relative(here, wasm), bytes: fs.statSync(wasm).size, runtime: g.runtime, sets: {} };
  results.grammars.push(entry);
  let rt, lang;
  try {
    rt = await runtime(g.runtime);
    const t0 = performance.now();
    lang = await rt.mod.Language.load(wasm);
    entry.loadMs = performance.now() - t0;
    entry.abi = lang.abiVersion;
    entry.name = lang.name;
    entry.nodeTypes = lang.nodeTypeCount;
  } catch (e) {
    entry.loadError = 'Language.load: ' + (String(e && e.stack ? e.stack : e).split('\n').slice(0, 2).join(' / ').slice(0, 300) || 'Error with empty message');
    console.log(`${g.id}: LOAD FAILED: ${entry.loadError}`);
    continue;
  }
  const parser = new rt.mod.Parser();
  try {
    parser.setLanguage(lang);
  } catch (e) {
    entry.loadError = 'setLanguage: ' + String(e && e.message ? e.message : e).split('\n')[0].slice(0, 300);
    console.log(`${g.id}: ${entry.loadError}`);
    continue;
  }
  for (const [setName, set] of Object.entries(SETS)) {
    let ok = 0, bodies = 0, bodiesParsed = 0, caughtAll = 0, caughtPart = 0;
    const caughtExamples = [];
    const c = Object.entries(CATCH).find(([k]) => g.id.startsWith(k))?.[1];
    const failed = [], okIdx = [];
    for (const s of set.stmts) {
      const tree = parser.parse(s.sql);
      if (!tree.rootNode.hasError) {
        ok++; okIdx.push(set.stmts.indexOf(s));
        if (c) {
          if (tree.rootNode.descendantsOfType(c.all).length > 0) { caughtAll++; if (caughtExamples.length < 10) caughtExamples.push(short(s.sql)); }
          else if (c.part.length && tree.rootNode.descendantsOfType(c.part).length > 0) caughtPart++;
        }
        const inside = nodesInsideDollarBody(tree, s.sql);
        if (inside !== null) { bodies++; if (inside > 3) bodiesParsed++; }
      } else if (failed.length < 10) {
        const e = firstError(tree.rootNode);
        failed.push({ sql: short(s.sql), at: e ? short(s.sql.slice(e.startIndex, e.startIndex + 40), 40) : '', kind: e ? (e.isMissing ? 'MISSING ' + e.type : 'ERROR') : 'error flag on the root, no ERROR node found' });
      }
      tree.delete();
    }
    entry.sets[setName] = { ok, total: set.stmts.length, okIdx, failed, dollarBodiesOk: bodies, dollarBodiesParsedInside: bodiesParsed, catchAll: c ? caughtAll : null, catchPart: c ? caughtPart : null, catchAllExamples: caughtExamples };
  }
  // time for 100 statements: the sets of the claimed dialect (all PostgreSQL sets for generic), cycled
  const dialects = g.claims.includes('generic') ? ['postgres'] : g.claims;
  const pool = Object.values(SETS).filter((s) => dialects.includes(s.dialect)).flatMap((s) => s.stmts.map((x) => x.sql));
  parser.parse(pool[0]).delete();
  const t0 = performance.now();
  let chars = 0;
  for (let i = 0; i < 100; i++) { const sql = pool[i % pool.length]; chars += sql.length; parser.parse(sql).delete(); }
  entry.parse100Ms = performance.now() - t0;
  entry.parse100Chars = chars;
  parser.delete();
  console.log(`${g.id} (abi ${entry.abi}, ${entry.bytes} bytes, load ${entry.loadMs.toFixed(1)} ms, 100 stmts ${entry.parse100Ms.toFixed(1)} ms): ` +
    Object.entries(entry.sets).map(([k, v]) => `${k} ${v.ok}/${v.total}`).join(', '));
}
for (const [k, v] of Object.entries(runtimes)) results.runtimes[k] = { version: v.version, importMs: v.importMs, initMs: v.initMs, abi: v.abi, minAbi: v.minAbi };

const suffix = only.length ? '-' + only.join('_').replace(/[^A-Za-z0-9_-]/g, '') : '';
fs.writeFileSync(path.join(here, `results${suffix}.json`), JSON.stringify(results, null, 1));

// markdown
const setNames = Object.keys(SETS);
let md = `| grammar | runtime | wasm bytes | ABI | ${setNames.map((s) => `${s} (${SETS[s].stmts.length})`).join(' | ')} |\n|---|---|---|---|${setNames.map(() => '---').join('|')}|\n`;
for (const g of results.grammars) {
  if (g.loadError) { md += `| ${g.id} | ${g.runtime} | ${g.bytes} | – | load failed: ${g.loadError} |\n`; continue; }
  md += `| ${g.id} | ${g.runtime} | ${g.bytes} | ${g.abi} | ${setNames.map((s) => { const r = g.sets[s]; const claimed = g.claims.includes(SETS[s].dialect) || (g.claims.includes('generic') && !['plpgsql', 'none'].includes(SETS[s].dialect)); const t = `${r.ok}/${r.total}` + (r.catchAll ? ` (${r.catchAll} by catch-all)` : ''); return claimed ? `**${t}**` : t; }).join(' | ')} |\n`;
}
md += '\n';
for (const g of results.grammars) {
  if (g.loadError) continue;
  md += `\n#### ${g.id}\n\n`;
  for (const s of setNames) {
    const r = g.sets[s];
    // failure lists only where the grammar claims the dialect of the set (a generic grammar claims every dialect)
    if (!(g.claims.includes(SETS[s].dialect) || (g.claims.includes('generic') && !['plpgsql', 'none'].includes(SETS[s].dialect)))) continue;
    md += `- ${s}: ${r.ok}/${r.total} without error` + (r.dollarBodiesOk ? `; of the error-free ones ${r.dollarBodiesOk} hold a dollar-quoted body, ${r.dollarBodiesParsedInside} of them with nodes inside the body` : '') + '\n';
    if (r.catchAll !== null && r.catchAll !== undefined) md += `  - read through a catch-all statement rule: ${r.catchAll}; with a flat token group inside an otherwise structured statement: ${r.catchPart}\n` + r.catchAllExamples.map((x) => `    - catch-all: \`${x.replace(/`/g, "'").replace(/\|/g, '\\|')}\`\n`).join('');
    for (const f of r.failed) md += `  - \`${f.sql.replace(/`/g, "'").replace(/\|/g, '\\|')}\` (${f.kind} at \`${f.at.replace(/`/g, "'").replace(/\|/g, '\\|')}\`)\n`;
  }
}
fs.writeFileSync(path.join(here, `results${suffix}.md`), md);
console.log(JSON.stringify(results.runtimes));
