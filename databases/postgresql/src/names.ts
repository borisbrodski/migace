import type { Database, SchemaNames } from '@openbrod/migace-core';

/**
 * The names of a schema: every table, view and materialized view with its columns in their order, and the type of each
 * column as PostgreSQL writes it. One question to the catalog; an editor asks it after every part of a snippet. The
 * tables of the ledger are left out: no snippet names them.
 */
export async function readNames(database: Database, schema: string, ledgerPrefix: string): Promise<SchemaNames> {
    const rows = await database.query(`
        select c.relname as "table", a.attname as "column", format_type(a.atttypid, a.atttypmod) as type
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        left join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
        where n.nspname = $1 and c.relkind in ('r', 'p', 'v', 'm') and left(c.relname, length($2)) <> $2
        order by c.relname collate "C", a.attnum`, [schema, ledgerPrefix]) as Array<{ table: string, column: string | null, type: string | null }>;
    const names = new Map<string, Map<string, string>>();
    for (const row of rows) {
        const columns = names.get(row.table) ?? new Map<string, string>();
        names.set(row.table, columns);
        if (row.column !== null) {
            columns.set(row.column, row.type!);
        }
    }
    return names;
}
