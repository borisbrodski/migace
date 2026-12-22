import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import type { SchemaModel } from '@openbrod/migace-core';
import { PostgresqlSchemaReader, QUESTION_FUNCTIONS } from '@openbrod/migace-postgresql';
import { conditionsOf } from '../../generators/postgresql/conditions.js';
import { generateSteps } from '../../generators/postgresql/index.js';
import type { Snippet } from '../../src/generated/ast.js';
import { partsOf } from '../../src/model/snippet.js';

const BOOKSHOP_BASELINE = fileURLToPath(new URL('../../../tools/bookshop-baseline/1.0.0', import.meta.url));

/** The two indexes that the snippets of release 1.1.0 add. Examples of the catalogue drop or change them. */
const INDEXES = ['create index ix_orders_customer on orders (customer_id)', 'create index ix_book_title_lower on book (lower(title))'];

/**
 * A PostgreSQL in the test process with the schema of the bookshop.
 * Every call of `bookshop` gives a new schema, so one database serves a whole test file.
 */
export function createBookshopDatabase() {
    const database = new PGlite();
    const ready = database.waitReady;
    const schemaFiles = [...fs.readdirSync(BOOKSHOP_BASELINE).filter(file => file.endsWith('.sql')).sort()
        .map(file => fs.readFileSync(path.join(BOOKSHOP_BASELINE, file), 'utf8')), ...INDEXES];
    let count = 0;
    let current = '';
    return {
        /** A new schema with the bookshop of release 1.0.0. More statements can prepare what a test needs. */
        bookshop: async (...more: string[]): Promise<void> => {
            await ready;
            current = `bookshop_${++count}`;
            await database.exec(`create schema ${current}; set search_path to ${current}, public;`);
            // The functions of the script that the conditions call, as a run creates them.
            for (const sql of [...QUESTION_FUNCTIONS, ...schemaFiles, ...more]) {
                await database.exec(sql);
            }
        },
        exec: (sql: string) => database.exec(sql),
        rows: async (sql: string) => (await database.query<Record<string, unknown>>(sql)).rows,
        /** Runs the generated statements of every part of the snippet, one after the other. */
        /** Runs the parts as a run does: a part whose `when` is not true is left out. */
        run: async (snippet: Snippet): Promise<void> => {
            for (const part of partsOf(snippet)) {
                const { when } = conditionsOf(part);
                if (when && (await database.query<{ answer: boolean }>(`select (${when.sql}) as answer`)).rows[0].answer !== true) {
                    continue;
                }
                for (const step of generateSteps(part)) {
                    await database.exec(step.sql);
                }
            }
        },
        model: (): Promise<SchemaModel> =>
            new PostgresqlSchemaReader(async (sql, parameters) => (await database.query<Record<string, unknown>>(sql, parameters)).rows, { schema: current }).read(),
    };
}
