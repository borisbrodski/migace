// paths.mjs — the installations of T7 as data: each with its PostgreSQL, the seed of its rows and its way through the tree.
//
// A move to a release that does not list the one before as compatible has to be refused; the installation then stays
// where it is and goes on with the next release of its path.

/** A column that has two names for a time. */
export const RENAMED = [
    { table: 'book', from: 'author', to: 'written_by' },
    { table: 'review', from: 'customer_id', to: 'reviewer_id' },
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
];

const VERSIONS = [18, 17, 16, 15];

export const INSTALLATIONS = [
    ...ways.map(([name, path], i) => ({ name, path: path.split(' '), postgresql: VERSIONS[i % 4], seed: 100 + i })),
    // the same way on another PostgreSQL, with other rows and more of them
    ...['line-1', 'line-2', 'line-3', 'change-1-2', 'long-way', 'long-way-2'].map((name, i) => ({
        name: `${name}-more-rows`, path: ways.find(each => each[0] === name)[1].split(' '), postgresql: VERSIONS[(i + 2) % 4], seed: 200 + i, rows: 1500, rate: 80,
    })),
];
