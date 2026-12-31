// paths-2.mjs — the installations of the second tree (story-2.mjs), in the form of paths.mjs: PATHS=./paths-2.mjs.
export const RENAMED = [{ table: 'customer', from: 'email', to: 'mail' }];

/** The join writes the day of the delivery back into the order: the value of the table shipment wins. */
export const WRITTEN_BY_PARTS = ['orders.ship_by'];
export const OVERWRITTEN = ['orders.ship_by'];

/** For the walks: the oldest release that a database may have to take one with an archive, and the releases without customer.notes. */
export const ARCHIVED = new Map([['1.3.0', '1.1.0'], ['2.2.0', '1.1.0']]);
export const WITHOUT_NOTES = ['1.0.0', '1.1.0', '1.2.0', '1.3.0', '2.0.0', '2.1.0', '2.2.0'];

/** What the data parts have to have done, asked after finish: the lines that it gives are what is wrong. */
export async function moved({ server, database, from, to, old }) {
    const before = ['1.0.0'].includes(from), after = to === '2.2.0', last = old.last.orders ?? {}, wrong = [];
    const days = new Map((await server.json(database, `select id, ship_by from orders where id between ${old.base} and ${old.base + 9_999_999}`)).map(each => [String(each.id), each.ship_by]));
    if (before && !after) {
        // Split: every order that has a day has a row in shipment, also those that the old release wrote while start ran.
        const there = new Set((await server.json(database, 'select distinct order_id as id from shipment')).map(each => String(each.id)));
        for (const id of [...days].filter(([, day]) => day !== null).map(([id]) => id)) { if (!there.has(id)) { wrong.push(`the order ${id} has a day and no shipment`); } }
    } else if (!before && after) {
        // Joined: the last day that the old release wrote into shipment for an order stands in the order.
        const wanted = {};
        for (const row of Object.values(old.last.shipment ?? {})) { if (row.ship_by && !(wanted[row.order_id] > row.ship_by)) { wanted[row.order_id] = row.ship_by; } }
        for (const [id, day] of Object.entries(wanted)) { if (days.has(id) && String(days.get(id)).slice(0, 10) !== day) { wrong.push(`the order ${id} has the day ${days.get(id)}, and shipment had ${day}`); } }
        if (Object.keys(wanted).length === 0) { wrong.push('no shipment was written: nothing is proven'); }
    }
    if (Object.keys(last).length === 0) { wrong.push('no order was written: nothing is proven'); }
    return wrong;
}

const ways = [
    ['line-1', '1.0.0 1.1.0 1.2.0 1.3.0'], ['line-2', '2.0.0 2.1.0 2.2.0'],
    ['every-release', '1.0.0 1.1.0 1.2.0 2.1.0 2.2.0'], ['with-the-archive', '1.0.0 1.1.0 1.2.0 1.3.0 2.2.0'],
    ['before-the-correction', '1.0.0 1.1.0 2.0.0 2.1.0 2.2.0'], ['after-the-correction', '1.2.0 2.1.0 2.2.0'], ['jump-1.2', '1.2.0 2.2.0'], ['jump-1.1', '1.1.0 2.2.0'],
    ['first-to-2.0', '1.0.0 2.0.0 2.2.0'], ['first-to-2.1', '1.0.0 2.1.0 2.2.0'], ['jump-1', '1.0.0 1.2.0 1.3.0'],
    // refused: 2.0.0 and 2.1.0 lack what the other one has run; 1.0.0 is older than the archive of 1.3.0 and 2.2.0
    ['unmerged', '1.2.0 2.0.0 2.1.0'], ['unmerged-phone', '1.3.0 2.1.0 2.2.0'], ['too-old', '1.0.0 1.3.0 1.1.0 1.3.0'], ['too-old-2', '1.0.0 2.2.0 1.1.0 2.2.0'], ['back', '2.1.0 1.3.0 2.0.0 2.2.0'],
];
const VERSIONS = [18, 17, 16, 15];
export const INSTALLATIONS = [
    ...ways.map(([name, path], i) => ({ kind: 'plain', name, path: path.split(' '), postgresql: VERSIONS[i % 4], seed: 500 + i })),
    ...['every-release', 'before-the-correction', 'with-the-archive'].map((name, i) => ({ kind: 'more', name: `${name}-more-rows`, path: ways.find(each => each[0] === name)[1].split(' '), postgresql: VERSIONS[(i + 1) % 4], seed: 600 + i, rows: 1500, rate: 80 })),
    { kind: 'special', name: 'rolled-back', path: ['1.0.0', '1.1.0', '2.1.0', '2.2.0'], postgresql: 18, seed: 701, events: { '1.1.0': { rollback: true }, '2.1.0': { rollback: true }, '2.2.0': { rollback: true } } },
];
