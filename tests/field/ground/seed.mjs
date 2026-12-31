// tests/field/ground/seed.mjs — fills a bookshop database with rows that look real.
//
//   node tests/field/ground/seed.mjs <database> <small|grown> <seed> [--schema-dir DIR]
//
// The database must exist and hold the bookshop schema of the latest release (install it from
// examples/bookshop/schema/ first, or point --schema-dir at such a folder; the default is
// <repo>/examples/bookshop/schema). The script drops the rows of the six data tables, if any, and
// writes new ones.
//
// Sizes (grown / small): order_item 1,000,000 / 10,000; orders 250,000 / 2,500; customers
// 100,000 / 1,000; books 50,000 / 500; reviews 200,000 / 2,000.
//
// The rows are written with COPY through psql (CSV on stdin), not row by row. The same <seed>
// gives the same rows in every table: the random generator is seeded once and every table draws
// its own stream from a hash of <seed> and the table name, so the tables do not shift rows when
// another table changes size.
//
// Real data: empty values where the schema allows them (customer.email, orders.ship_by,
// review.review_text), texts at the column length, texts with quotes, backslashes, line breaks
// and letters of several scripts, dates at the edges, the largest allowed numbers, customers
// without orders, books without reviews.
//
// Node 22 or newer. No packages.
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SCHEMA_DIR = path.join(HERE, '..', '..', '..', 'examples', 'bookshop', 'schema');

const SIZES = {
    grown: { orderItem: 1_000_000, orders: 250_000, customers: 100_000, books: 50_000, reviews: 200_000 },
    small: { orderItem: 10_000, orders: 2_500, customers: 1_000, books: 500, reviews: 2_000 },
};

// --- argument parsing -----------------------------------------------------------
const args = process.argv.slice(2);
const flags = new Map();
const positional = [];
for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
        const [name, value] = args[i].slice(2).split('=');
        flags.set(name, value ?? args[++i]);
    } else {
        positional.push(args[i]);
    }
}
const [database, sizeName, seedText] = positional;
const schemaDir = flags.get('schema-dir') ?? DEFAULT_SCHEMA_DIR;

if (!database || !sizeName || !seedText) {
    console.error('usage: node seed.mjs <database> <small|grown> <seed> [--schema-dir DIR]');
    process.exit(2);
}
if (!SIZES[sizeName]) {
    console.error(`size must be small or grown, not "${sizeName}"`);
    process.exit(2);
}
const SEED = seedText;
const SIZE = SIZES[sizeName];

if (!fs.existsSync(schemaDir)) {
    console.error(`schema dir not found: ${schemaDir}`);
    process.exit(2);
}

// --- the random generator ------------------------------------------------------
// xorshift64*, one stream per table, seeded from seed + table name.
class Rng {
    constructor(streamSeed) {
        this.state = BigInt.asUintN(64, streamSeed);
    }
    next() {
        let x = this.state;
        x ^= x >> 12n;
        x = BigInt.asUintN(64, x ^ (x << 25n));
        x ^= x >> 27n;
        this.state = x;
        return BigInt.asUintN(64, x * 0x2545F4914F6CDD1Dn);
    }
    int(maxExclusive) { // 0 .. maxExclusive-1
        return Number(this.next() % BigInt(maxExclusive));
    }
    pick(array) {
        return array[this.int(array.length)];
    }
    chance(p) { // true with probability p (p in 0..1000, thousandths)
        return this.int(1000) < p;
    }
}

function streamRng(tableName) {
    const h = createHash('sha256').update(`${SEED}|${tableName}`).digest();
    let seed = 0n;
    for (const byte of h.subarray(0, 8)) seed = (seed << 8n) | BigInt(byte);
    if (seed === 0n) seed = 1n;
    return new Rng(seed);
}

