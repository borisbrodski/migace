#!/usr/bin/env node
// Writes the names of the functions and procedures that come with PostgreSQL, those in pg_catalog, for each version given.
// The servers are those of the packages of the PostgreSQL project, not of a distributor. A job of the workflow writes the
// lists again every night from the newest packages and fails when the file changes.
// Usage, after npm run build: node tools/postgresql-functions.mjs <folder of the binaries of one version> [<another> ...]
// A version that is not given keeps its list. The file is migql/generators/postgresql/built-in-functions.ts.
import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { startTemporaryServer } from '../databases/postgresql/out/index.js';
import * as committed from '../migql/out/generators/postgresql/built-in-functions.js';
import { listsFile, majorOf, minorOf } from './postgresql-functions/file.mjs';

const target = fileURLToPath(new URL('../migql/generators/postgresql/built-in-functions.ts', import.meta.url));
const lists = { ...committed.BUILT_IN_FUNCTIONS };
const writtenFrom = { ...committed.WRITTEN_FROM };
for (const binaries of process.argv.slice(2)) {
    const server = await startTemporaryServer({ binaries });
    try {
        const client = new pg.Client(server.connection());
        client.on('error', () => undefined);
        await client.connect();
        const serverVersion = (await client.query('show server_version')).rows[0].server_version;
        const names = (await client.query("select proname from pg_proc where pronamespace = 'pg_catalog'::regnamespace group by proname order by proname collate \"C\"")).rows;
        await client.end();
        lists[majorOf(serverVersion)] = names.map(row => row.proname);
        writtenFrom[majorOf(serverVersion)] = minorOf(serverVersion);
        console.log(`PostgreSQL ${serverVersion}: ${names.length} names`);
    } finally {
        await server.stop();
    }
}
fs.writeFileSync(target, listsFile(lists, writtenFrom));
