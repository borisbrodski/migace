#!/usr/bin/env node
// load.mjs — plays the users of the bookshop sample against its HTTP interface.
//
//   node load.mjs --url http://127.0.0.1:18100 --rate <requests per second> \
//                 --seconds <n> --record <file> --seed <n> [--ids books=500,customers=1000,orders=2500,order-items=10000,reviews=2000]
//
// A steady rate: request i starts at begin + i/rate, whether the ones before have answered or
// not; the record's "start" is that planned time and "duration" counts from it. No retry: a
// connection error is recorded as a string, a request that takes more than 30 s as "timeout".
// 80 of every 100 requests are reads, 20 are writes; both touch all six tables. Order statuses
// are written seldom (1 of 100 writes), with a code nobody else has. Writes of an order item go
// to an order this load made itself, with small numbers: some seeded orders hold amounts at the
// edge where the trigger of the bookshop overflows (t2-bookshop-trigger-overflow.md).
// Ends after --seconds or on SIGTERM; the record is complete either way.
//
// The ids for reading come from --ids, which names what the seed wrote (the seed's ids have no
// gaps: checked). Node 22 or newer. No packages. The file ends with a line break.
import * as fs from 'node:fs';

const args = process.argv.slice(2);
const flags = new Map();
for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
        const [name, value] = args[i].slice(2).split('=');
        flags.set(name, value ?? args[++i]);
    }
}
const url = flags.get('url');
const rate = Number(flags.get('rate'));
const seconds = Number(flags.get('seconds'));
const recordPath = flags.get('record');
const seedText = flags.get('seed');
const idsText = flags.get('ids') ?? 'books=500,customers=1000,orders=2500,order-items=10000,reviews=2000';

if (!url || !(rate > 0) || !(seconds > 0) || !recordPath || !seedText) {
    console.error('usage: node load.mjs --url URL --rate RPS --seconds N --record FILE --seed N [--ids books=500,customers=1000,orders=2500,order-items=10000,reviews=2000]');
    process.exit(2);
}
const IDS = {};
for (const part of idsText.split(',')) {
    const [name, value] = part.split('=');
    IDS[name] = Number(value);
}

// --- the random generator: the same seed gives the same plan ------------------------
class Rng {
    constructor(state) { this.state = BigInt.asUintN(64, BigInt(state)); }
    next() {
        let x = this.state;
        x ^= x >> 12n;
        x = BigInt.asUintN(64, x ^ (x << 25n));
        x ^= x >> 27n;
        this.state = x;
        return BigInt.asUintN(64, x * 0x2545F4914F6CDD1Dn);
    }
    int(maxExclusive) { return Number(this.next() % BigInt(maxExclusive)); }
    pick(array) { return array[this.int(array.length)]; }
}
const rng = new Rng(seedText);

// --- the plan of one request ---------------------------------------------------------
// Reads take ids of the seeded rows. Writes: customers, books and reviews are free rows; an
// order names a customer of the load (or a seeded one when the load made none yet) and a status
// the seed left; an order item names an order this load made and a book of the load, so that the
// trigger sums small numbers — some seeded orders hold amounts at the edge where it overflows.
// A status write comes 1 of 100 writes, with a code nobody else has; its key the endpoint needs
// from the caller, so it is taken far above every key of the seed.
const loadIds = { books: [], customers: [], orders: [] };
let writesSeen = 0; // writes planned so far, for the status write's 1 of 100

function pickWriteKind() {
    // The five tables whose rows the load writes freely, evenly.
    return rng.pick(['customers', 'books', 'reviews', 'orders', 'order-items']);
}

