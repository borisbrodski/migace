import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgDump } from '@electric-sql/pglite-tools/pg_dump';
import type { Database, DatabaseProvider, DatabaseRow } from '@openbrod/migace-core';

/**
 * The databases of a command as PGlite instances in memory: one instance per database. Nothing is written to
 * the disk, no server starts, and nothing stays behind when the process ends.
 */
export const PGLITE: DatabaseProvider = {
    async create(): Promise<Database> {
        if (cluster === undefined) {
            // The first database is the new cluster itself. Its files are kept before anybody uses it.
            const first = PGlite.create();
            const files = first.then(pg => pg.dumpDataDir('none'));
            cluster = files;
            files.catch(() => {
                cluster = undefined;
            });
            await files;
            return pgliteDatabase(await first);
        }
        return pgliteDatabase(await PGlite.create({ loadDataDir: await cluster }));
    },
    describe() {
        // The version cannot change while the process runs, and asking for it starts a database.
        described ??= asked();
        return described;
    },
};

/**
 * The files of a new, empty cluster. Every database after the first starts from a copy of them, which takes a
 * fifth of the time of a new cluster.
 */
let cluster: Promise<File | Blob> | undefined;

let described: ReturnType<DatabaseProvider['describe']> | undefined;

async function asked() {
    const database = await PGLITE.create();
    try {
        const [{ version }] = await database.query("select current_setting('server_version') as version") as Array<{ version: string }>;
        return { text: `PostgreSQL ${version} (PGlite ${pgliteVersion()})`, majorVersion: Number(version.split('.')[0]) };
    } finally {
        await database.close();
    }
}

function pgliteDatabase(pg: PGlite): Database {
    return {
        async send(sql, onNotice) {
            const results = await pg.exec(sql, onNotice ? { onNotice: notice => onNotice(notice.message ?? '') } : undefined);
            return (results.at(-1)?.rows ?? []) as DatabaseRow[];
        },
        async query(sql, parameters = []) {
            return (await pg.query<DatabaseRow>(sql, parameters)).rows;
        },
        async load(sql) {
            await pg.exec(sql);
        },
        async dump() {
            // A loaded dump leaves its settings in the session, an empty search path among them, which pg_dump cannot work with.
            await pg.exec('reset all');
            // Without owners and privileges, so that the dump loads into a server without the roles of PGlite.
            const dump = await (await pgDump({ pg, args: ['--no-owner', '--no-privileges'] })).text();
            // pg_dump leaves the session in a transaction that only reads. It ends here, so that the database can go on.
            await pg.exec('rollback');
            return dump;
        },
        async close() {
            await pg.close();
        },
    };
}

function pgliteVersion(): string {
    return installedPackage('@electric-sql/pglite').version;
}

/** The package.json of an installed package, found from its entry: a package need not export the file. */
export function installedPackage(name: string): { version: string, peerDependencies?: Record<string, string> } {
    let folder = path.dirname(createRequire(import.meta.url).resolve(name));
    for (;;) {
        const file = path.join(folder, 'package.json');
        if (fs.existsSync(file)) {
            const found = JSON.parse(fs.readFileSync(file, 'utf8')) as { name?: string, version: string };
            if (found.name === name) {
                return found;
            }
        }
        folder = path.dirname(folder);
    }
}