// --- the words the rows are made of --------------------------------------------
// Fictional names for a made-up bookshop. Nothing here is a real person.
const FIRST = ['Ana', 'Bilal', 'Chiara', 'Dmitri', 'Emel', 'Fenna', 'Grégoire', 'Hana', 'Iker', 'Jana',
    'Kofi', 'Lena', 'Mateo', 'Nia', 'Oren', 'Petra', 'Quentin', 'Rosa', 'Sanna', 'Tibor',
    'Uma', 'Vitor', 'Wei', 'Ximena', 'Yuki', 'Zoltan'];
const LAST = ['Aldis', 'Bergström', 'Castellano', 'Dvorak', 'Eriksen', 'Fontaine', 'García', 'Haddad',
    'Ishikawa', 'Jovanovic', 'Kowalski', 'Lindqvist', 'Moreau', 'Novak', 'Okonkwo', 'Petrov',
    'Quiroga', 'Rossi', 'Suzuki', 'Tanaka', 'Usman', 'Varga', 'Wang', 'Xu', 'Yilmaz', 'Zahariadis'];
const TITLE_A = ['The', 'A', 'Notes on', 'Letters from', 'The Last', 'Small', 'The Book of', 'Atlas of',
    'A Field Guide to', 'The Quiet'];
const TITLE_B = ['Harbour', 'Garden', 'Ledger', 'Cartographer', 'Lighthouse', 'Almanac', 'Orchard',
    'Archive', 'Crossing', 'Observatory'];
const TITLE_C = ['at Low Water', 'of the North', 'in Four Seasons', 'and Its Borderlands', 'Revisited',
    'Under Snow', 'by the Sea', 'of the Delta', '1600–1800', 'Recounted'];
const AUTHOR_A = ['M.', 'A.', 'E.', 'L.', 'K.', 'R.', 'S.', 'T.'];
const AUTHOR_B = ['Almeida', 'Brandt', 'Castellan', 'Duras', 'Ekholm', 'Farrokh', 'Griswold', 'Holm',
    'Ibarra', 'Jansen'];
const REVIEW_WORDS = ['well', 'quickly', 'packed', 'read', 'twice', 'gift', 'shelf', 'second', 'edition',
    'margin', 'notes', 'maps', 'illustrations', 'binding', 'paper'];
const REVIEW_ADJ = ['good', 'plain', 'slow', 'short', 'long', 'dense', 'clear', 'strange', 'warm', 'dry'];

// Fixed texts with the awkward characters, used as-is for the edge rows.
const EDGE_TEXTS = [
    'He said "hi" and walked away.',                    // quotes
    'Backslash \\ and a newline \\inside.',               // backslashes
    'First line\nSecond line\nThird line',                // line breaks
    'Ωμεγα λoγος — 日本語のタイトル — Тест — üöä ñ ç',     // several scripts
    '',                                                   // empty
];

// --- CSV helpers ---------------------------------------------------------------
function csvQuote(value) {
    if (value === null || value === undefined) return '';       // empty: COPY reads it as NULL
    const s = String(value);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
}
function row(values) {
    return values.map(csvQuote).join(',') + '\n';
}

// --- table builders -------------------------------------------------------------
// Each builder returns a function(id) -> CSV line, for id = 1..count.

function buildCustomer(rng, id) {
    // name: "First Last", always fits varchar(100). Edge: every 97th name is the longest
    // allowed, a name of several scripts.
    let name;
    if (id % 97 === 0) {
        name = ('Ωμεγα λoγος ' + 'ß'.repeat(100)).slice(0, 100); // exactly 100 characters
    } else {
        name = `${rng.pick(FIRST)} ${rng.pick(LAST)}`;
    }
    // email: empty for every 5th customer (the schema allows it).
    const email = id % 5 === 0 ? '' :
        `${rng.pick(FIRST).toLowerCase()}.${rng.pick(LAST).toLowerCase().replace(/[^a-z]/g, '')}@example.org`;
    // created_at: between 2015-01-01 and 2026-12-31; every 500th at an edge (00:00:00 or 23:59:59).
    const start = Date.UTC(2015, 0, 1, 0, 0, 0) / 1000;
    const end = Date.UTC(2026, 11, 31, 23, 59, 59) / 1000;
    let t = start + Number(rng.next() % BigInt(end - start));
    if (id % 500 === 0) {
        // snap to an edge of the day: 00:00:00 or 23:59:59, exactly.
        const day = new Date(t * 1000);
        t = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(),
            rng.chance(500) ? 0 : 23, rng.chance(500) ? 0 : 59, rng.chance(500) ? 0 : 59) / 1000;
    }
    const created = new Date(t * 1000).toISOString().slice(0, 19).replace('T', ' ');
    const loyalty = rng.pick(['BRONZE', 'SILVER', 'GOLD']);
    return row([id, name, email, created, loyalty]);
}

