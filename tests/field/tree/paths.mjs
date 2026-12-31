// paths.mjs — the installations of T7 as data: each with its PostgreSQL, the seed of its rows and its way through the tree.
//
// A move to a release that does not list the one before as compatible has to be refused; the installation then stays
// where it is and goes on with the next release of its path.

/** A column that has two names for a time. */
export const RENAMED = [
    { table: 'book', from: 'author', to: 'written_by' },
    { table: 'review', from: 'customer_id', to: 'reviewer_id' },
    { table: 'review', from: 'headline', to: 'title' },
];

/** Columns whose rows a data part of the tree changes on purpose: notes and e-mail addresses that were empty. */
export const WRITTEN_BY_PARTS = ['customer.notes', 'customer.email'];

const ways = [
    // every release of one line in order
    ['line-1', '1.0.0 1.1.0 1.2.0 1.3.0'],
    ['line-2', '2.0.0 2.1.0 2.2.0 2.3.0'],
    ['line-3', '3.0.0 3.1.0 3.2.0'],
    // from the first release of a line to its last
    ['jump-1', '1.0.0 1.3.0'],
    ['jump-2', '2.0.0 2.3.0'],
    ['jump-3', '3.0.0 3.2.0'],
    // from one line to another
    ['change-1-2', '1.3.0 2.2.0 2.3.0'],
    ['change-2-3', '2.3.0 3.2.0'],
    ['early-2', '1.1.0 2.0.0 2.1.0'],
    ['late-2', '1.2.0 2.1.0 2.3.0'],
    ['first-to-2.3', '1.0.0 2.3.0 3.2.0'],
    ['1-to-3', '1.2.0 3.0.0 3.1.0 3.2.0'],
    ['first-to-3', '1.0.0 3.0.0 3.2.0'],
    ['2-to-3', '2.1.0 3.0.0 3.2.0'],
    ['2.0-to-3.1', '2.0.0 3.1.0 3.2.0'],
    // the correction of 1.3.0 is not in 2.1.0 and 3.0.0: refused; 2.2.0 and 3.1.0 have it, 3.1.0 takes no 1.x
    ['unmerged', '1.3.0 2.1.0 2.2.0'],
    ['unmerged-3', '1.3.0 3.0.0 3.1.0 2.3.0 3.2.0'],
    ['unmerged-2.2', '2.2.0 3.0.0 3.1.0'],
    // back to an older release: refused
    ['back-1', '1.2.0 1.1.0 1.3.0 1.0.0'],
    ['back-line', '2.1.0 1.3.0 1.2.0 2.2.0'],
    ['back-3', '3.0.0 2.1.0 2.3.0 3.1.0'],
    // everything there is
    ['long-way', '1.0.0 1.1.0 2.0.0 2.1.0 3.0.0 3.1.0 3.2.0'],
    ['long-way-2', '1.0.0 1.1.0 1.2.0 1.3.0 2.2.0 2.3.0 3.2.0'],
    ['skip', '1.1.0 1.3.0 2.3.0 3.2.0'],
    // to the releases with an archive
    ['end-of-3', '3.2.0 3.3.0 3.4.0'],
    ['jump-end', '2.0.0 3.4.0'],
    ['2.3-to-end', '2.3.0 3.4.0'],
    ['3.0-to-end', '3.0.0 3.3.0 3.4.0'],
    ['whole-tree', '1.0.0 1.1.0 2.0.0 2.1.0 2.2.0 2.3.0 3.2.0 3.3.0 3.4.0'],
    // older than the archive: 2026-12-31-too-old-names-a-release-that-refuses-the-database.md
    ['too-old-1.1', '1.1.0 3.4.0 2.0.0 3.4.0'],
    ['too-old-1.2', '1.2.0 3.4.0 2.0.0 2.1.0 3.4.0'],
    ['too-old-1.3', '1.3.0 3.4.0 2.0.0 2.2.0 3.4.0'],
];

const VERSIONS = [18, 17, 16, 15];

export const INSTALLATIONS = [
    ...ways.map(([name, path], i) => ({ kind: 'plain', name, path: path.split(' '), postgresql: VERSIONS[i % 4], seed: 100 + i })),
    // the same way on another PostgreSQL, with other rows and more of them
    ...['line-1', 'line-2', 'line-3', 'change-1-2', 'long-way', 'long-way-2'].map((name, i) => ({
        kind: 'more', name: `${name}-more-rows`, path: ways.find(each => each[0] === name)[1].split(' '), postgresql: VERSIONS[(i + 2) % 4], seed: 200 + i, rows: 1500, rate: 80,
    })),
    // what happens to an installation, by the release that it moves to
    { kind: 'special', name: 'rolled-back', path: ['1.1.0', '2.0.0', '3.0.0'], postgresql: 18, seed: 301, events: { '2.0.0': { rollback: true }, '3.0.0': { rollback: true } } },
    { kind: 'special', name: 'stays-between', path: ['1.0.0', '1.1.0', '2.0.0'], postgresql: 18, seed: 302, events: { '1.1.0': { early: ['1.2.0', '2.0.0', '1.0.0'] }, '2.0.0': { early: ['2.1.0', '3.0.0', '1.1.0'] } } },
    { kind: 'special', name: 'finish-fails', path: ['2.1.0', '2.2.0', '2.3.0'], postgresql: 18, seed: 303, events: {
        '2.2.0': { before: "update book set title = '' where id = (select min(id) from book)", failsAtFinish: true, repair: "update book set title = 'found again' where title = ''", changes: ['book.title'] },
    } },
    { kind: 'special', name: 'start-fails', path: ['2.1.0', '2.2.0', '2.3.0'], postgresql: 18, seed: 304, events: {
        '2.2.0': { before: "alter table customer add constraint own_notes check (notes not like 'level %')", failsAtStart: true, repair: 'alter table customer drop constraint own_notes' },
    } },
    { kind: 'special', name: 'by-hand', path: ['1.1.0', '2.0.0', '2.2.0', '2.3.0'], postgresql: 18, seed: 305, own: /own_|ix_orders_customer/, events: {
        '2.0.0': { before: 'create index own_book_author on book (author); create index own_ship on orders (ship_by, id); create table own_notes (id bigint primary key, t text)' },
        '2.2.0': { before: 'drop index ix_orders_customer; create index own_created on orders (created_at)' },
    } },
    { kind: 'special', name: 'pooled', path: ['1.1.0', '2.1.0', '3.0.0'], postgresql: 18, seed: 306, pooled: true },
    { kind: 'special', name: 'pooled-wrong-address', path: ['1.0.0', '1.3.0'], postgresql: 18, seed: 307, pooled: true, events: { '1.3.0': { throughThePooler: true } } },
];
