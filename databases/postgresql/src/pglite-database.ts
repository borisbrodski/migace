import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgDump } from '@electric-sql/pglite-tools/pg_dump';
import type { Database, DatabaseProvider, DatabaseRow } from '@migace/core';

/**
 * The databases of a command as PGlite instances in memory: one instance per database. Nothing is written to
 * the disk, no server starts, and nothing stays behind when the process ends.
 */
export const PGLITE: DatabaseProvider = {
    async create(): Promise<Database> {
        return pgliteDatabase(await PGlite.create());
    },
    async describe() {
        const pg = await PGlite.create();
        try {
            const { rows } = await pg.query<{ version: string }>("select current_setting('server_version') as version");
            return { text: `PostgreSQL ${rows[0].version} (PGlite ${pgliteVersion()})`, majorVersion: Number(rows[0].version.split('.')[0]) };
        } finally {
            await pg.close();
        }
    },
};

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
            return (await pgDump({ pg, args: ['--no-owner', '--no-privileges'] })).text();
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
