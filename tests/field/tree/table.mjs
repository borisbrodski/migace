// table.mjs — the records of installations.mjs as the table of t7-played.md.
//
//   node table.mjs <results.jsonl> [more.jsonl ...]     the last play of an installation counts
import * as fs from 'node:fs';

const plays = new Map();
for (const file of process.argv.slice(2)) {
    const seen = new Set();
    for (const text of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
        const move = JSON.parse(text), key = move.installation;
        // A second play in the same file begins again with a release that the first one had already left.
        if (!seen.has(key) || plays.get(key).some(each => each.from === move.from && each.to === move.to)) { plays.set(key, []); seen.add(key); }
        plays.get(key).push(move);
    }
}
const moves = [...plays.values()].flat(), sum = (list, value) => list.reduce((all, each) => all + (value(each) ?? 0), 0), most = value => Math.max(...moves.map(each => value(each) ?? 0));
const broken = each => each.error || Object.values(each.checks).some(one => one !== 'ok');
console.log('| Installation | PostgreSQL | Seed | Moves | Requests old / new | Failed | Longest wait | Result |\n|---|---|---|---|---|---|---|---|');
for (const [name, list] of plays) {
    const way = list.map((each, i) => `${i === 0 ? each.from : ''} ${each.refused ? `(not ${each.to})` : `→ ${each.to}`}`).join('').trim();
    const requests = side => sum(list, each => each[side]?.requests), longest = Math.max(...list.flatMap(each => [each.old?.max ?? 0, each.young?.max ?? 0]));
    const bad = list.filter(broken);
    console.log(`| ${name} | ${list[0].postgresql} | ${list[0].seed} | ${way} | ${requests('old')} / ${requests('young')} | ${sum(list, each => (each.old?.failed ?? 0) + (each.young?.failed ?? 0))} | ${longest} ms | ${bad.length === 0 ? 'all checks hold' : bad.map(each => `**${each.to}**: ${each.error ? 'the play ended' : Object.entries(each.checks).filter(([, one]) => one !== 'ok').map(([check]) => check).join(', ')}`).join('; ')} |`);
}
const refused = moves.filter(each => each.refused);
console.log(`\n${plays.size} installations, ${moves.length} moves: ${moves.length - refused.length} upgrades and ${refused.length} refusals; ${sum(moves, each => each.old?.requests) + sum(moves, each => each.young?.requests)} requests, ${sum(moves, each => (each.old?.failed ?? 0) + (each.young?.failed ?? 0))} failed; ${sum(moves, each => each.compared)} values read by the other release; the longest start ${most(each => each.start?.ms)} ms, the longest finish ${most(each => each.finish?.ms)} ms; ${moves.filter(broken).length} moves with a check that does not hold.`);
