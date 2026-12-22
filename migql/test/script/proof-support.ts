import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadModule } from 'libpg-query';
import { afterEach } from 'vitest';
import type { Database } from '@openbrod/migace-core';
import { loadStatements, PGLITE } from '@openbrod/migace-postgresql';
import { statementsOf } from '../../generators/postgresql/schema-folder.js';

/** The baseline 1.0.0 of the bookshop: a dump with its ledger and its rows, made by tools/bookshop-baseline/. */
export const BOOKSHOP_DUMP = fileURLToPath(new URL('../../../examples/bookshop/baselines/1.0.0/1.0.0.sql', import.meta.url));

const opened: Database[] = [];

afterEach(async () => {
    await Promise.all(opened.splice(0).map(database => database.close()));
});

/** An empty database of the proof, closed after the test. */
export async function emptyDatabase(): Promise<Database> {
    const database = await PGLITE.create();
    opened.push(database);
    return database;
}

/** A database with the baseline 1.0.0 of the bookshop, loaded as the proof loop loads it. */
export function bookshopBaseline(): Promise<Database> {
    return fromDump(BOOKSHOP_DUMP);
}

/** A database with a dump loaded, as the proof loop loads a baseline. */
export async function fromDump(file: string): Promise<Database> {
    const database = await emptyDatabase();
    await loadModule();
    await loadStatements(database, statementsOf(fs.readFileSync(file, 'utf8')).map(statement => ({ ...statement, file })));
    return database;
}