function buildBook(rng, id) {
    // title varchar(200), author varchar(200), price_cents int (ck_book_price >= 0), stock int.
    let title;
    if (id % 101 === 0) {
        // longest allowed: 200 characters
        title = ('Ω ' + 'x'.repeat(199)).slice(0, 200);
    } else {
        title = `${rng.pick(TITLE_A)} ${rng.pick(TITLE_B)} ${rng.pick(TITLE_C)}`.slice(0, 200);
    }
    const author = id % 101 === 0 ?
        ('Árn ' + 'ö'.repeat(199)).slice(0, 200) :
        `${rng.pick(AUTHOR_A)} ${rng.pick(AUTHOR_B)}`.slice(0, 200);
    // price_cents: int, >= 0. The largest number PostgreSQL int allows is 2147483647; a few books carry it.
    let price;
    if (id % 1000 === 0) price = 2147483647;
    else if (id % 1000 === 1) price = 2147483646;
    else price = 100 + rng.int(5_000_00 - 100); // 1.00 .. 50000.00
    const stock = id % 1000 === 0 ? 0 : rng.int(50);
    return row([id, title, author, price, stock]);
}

function buildReview(rng, id) {
    // review_text varchar(2000), nullable; stars 1..5.
    let text;
    if (id % 500 === 0) {
        text = EDGE_TEXTS[(id / 500) % EDGE_TEXTS.length]; // every 500th: an edge text, including empty
    } else if (id % 50 === 0) {
        text = EDGE_TEXTS[id % EDGE_TEXTS.length];
    } else {
        const words = 5 + rng.int(30);
        const parts = [];
        for (let w = 0; w < words; w++) {
            if (rng.chance(200)) parts.push(rng.pick(REVIEW_ADJ));
            parts.push(rng.pick(REVIEW_WORDS));
        }
        text = parts.join(' ').slice(0, 2000);
    }
    if (text.length > 2000) text = text.slice(0, 2000);
    const stars = 1 + rng.int(5);
    // created_at: after 2015, before now-ish.
    const start = Date.UTC(2015, 0, 1) / 1000;
    const end = Date.UTC(2026, 11, 20) / 1000;
    const t = start + Number(rng.next() % BigInt(end - start));
    const created = new Date(t * 1000).toISOString().slice(0, 19).replace('T', ' ');
    const bookId = 1 + rng.int(SIZE.books);
    const customerId = 1 + rng.int(SIZE.customers);
    return row([id, bookId, customerId, stars, text, created]);
}

