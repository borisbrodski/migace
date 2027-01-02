import { readText } from '@openbrod/migace-core';
import { collationsOfLanguages } from './icu-collations.js';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import type { Database, DatabaseProvider, DatabaseRow } from '@openbrod/migace-core';
import { type Watch, watcher } from './still-waiting.js';
import { passingWholeMessages } from './whole-messages.js';

/**
 * The databases of a command as PGlite instances in memory: one instance per database. Nothing is written to
 * the disk, no server starts, and nothing stays behind when the process ends.
 */
export const PGLITE: DatabaseProvider = pgliteWatchedBy();

/**
 * How many locks PostgreSQL has room for, for each transaction that can run. A transaction holds one for every table
 * and index that it creates or reads, and the load of a dump is one transaction. With the 64 of PostgreSQL a schema
 * of 3,500 tables with a key and an index did not load; with 1024 one of 20,000 does, for 50 MB more at the start.
 * The thread of the databases has the same number in its own file.
 */
export const LOCKS_OF_A_TRANSACTION = 1024;
const SETTINGS = { postgresqlconf: [`max_locks_per_transaction = ${LOCKS_OF_A_TRANSACTION}`] };

/** After how long a call that has not returned is named, and where: half a minute, on the error output. */
export const WATCH_OF_A_COMMAND = { after: 30_000, to: 2 };

let watchOfACommand: Watch | undefined;

/** The databases in memory, with the watch that names a call which does not return: that of a command, or another one for a test. */
export function pgliteWatchedBy(given?: Watch): DatabaseProvider {
    // The watch of a command starts with the first database: a command that starts none has no second thread.
    const watch: Watch = given ?? Object.assign(<T>(doing: string, call: () => Promise<T>) => (watchOfACommand ??= watcher(WATCH_OF_A_COMMAND))(doing, call), { end: () => undefined });
    return {
    async create(): Promise<Database> {
        // The engine is loaded by the first database: a command that starts none never loads it.
        const { PGlite } = await import('@electric-sql/pglite');
        if (cluster === undefined) {
            // The first database is the new cluster itself. Its files are kept before anybody uses it, with its settings.
            const first = PGlite.create(SETTINGS);
            const files = first.then(pg => pg.dumpDataDir('none'));
            cluster = files;
            files.catch(() => {
                cluster = undefined;
            });
            await files;
            return pgliteDatabase(await first, watch);
        }
        return pgliteDatabase(await PGlite.create({ loadDataDir: await cluster }), watch);
    },
    async restore(files: Uint8Array): Promise<Database> {
        const { PGlite } = await import('@electric-sql/pglite');
        return pgliteDatabase(await PGlite.create({ ...SETTINGS, loadDataDir: new Blob([files as Uint8Array<ArrayBuffer>]) }), watch);
    },
    describe() {
        // The version cannot change while the process runs.
        described ??= describeEngine();
        return described;
    },
    };
}

/**
 * The files of a new, empty cluster. Every database after the first starts from a copy of them, which takes a
 * fifth of the time of a new cluster.
 */
let cluster: Promise<File | Blob> | undefined;

let described: ReturnType<DatabaseProvider['describe']> | undefined;

/**
 * The PostgreSQL that a version of PGlite is. A command says on which PostgreSQL the tool works; starting a database
 * to ask takes about a second and a gigabyte of memory, and the answer belongs to the version of PGlite. A test starts
 * a database and compares: after an upgrade of PGlite it fails until the pair is written again.
 */
export const ENGINE = { pglite: '0.5.17', postgresql: '18.7' };

/** What the databases are. With the PGlite that `known` names no database starts; with another one a database is asked. */
export async function describeEngine(known = ENGINE): Promise<{ text: string, majorVersion: number }> {
    const installed = installedPackage('@electric-sql/pglite').version;
    const version = installed === known.pglite ? known.postgresql : await asked();
    return { text: `PostgreSQL ${version} (PGlite ${installed})`, majorVersion: Number(version.split('.')[0]) };
}

async function asked(): Promise<string> {
    const database = await PGLITE.create();
    try {
        const [{ version }] = await database.query("select current_setting('server_version') as version") as Array<{ version: string }>;
        return version;
    } finally {
        await database.close();
    }
}

function pgliteDatabase(pg: PGlite, watch: Watch): Database {
    /** The collations of languages that the text names are there before it is sent. */
    const withCollations = async (sql: string) => {
        for (const collation of collationsOfLanguages(sql)) {
            // A session that only reads, as that of a dry run, cannot make one: the statement that names it says then what PostgreSQL says.
            await pg.exec(collation).catch(() => undefined);
        }
    };
    return {
        async send(sql, onNotice) {
            await withCollations(sql);
            const results = await watch('running a statement', () => pg.exec(sql, onNotice ? { onNotice: notice => onNotice(notice.message ?? '') } : undefined));
            return (results.at(-1)?.rows ?? []) as DatabaseRow[];
        },
        async query(sql, parameters = []) {
            await withCollations(sql);
            return (await watch('answering a question', () => pg.query<DatabaseRow>(sql, parameters))).rows;
        },
        async load(sql) {
            await withCollations(sql);
            await watch('loading a dump', () => pg.exec(sql));
        },
        dump() {
            return watch('writing the dump of the database', () => dumpOf(pg));
        },
        async keep() {
            // Compressed, the files of a schema of 200 tables are 5 MB in place of 45.
            return watch('writing the files of the database', async () => new Uint8Array(await (await pg.dumpDataDir('gzip')).arrayBuffer()));
        },
        async close() {
            await pg.close();
        },
    };
}

/** The dump of a database, as pg_dump of PGlite writes it. */
async function dumpOf(pg: PGlite): Promise<string> {
    // A loaded dump leaves its settings in the session, an empty search path among them, which pg_dump cannot work with.
    await pg.exec('reset all');
    // Without owners and privileges, so that the dump loads into a server without the roles of PGlite.
    const { pgDump } = await import('@electric-sql/pglite-tools/pg_dump');
    // pg_dump writes a long query in pieces, and the database must get whole messages: see whole-messages.ts.
    const dump = await (await pgDump({ pg: passingWholeMessages(pg), args: ['--no-owner', '--no-privileges'] })).text();
    // pg_dump leaves the session in a transaction that only reads. It ends here, so that the database can go on.
    await pg.exec('rollback');
    return dump;
}

/** The package.json of an installed package, found from its entry: a package need not export the file. */
export function installedPackage(name: string): { version: string, peerDependencies?: Record<string, string> } {
    let folder = path.dirname(createRequire(import.meta.url).resolve(name));
    for (;;) {
        const file = path.join(folder, 'package.json');
        if (fs.existsSync(file)) {
            const found = JSON.parse(readText(file)) as { name?: string, version: string };
            if (found.name === name) {
                return found;
            }
        }
        folder = path.dirname(folder);
    }
}
