#!/usr/bin/env node
// search.mjs — chooses scenarios and plays them (T8, section 3).
//
//   node search.mjs pairs [seed]              every pair of values of two dimensions of dimensions.json at least once
//   node search.mjs near <scenario> [seed]    varies one thing at a time around a scenario that failed
//   node search.mjs again <scenario> <times>  how often does it fail?
//
// Every scenario that breaks a property is kept in $OUT/broken; $OUT/map.json counts what was reached: messages,
// outcomes of runs, states of parts, and the parts at which an interruption met a run. LIMIT_S ends a search in time.
// KNOWN=P13b,P6 counts these properties and does not report them: their findings are written.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { line, play, Server } from './play.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = process.env.OUT ?? path.join(process.env.HOME, '.cache/migace-field/search');
const DIMENSIONS = JSON.parse(fs.readFileSync(path.join(HERE, 'dimensions.json'), 'utf8'));
const NAMES = Object.keys(DIMENSIONS);
fs.mkdirSync(path.join(OUT, 'broken'), { recursive: true });

export function random(seed) { // mulberry32
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Values that cannot meet: a moment without an interruption says nothing, and so on. They are made equal, so that no pair is counted that was not played. */
export function normal(point) {
    const one = { ...point };
    if (one.interrupt === 'none') { one.moment = 0; one.goes_on_by = 'same'; }
    return one;
}

const pairsOf = point => NAMES.flatMap((one, i) => NAMES.slice(i + 1).map(other => `${one}=${point[one]}|${other}=${point[other]}`));

/** Greedy covering: of fifty random points, the one that covers the most pairs that are still open. */
export function covering(next) {
    const pick = name => DIMENSIONS[name][Math.floor(next() * DIMENSIONS[name].length)];
    const open = new Set(), points = [];
    for (const [i, one] of NAMES.entries()) for (const other of NAMES.slice(i + 1)) for (const a of DIMENSIONS[one]) for (const b of DIMENSIONS[other]) {
        const point = { ...Object.fromEntries(NAMES.map(name => [name, name === 'interrupt' ? 'kill' : DIMENSIONS[name][0]])), [one]: a, [other]: b }, same = normal(point);
        if (same[one] === a && same[other] === b) { open.add(`${one}=${a}|${other}=${b}`); }
    }
    const all = open.size;
    while (open.size > 0) {
        const wanted = Object.fromEntries([...open][Math.floor(next() * open.size)].split('|').map(each => each.split('=')));
        let best, most = 0;
        for (let i = 0; i < 50; i++) {
            const point = Object.fromEntries(NAMES.map(name => [name, wanted[name] === undefined ? pick(name) : DIMENSIONS[name].find(value => String(value) === wanted[name])]));
            if (point.interrupt === 'none' && (wanted.moment || wanted.goes_on_by)) { point.interrupt = 'kill'; }
            const same = normal(point), covers = pairsOf(same).filter(pair => open.has(pair)).length;
            if (covers > most) { most = covers; best = same; }
        }
        if (!best) { throw new Error(`cannot cover ${JSON.stringify(wanted)}`); }
        pairsOf(best).forEach(pair => open.delete(pair));
        points.push(best);
    }
    return { points, all };
}

const HANDS = {
    'extra index': { sql: 'create index admin_ix on review (stars)', differs: 'admin_ix' },
    'extra column': { sql: 'alter table review add column admin_note text', differs: 'admin_note' },
    'dropped index': { sql: 'drop index ix_customer_notes', differs: 'ix_customer_notes' },
    'own view': { sql: 'create view admin_view as select id, total_cents from orders', differs: 'admin_view' },
    'own trigger': { sql: "create function admin_f() returns trigger language plpgsql as $$ begin return new; end $$; create trigger admin_t before update on customer for each row execute function admin_f()", differs: 'admin_[ft]' },
};

/** A point of the space as a scenario. */
export function scenario(point) {
    const [first, ...rest] = point.path.split('>');
    const hands = HANDS[point.hands];
    // The rows of the seed fit 1.3.0; a later release refuses some of them, and gets them by an upgrade.
    const begin = point.rows !== 'none' && first !== '1.3.0' ? [{ install: '1.3.0' }, { seed: true }, { upgrade: first, by: point.by }] : [{ install: first }, ...(point.rows === 'none' ? [] : [{ seed: true }])];
    const steps = [...begin, ...(hands ? [{ sql: hands.sql }] : [])];
    for (const [i, release] of rest.entries()) {
        for (const phase of point.way === 'phases' ? ['start', 'finish'] : ['all']) {
            const disturbed = i === rest.length - 1;
            steps.push({
                upgrade: release, by: point.by, phase, ...(disturbed && point.runs > 1 ? { runs: point.runs, apart: 30 } : {}),
                ...(disturbed && point.interrupt !== 'none' ? { interrupt: { kind: point.interrupt, after: point.moment + (point.by === 'runner' ? 200 : 20) } } : {}),
                ...(point.goes_on_by === 'other' ? { then: point.by === 'runner' ? 'psql' : 'runner' } : {}),
                ...(disturbed && point.lock !== 'none' ? { lock: { table: 'order_item', seconds: 1.5, mode: point.lock === 'read' ? 'access share' : 'row exclusive' } } : {}),
            });
        }
    }
    return {
        name: NAMES.map(name => `${point[name]}`.replace(/\s/g, '-')).join(' '), point, postgresql: point.postgresql, rows: { size: 'small', seed: 42 },
        changes: '^(order_item\\.price_cents|customer\\.notes|orders\\.total_cents|mig_)', ...(hands ? { differs: hands.differs } : {}), steps,
    };
}

// --- the map -------------------------------------------------------------------------
const map = fs.existsSync(path.join(OUT, 'map.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'map.json'), 'utf8')) : { messages: {}, outcomes: {}, parts: {}, met: {}, pairs: {} };
const count = (kind, name) => { const is = map[kind][name] ?? 0; map[kind][name] = is + 1; return is === 0; };
/** A message without its names and numbers, so that the same one is counted once. */
const shape = text => text.replace(/^.*?(NOTICE|ERROR|WARNING):\s+/, '$1: ').replace(/s_[0-9a-f]{16}/g, "<database>").replace(/s1:[0-9a-f…]+/g, "<fingerprint>").replace(/\S+, part [^:]+/g, '<part>').replace(/\d[\d.,:]*( (ms|seconds?|minutes?))?/g, '<n>').replace(/s_[0-9a-f]{16}/g, '<database>').slice(0, 160);
function reached(record) {
    const fresh = [];
    for (const entry of record.steps) {
        const said = [entry.out, entry.dry?.out, ...(entry.runs ?? []).map(each => each.out), ...(entry.again ?? []).map(each => each.out)].filter(Boolean).join('\n');
        for (const message of new Set(said.split('\n').filter(each => each.trim().length > 12 && !/^\s|^CONTEXT|JAVA_TOOL/.test(each)).map(shape))) { if (count('messages', message)) { fresh.push(message); } }
        for (const run of entry.ledger?.runs ?? []) { if (count('outcomes', run.outcome)) { fresh.push(`outcome ${run.outcome}`); } }
        for (const part of entry.ledger?.parts ?? []) { if (count('parts', part.state)) { fresh.push(`part ${part.state}`); } }
        if (entry.step?.interrupt) {
            const at = entry.afterRuns?.parts.filter(each => each.state === 'started' || each.state === 'failed').at(-1);
            if (count('met', `${entry.step.interrupt.kind} at ${at ? `${at.part} ${at.step}/${at.steps}` : entry.runs?.[0]?.disturbed?.includes('over') ? 'nothing: the run was over' : 'no part'}`)) { fresh.push('a new place'); }
        }
    }
    return fresh;
}

// --- playing ---------------------------------------------------------------------------
async function playAll(scenarios, keep = true) {
    const began = Date.now(), limit = Number(process.env.LIMIT_S ?? 3600) * 1000, servers = new Map(), waiting = [...scenarios];
    const tally = { played: 0, broken: 0, by: {}, known: {} };
    const server = version => { if (!servers.has(version)) { const one = new Server(version, `search-${process.pid}-${version}`); servers.set(version, one.up().then(() => one)); } return servers.get(version); };
    const worker = async number => {
        for (let next = waiting.shift(); next && Date.now() - began < limit; next = waiting.shift()) {
            const crashes = next.steps.some(step => step.interrupt?.kind === 'crash');
            const own = crashes ? new Server(next.postgresql, `search-${process.pid}-c${number}`) : undefined;
            let record;
            try { if (own) { await own.up(); } record = await play(next, own ?? await server(next.postgresql)); }
            catch (error) { record = { scenario: next, steps: [], verdicts: [{ property: 'player', holds: false, why: String(error).slice(0, 300) }] }; }
            finally { await own?.down(); }
            tally.played++;
            const fresh = reached(record), known = each => (process.env.KNOWN ?? '').split(',').includes(each.property), all = record.verdicts.filter(each => !each.holds), broken = all.filter(each => !known(each));
            for (const each of all.filter(known)) { tally.known[each.property] = (tally.known[each.property] ?? 0) + 1; }
            record.verdicts = record.verdicts.filter(each => each.holds || !known(each));
            if (next.point) { pairsOf(next.point).forEach(pair => count('pairs', pair)); }
            for (const each of broken) { tally.by[each.property] = (tally.by[each.property] ?? 0) + 1; }
            if (broken.length > 0) {
                tally.broken++;
                if (keep) { fs.writeFileSync(path.join(OUT, 'broken', `${next.name.replace(/[^\w.-]+/g, '_')}.json`), JSON.stringify({ ...next, broken }, null, 1)); fs.writeFileSync(path.join(OUT, 'broken', `${next.name.replace(/[^\w.-]+/g, '_')}.record`), JSON.stringify(record)); }
                console.log(line(record));
            }
            if (fresh.length > 0) { fs.appendFileSync(path.join(OUT, 'fresh.jsonl'), JSON.stringify({ name: next.name, fresh }) + '\n'); }
        }
    };
    try { await Promise.all(Array.from({ length: Number(process.env.WORKERS ?? 6) }, (_, i) => worker(i))); }
    finally { for (const each of servers.values()) { await (await each.catch(() => undefined))?.down(); } fs.writeFileSync(path.join(OUT, 'map.json'), JSON.stringify(map, null, 1)); }
    console.log(`played ${tally.played} of ${scenarios.length} in ${Math.round((Date.now() - began) / 1000)} s; broken ${tally.broken} ${JSON.stringify(tally.by)}; known before ${JSON.stringify(tally.known)}`);
    console.log(`reached: ${Object.keys(map.messages).length} messages, ${Object.keys(map.outcomes).length} outcomes, ${Object.keys(map.met).length} places of an interruption, ${Object.keys(map.pairs).length} pairs`);
    return tally;
}

const [what, given, more] = process.argv.slice(2);
if (what === 'pairs') {
    const { points, all } = covering(random(Number(given ?? 1)));
    console.log(`${points.length} scenarios cover ${all} pairs (seed ${given ?? 1})`);
    await playAll(points.map(scenario));
} else if (what === 'near') {
    const { point } = JSON.parse(fs.readFileSync(given, 'utf8'));
    await playAll(NAMES.flatMap(name => DIMENSIONS[name].filter(value => value !== point[name]).map(value => normal({ ...point, [name]: value }))).map(scenario));
} else if (what === 'again') {
    const one = JSON.parse(fs.readFileSync(given, 'utf8'));
    await playAll(Array.from({ length: Number(more ?? 20) }, () => one), false);
}