// Orders and order items are linked: build orders first (each picks its customer), then items
// (each picks an order that already exists and its price from the book it names).
function buildOrder(rng, id) {
    // status_id: 1..5; the free-text status column is written to match the code (the snippet
    // repair-order-status made them agree). Every 1000th order gets an untidy status value, the
    // way an old application left them.
    const statusId = id % 1000 === 0 ? 5 : 1 + rng.int(5);
    const tidy = { 1: 'OPEN', 2: 'PAID', 3: 'SHIPPED', 4: 'CANCELLED', 5: 'UNKNOWN' }[statusId];
    let status = tidy;
    if (id % 1000 === 0) {
        status = rng.pick(['shipped ', 'Paid', 'no idea', 'SHIPPED', 'unknown ']);
    }
    // created_at: 2020-01-01 .. 2026-12-29; edges every 700th.
    const start = Date.UTC(2020, 0, 1) / 1000;
    const end = Date.UTC(2026, 11, 28, 23, 59, 59) / 1000;
    let t = start + Number(rng.next() % BigInt(end - start));
    if (id % 700 === 0) t = start + rng.int(3600); // first hour of 2020-01-01
    const created = new Date(t * 1000).toISOString().slice(0, 19).replace('T', ' ');
    // total_cents is bigint; the trigger recomputes it from the items, so we set 0 here and
    // let the trigger fill it. Every 700th order gets the largest bigint value directly? No:
    // the trigger would overwrite it. Instead: largest numbers appear in order_item.price_cents.
    const total = 0;
    // ship_by date, nullable: empty for every 4th order, otherwise a date near the creation.
    const shipBy = id % 4 === 0 ? '' :
        new Date((t + 86400 * (1 + rng.int(10))) * 1000).toISOString().slice(0, 10);
    const customerId = 1 + rng.int(SIZE.customers);
    return row([id, customerId, status, created, total, statusId, shipBy]);
}

function buildOrderItem(rng, id) {
    // quantity int, price_cents int. price_cents is the book's price at order time: books carry
    // the largest numbers, so every 1000th item copies the largest allowed price of its book.
    const orderId = 1 + rng.int(SIZE.orders);
    const bookId = 1 + rng.int(SIZE.books);
    const quantity = 1 + rng.int(5);
    let price;
    if (id % 1000 === 0) price = 2147483647;      // the largest int, on a few items
    else if (id % 997 === 0) price = 0;           // and a few free items (ck_book_price is on book, not here)
    else price = 100 + rng.int(5_000_00 - 100);
    return row([id, orderId, bookId, quantity, price]);
}

// --- writing --------------------------------------------------------------------
// Every psql call carries a statement timeout, through PGOPTIONS: when a query is killed on
// the client (timeout, Ctrl-C), the server keeps running it and holds its locks; the timeout
// ends it in the server.
const PGOPTS = {
    ...process.env,
    PGOPTIONS: `-c statement_timeout=${process.env.SEED_STATEMENT_TIMEOUT ?? '20min'}`,
};

function psql(sql) {
    return new Promise((resolve, reject) => {
        const child = spawn('psql', ['-h', process.env.PGHOST || '/workspace/pgrun', '-p', '5432',
            '-d', database, '-v', 'ON_ERROR_STOP=1', '-Atc', sql],
            { stdio: ['ignore', 'pipe', 'pipe'], env: PGOPTS });
        let out = '', err = '';
        child.stdout.on('data', d => out += d);
        child.stderr.on('data', d => err += d);
        child.on('error', reject);
        child.on('close', code => code === 0 ? resolve(out) : reject(new Error(err || `psql exited ${code}`)));
    });
}

function psqlCopy(table, columns, lines) {
    // COPY through psql: CSV on stdin. Returns a promise that resolves when the copy is done.
    return new Promise((resolve, reject) => {
        const copySql = `\\copy ${table} (${columns.join(', ')}) from stdin with (format csv)`;
        const child = spawn('psql', ['-h', process.env.PGHOST || '/workspace/pgrun', '-p', '5432',
            '-d', database, '-v', 'ON_ERROR_STOP=1', '-q', '-c', copySql],
            { stdio: ['pipe', 'pipe', 'pipe'], env: PGOPTS });
        let err = '';
        child.stderr.on('data', d => err += d);
        child.on('error', reject);
        child.on('close', code => code === 0 ? resolve() : reject(new Error(err || `psql copy exited ${code}`)));
        // Write in chunks so a million rows do not sit in one string. Each chunk is written
        // only when the previous one was accepted; write() may return false (backpressure).
        let i = 0;
        const CHUNK = 20_000;
        const writeNext = () => {
            while (i < lines.length) {
                const chunk = lines.slice(i, i + CHUNK).join('');
                i += CHUNK;
                if (!child.stdin.write(chunk)) {
                    child.stdin.once('drain', writeNext);
                    return;
                }
            }
            child.stdin.end();
        };
        writeNext();
    });
}

