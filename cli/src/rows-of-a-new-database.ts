import type { Plan } from '@openbrod/migace-core';

/**
 * Rows that every database needs, such as the statuses of an order, stand in two places: a part inserts them into the
 * databases that are upgraded, and `schema/` inserts them into a database that is installed new. The second place is
 * easily forgotten, and the comparison of the schemas does not look at rows.
 */

/** A part that inserts rows with fixed values into a table. */
export interface FixedInsert {
    table: string;
    snippet: string;
    part: string;
}

/** The name of the table behind `insert into`, without its quotes. */
function tableOf(sql: string): string | undefined {
    const found = /^\s*insert\s+into\s+(?:"((?:[^"]|"")+)"|([^\s("]+))/i.exec(sql);
    return found === null ? undefined : found[1]?.replace(/""/g, '"') ?? found[2];
}

/**
 * The tables into which a part of the plan inserts rows with values that it names itself, each with the first such
 * part. An insert from a query moves rows that are there, and is none of these.
 */
export function fixedInserts(plan: Plan): FixedInsert[] {
    const found = new Map<string, FixedInsert>();
    for (const snippet of plan.snippets) {
        for (const part of snippet.parts) {
            for (const step of part.steps) {
                const table = tableOf(step.sql);
                if (table !== undefined && /\)\s*values\s*\(/i.test(step.sql) && !found.has(table)) {
                    found.set(table, { table, snippet: snippet.name, part: part.name });
                }
            }
        }
    }
    return [...found.values()];
}

/** Where the page says how such rows get into a new database. */
export const ROWS_PAGE = 'https://migace.openbrod.org/docs/first-run/#rows-a-new-database-needs';

/** The warning for a table that a part fills and that a new database has without a row. `schema` is the folder of the schema files. */
export function missingRowsText(insert: FixedInsert, schema: string): string {
    return `warning: ${insert.snippet}, part ${insert.part} inserts rows into ${insert.table}, and a database that is installed new has no row there: `
        + `${schema}/ makes the table and not its rows. An installation that is upgraded has the rows, and a new one does not. `
        + `Write the same insert into a file of ${schema}/, behind the table. See ${ROWS_PAGE}`;
}
