// The thread in which the databases of a language server live. A database of PGlite works in the thread that asks
// it, and keeps that thread from everything else while it starts or runs a statement: more than a second for the
// first database. Here that is a thread of its own, and the one that asks stays free.
//
// This file is JavaScript and loads nothing of MIG-Ace, so that it runs as it is: from the sources, from the build,
// and from the npm package, where it lies next to the bundled code.
//
// A message is { call, operation, database, args }; the answer is { call, result } or { call, error }.
import { Blob } from 'node:buffer';
import { parentPort } from 'node:worker_threads';
import { PGlite } from '@electric-sql/pglite';

/** The databases of this thread, by the number under which the other side knows them. */
const databases = new Map();
let last = 0;

/** The files of a new, empty cluster: every database after the first starts from a copy of them, in a fifth of the time. */
let cluster;

/** Room for the locks of a transaction on a schema of many thousand tables: LOCKS_OF_A_TRANSACTION of pglite-database.ts, which a test holds against this. */
const SETTINGS = { postgresqlconf: ['max_locks_per_transaction = 1024'] };

async function created() {
    if (cluster === undefined) {
        const first = await PGlite.create(SETTINGS);
        cluster = await first.dumpDataDir('none');
        return first;
    }
    return PGlite.create({ loadDataDir: cluster });
}

function known(pg) {
    databases.set(++last, pg);
    return last;
}

/**
 * The collations of languages that a text names, such as "de-x-icu": a server has them from initdb, the PostgreSQL in
 * memory has only the rules. The same as collationsOfLanguages of icu-collations.ts, which this file cannot load.
 */
const OF_A_LANGUAGE = /"([A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*)-x-icu"/g;
async function withCollations(pg, sql) {
    for (const tag of new Set([...sql.matchAll(OF_A_LANGUAGE)].map(found => found[1]))) {
        // A session that only reads cannot make one: the statement that names it says then what PostgreSQL says.
        await pg.exec(`create collation if not exists pg_catalog."${tag}-x-icu" (provider = icu, locale = '${tag}')`).catch(() => undefined);
    }
}

/** A database of this thread as the code of MIG-Ace takes one: statements and questions. */
const asDatabase = pg => ({
    send: async sql => {
        await withCollations(pg, sql);
        return (await pg.exec(sql)).at(-1)?.rows ?? [];
    },
    query: async (sql, parameters = []) => {
        await withCollations(pg, sql);
        return (await pg.query(sql, parameters)).rows;
    },
});

/** The code of a run for names, by the address of its module: loaded once. */
const runs = new Map();

const operations = {
    // The whole run of the parts of a snippet, here, with the module that the other side names. One call in place of
    // one for every statement: an answer waits for the thread that asked, and that thread has other work.
    statesOfParts: async (pg, module, schema, ledgerPrefix, parts) => {
        if (!runs.has(module)) {
            runs.set(module, import(module));
        }
        return (await runs.get(module)).statesOfParts(asDatabase(pg), schema, ledgerPrefix, parts);
    },
    create: async () => known(await created()),
    restore: async (_, files) => known(await PGlite.create({ ...SETTINGS, loadDataDir: new Blob([files]) })),
    send: (pg, sql) => asDatabase(pg).send(sql),
    query: (pg, sql, parameters) => asDatabase(pg).query(sql, parameters),
    // Compressed, the files of a schema of 200 tables are 5 MB in place of 45.
    keep: async pg => new Uint8Array(await (await pg.dumpDataDir('gzip')).arrayBuffer()),
    close: pg => pg.close(),
};

parentPort.on('message', async ({ call, operation, database, args }) => {
    try {
        const pg = databases.get(database);
        if (database !== undefined && pg === undefined) {
            throw new Error('The database is closed.');
        }
        if (operation === 'close') {
            databases.delete(database);
        }
        parentPort.postMessage({ call, result: await operations[operation](pg, ...args) });
    } catch (error) {
        // An error of PostgreSQL has a code, which says what kind it is: a table that does not exist, a column that does not.
        // And where it names one, the character of the statement at which it stopped.
        parentPort.postMessage({ call, error: { message: error?.message ?? String(error), code: error?.code, position: error?.position } });
    }
});
