#!/usr/bin/env node
// Makes the baseline 1.0.0 of the bookshop: a dump of a database of release 1.0.0 with its ledger and its rows.
// The ledger is empty, because no snippet existed at 1.0.0. The schema files of 1.0.0 and the rows are in this folder.
// Usage, after npm run build: node tools/bookshop-baseline/make.mjs
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGLITE, runOn, writeScript } from '../../databases/postgresql/out/index.js';

const here = fileURLToPath(new URL('.', import.meta.url));
export const TARGET = path.join(here, '../../examples/bookshop/baselines/1.0.0/1.0.0.sql');

/** The text of the dump. */
export async function bookshopBaseline() {
    const database = await PGLITE.create();
    try {
        const ledger = writeScript({ ledgerPrefix: 'mig_', snippets: [], install: [], objects: [], extensions: [], findings: [] });
        const { failure } = await runOn(database, ledger, 'public');
        if (failure) {
            throw new Error(`The empty ledger could not be made: ${failure.message}`);
        }
        // The ledger of a shop of 1.0.0 has no run, no state of a run and no fingerprint of a script: MIG-Ace did not exist yet.
        await database.send("delete from mig_run; delete from mig_log; delete from mig_meta where key in ('fingerprint', 'run', 'migrated-at', 'migrated-by')");
        const schema = fs.readdirSync(path.join(here, '1.0.0')).filter(file => file.endsWith('.sql')).sort();
        for (const file of schema) {
            await database.load(fs.readFileSync(path.join(here, '1.0.0', file), 'utf8'));
        }
        await database.load(fs.readFileSync(path.join(here, 'rows.sql'), 'utf8'));
        return await database.dump();
    } finally {
        await database.close();
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    fs.writeFileSync(TARGET, await bookshopBaseline());
    console.log(`wrote ${path.relative(process.cwd(), TARGET)}`);
}