function planRequest(i) {
    if (rng.int(100) < 80) { // a read: 80 of 100
        const kind = rng.pick(['books', 'customers', 'orders', 'order-items', 'reviews', 'order-statuses']);
        const max = kind === 'order-statuses' ? 5 : IDS[kind]; // the seed left five statuses
        const id = 1 + rng.int(max);
        const path = kind === 'order-items' ? `/order-items/${id}` : `/${kind}/${id}`;
        return { kind: 'read', method: 'GET', path, body: null, tag: kind };
    }
    writesSeen++;
    if (writesSeen % 100 === 0) { // a status write: 1 of every 100 writes
        const body = { id: 1_000_000 + i, code: `LOAD-${seedText}-${i}`, label: 'A status of the load' };
        return { kind: 'write', method: 'POST', path: '/order-statuses', body, tag: 'order-statuses' };
    }
    const kind = pickWriteKind();
    if (kind === 'customers') {
        const body = { name: `Load customer ${i}`, email: `load${i}@example.org`, loyaltyLevel: rng.pick(['BRONZE', 'SILVER', 'GOLD']) };
        return { kind: 'write', method: 'POST', path: '/customers', body, tag: kind };
    }
    if (kind === 'books') {
        const body = { title: `Load book ${i}`, author: 'The Tester', priceCents: 100 + rng.int(4900), stock: rng.int(50) };
        return { kind: 'write', method: 'POST', path: '/books', body, tag: kind };
    }
    if (kind === 'reviews') {
        const bookId = loadIds.books.length > 0 ? rng.pick(loadIds.books) : 1;
        const customerId = loadIds.customers.length > 0 ? rng.pick(loadIds.customers) : 1 + rng.int(IDS.customers);
        const body = { bookId, customerId, stars: 1 + rng.int(5), text: `Load review ${i}` };
        return { kind: 'write', method: 'POST', path: '/reviews', body, tag: kind };
    }
    if (kind === 'orders') {
        const customerId = loadIds.customers.length > 0 ? rng.pick(loadIds.customers) : 1 + rng.int(IDS.customers);
        const body = { customerId, statusId: 1 + rng.int(5), shipBy: '2027-06-15' };
        return { kind: 'write', method: 'POST', path: '/orders', body, tag: kind };
    }
    // order-items: to an order of this load, with small numbers.
    if (loadIds.orders.length === 0 || loadIds.books.length === 0) {
        // No order or book of this load yet: write a customer instead, so no request fails.
        const body = { name: `Load customer ${i}`, email: `load${i}@example.org`, loyaltyLevel: 'BRONZE' };
        return { kind: 'write', method: 'POST', path: '/customers', body, tag: 'customers' };
    }
    const body = { orderId: rng.pick(loadIds.orders), bookId: loadIds.books.length > 0 ? rng.pick(loadIds.books) : 1, quantity: 1 + rng.int(5) };
    return { kind: 'write', method: 'POST', path: '/order-items', body, tag: kind };
}

// --- the record ----------------------------------------------------------------------
const out = fs.createWriteStream(recordPath, { flags: 'w' });
const counts = new Map();
let sent = 0, recorded = 0;

function writeRecord(rec) {
    const key = typeof rec.result === 'number' ? `${rec.result}` : `error: ${rec.result}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    recorded++;
    out.write(JSON.stringify(rec) + '\n');
}

async function sendOne(plan, plannedStart) {
    const startMs = plannedStart; // the planned time: begin + i/rate
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    const opts = { method: plan.method, signal: controller.signal };
    if (plan.body != null) {
        opts.headers = { 'content-type': 'application/json' };
        opts.body = JSON.stringify(plan.body);
    }
    let result;
    try {
        const res = await fetch(url + plan.path, opts);
        result = res.status;
        if (plan.kind === 'write' && result === 201) {
            // Keep the keys of the rows this load made, so later writes can name them.
            try {
                const data = await res.json();
                if (plan.tag === 'customers' && data.id != null) loadIds.customers.push(data.id);
                if (plan.tag === 'books' && data.id != null) loadIds.books.push(data.id);
                if (plan.tag === 'orders' && data.id != null) loadIds.orders.push(data.id);
            } catch { /* the body is not needed */ }
        }
    } catch (err) {
        result = controller.signal.aborted || err.name === 'AbortError' ? 'timeout' : String(err.message || err);
    } finally {
        clearTimeout(timer);
    }
    writeRecord({ start: startMs, duration: Date.now() - startMs, kind: plan.kind, endpoint: plan.path, result });
}

// --- the steady rate ------------------------------------------------------------------
const total = Math.round(rate * seconds);
const begin = Date.now() + 250; // a little room, so the first request is not late
let next = 0;
let stopping = false;
const inflight = new Set();

function schedule() {
    if (!stopping && next < total) {
        const plan = planRequest(next);
        const when = begin + (next / rate) * 1000;
        const wait = when - Date.now();
        const go = () => {
            if (stopping) { schedule(); return; } // on a signal: no new request, the ones running finish
            sent++;
            const p = sendOne(plan, when);
            inflight.add(p);
            p.finally(() => inflight.delete(p));
            next++;
            schedule();
        };
        if (wait > 0) { setTimeout(go, wait); }
        else go(); // behind: send now, do not catch up in a burst
    }
    // Done after --seconds once every request has answered, or after a signal once the ones
    // still running have answered: the requests not yet planned are dropped.
    if (stopping ? inflight.size === 0 : (next >= total && inflight.size === 0)) done();
    else if (stopping) setTimeout(schedule, 50);
}

function done() {
    out.end(() => {
        const parts = [...counts.entries()].sort().map(([k, v]) => `${k}: ${v}`);
        console.log(`sent ${sent}, recorded ${recorded}`);
        console.log(parts.join('\n'));
        process.exit(0);
    });
}

process.on('SIGTERM', () => { stopping = true; });
process.on('SIGINT', () => { stopping = true; });

schedule();
