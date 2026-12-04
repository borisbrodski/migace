#!/usr/bin/env node
// Writes the names of the functions and procedures that come with PostgreSQL, those in pg_catalog, for each version given.
// Usage, after npm run build: node tools/postgresql-functions.mjs <folder of the binaries of one version> [<another> ...]
// A version that is not given keeps its list. The file is migql/generators/postgresql/built-in-functions.ts.
import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { startTemporaryServer } from '../databases/postgresql/out/index.js';
import { BUILT_IN_FUNCTIONS } from '../migql/out/generators/postgresql/built-in-functions.js';

const target = fileURLToPath(new URL('../migql/generators/postgresql/built-in-functions.ts', import.meta.url));
const lists = { ...BUILT_IN_FUNCTIONS };
for (const binaries of process.argv.slice(2)) {
    const server = await startTemporaryServer({ binaries });
    try {
        const client = new pg.Client(server.connection());
        client.on('error', () => undefined);
        await client.connect();
        const version = Number((await client.query('show server_version_num')).rows[0].server_version_num.slice(0, -4));
        const names = (await client.query("select proname from pg_proc where pronamespace = 'pg_catalog'::regnamespace group by proname order by proname collate \"C\"")).rows;
        await client.end();
        lists[version] = names.map(row => row.proname);
        console.log(`PostgreSQL ${version}: ${names.length} names`);
    } finally {
        await server.stop();
    }
}
const versions = Object.keys(lists).map(Number).sort((a, b) => a - b);
fs.writeFileSync(target, [
    '// Written by tools/postgresql-functions.mjs from the catalogue of each version. Do not change it by hand.',
    '',
    '/** The names of the functions and procedures in pg_catalog, for each major version of PostgreSQL that has a list. */',
    'export const BUILT_IN_FUNCTIONS: Record<number, readonly string[]> = {',
    ...versions.map(version => `    ${version}: [\n${chunks(lists[version]).map(line => `        ${line}`).join('\n')}\n    ],`),
    '};',
    '',
].join('\n'));

/** The names, quoted, as lines of at most 140 characters. */
function chunks(names) {
    const lines = [];
    let line = '';
    for (const name of names.map(each => `'${each}',`)) {
        if (line.length + name.length + 1 > 132) {
            lines.push(line);
            line = '';
        }
        line = line === '' ? name : `${line} ${name}`;
    }
    return line === '' ? lines : [...lines, line];
}
