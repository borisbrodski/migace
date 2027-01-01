import type { Database } from '@openbrod/migace-core';

/**
 * The settings of a session with which a schema is read (M7.29-AC-20). What a catalog gives back depends on the
 * session that asks: the literal of a date by the date style, that of an interval by the interval style, that of a
 * moment by the time zone, a name by `quote_all_identifiers`, a text with a backslash by
 * `standard_conforming_strings`, and the name of a table by the search path. The measurement of M7.29 read with these,
 * and a procedure that holds a schema against a description reads with the same list.
 */
export const READ_SETTINGS = {
    datestyle: 'ISO, MDY',
    intervalstyle: 'postgres',
    timezone: 'UTC',
    standard_conforming_strings: 'on',
    quote_all_identifiers: 'off',
} as const;

/**
 * Reads with the fixed settings and the schema alone in the search path, and gives the session what it had before,
 * also when the reading fails.
 */
export async function withReadSettings<Result>(database: Database, schema: string, read: () => Promise<Result>): Promise<Result> {
    const names = [...Object.keys(READ_SETTINGS), 'search_path'];
    const before = await database.query(`select name, current_setting(name) as value from unnest($1::text[]) as name`, [names]);
    const set = (name: string, value: string) => database.query('select set_config($1, $2, false)', [name, value]);
    for (const [name, value] of Object.entries(READ_SETTINGS)) {
        await set(name, value);
    }
    await set('search_path', `"${schema.replace(/"/g, '""')}"`);
    try {
        return await read();
    } finally {
        for (const row of before) {
            await set(String(row.name), String(row.value));
        }
    }
}