// Build all lines for a table in order, then copy. A table of 1M rows as one array of strings
// is a few hundred MB at most; this sandbox held more.
//
// The builder gets one rng per table, seeded from the seed and the table name: the same seed
// gives the same rows, and a table does not shift when another table changes size.
function makeBuilder(builder, tableName) {
    const rng = streamRng(tableName);
    return id => builder(rng, id);
}
async function fill(table, columns, count, builder) {
    const t0 = Date.now();
    const lines = new Array(count);
    for (let id = 1; id <= count; id++) lines[id - 1] = builder(id);
    await psqlCopy(table, columns, lines);
    const seconds = ((Date.now() - t0) / 1000).toFixed(1);
    console.log(`${table}: ${count} rows in ${seconds}s`);
}

async function main() {
    // The trigger on order_item recomputes each order total on every insert. A million row
    // inserts would fire it a million times, each doing an update on orders. Drop it for the
    // seeding and put it back at the end: the totals are then written directly.
    const trigger = await psql(
        `select count(*) from pg_trigger where tgname = 'trg_order_item_total' and not tgisinternal`);
    if (trigger.trim() === '1') {
        await psql(`alter table order_item disable trigger trg_order_item_total`);
    }

    try {
        // Empty the data tables first, so the script can run twice on the same database.
        // order_status holds reference rows the schema installed; leave them. (No sequences:
        // the ids are written, and truncate without restart identity is fine.)
        // Wishlist references customer and book, so it must be truncated first if it exists.
        const hasWishlist = await psql(`select 1 from information_schema.tables where table_name = 'wishlist' limit 1`).then(r => r.trim() === '1');
        if (hasWishlist) {
            await psql(`truncate table wishlist, order_item, orders, review, customer, book`);
        } else {
            await psql(`truncate table order_item, orders, review, customer, book`);
        }

        await fill('customer', ['id', 'name', 'email', 'created_at', 'loyalty_level'],
            SIZE.customers, makeBuilder(buildCustomer, 'customer'));
        await fill('book', ['id', 'title', 'author', 'price_cents', 'stock'],
            SIZE.books, makeBuilder(buildBook, 'book'));
        await fill('orders', ['id', 'customer_id', 'status', 'created_at', 'total_cents', 'status_id', 'ship_by'],
            SIZE.orders, makeBuilder(buildOrder, 'orders'));
        await fill('order_item', ['id', 'order_id', 'book_id', 'quantity', 'price_cents'],
            SIZE.orderItem, makeBuilder(buildOrderItem, 'order_item'));
        await fill('review', ['id', 'book_id', 'customer_id', 'stars', 'review_text', 'created_at'],
            SIZE.reviews, makeBuilder(buildReview, 'review'));

        // Recompute the order totals the trigger would have kept, in one pass: a grouped
        // subquery, not a correlated one, or order_item (no index on order_id) is scanned once
        // for every order. Orders without items keep the 0 that was written. The sum is cast
        // to bigint: quantity * price_cents would overflow integer on the largest prices.
        await psql(`update orders o set total_cents = s.t
                    from (select order_id, sum(quantity::bigint * price_cents) t
                          from order_item group by order_id) s
                    where s.order_id = o.id`);

        // The ids above were written by hand, so the sequence that gives the shop its next key
        // still stands at 1: the application's first insert would take a key a seed row holds
        // and fail with a duplicate key. Set it past the largest key of every table that takes
        // one from it (order_status keeps its own five keys).
        await psql(`select setval('bookshop_seq',
                    (select greatest((select max(id) from customer),
                                   (select max(id) from orders),
                                   (select max(id) from order_item),
                                   (select max(id) from review),
                                   (select max(id) from book))))`);
    } finally {
        if (trigger.trim() === '1') {
            await psql(`alter table order_item enable trigger trg_order_item_total`);
        }
    }

    console.log(`done: ${database} (${sizeName}, seed ${SEED})`);
}

main().catch(err => {
    console.error(`seed failed: ${err.message}`);
    process.exit(1);
});