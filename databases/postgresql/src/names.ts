import type { Database, SchemaNames, SchemaObjects } from '@openbrod/migace-core';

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

/**
 * What the schema has besides its tables and columns: the constraints of each table, the indexes, the sequences, and
 * the columns that a row must give. One question to the catalog. The tables of the ledger are left out.
 */
export async function readObjects(database: Database, schema: string, ledgerPrefix: string): Promise<SchemaObjects> {
    const rows = await database.query(`
        select kind, "table", name from (
        select 'constraint' as kind, t.relname::text as "table", k.conname::text as name
        from pg_constraint k join pg_class t on t.oid = k.conrelid join pg_namespace n on n.oid = t.relnamespace
        -- PostgreSQL 18 keeps a mandatory rule as a constraint with a name of its own. The older versions do not, and an
        -- author takes such a rule away from the column, not by that name.
        where n.nspname = $1 and left(t.relname, length($2)) <> $2 and k.contype <> 'n'
        union all
        select 'index', t.relname::text, i.relname::text
        from pg_index x join pg_class i on i.oid = x.indexrelid join pg_class t on t.oid = x.indrelid join pg_namespace n on n.oid = t.relnamespace
        where n.nspname = $1 and left(t.relname, length($2)) <> $2
        union all
        select 'sequence', null, s.relname::text
        from pg_class s join pg_namespace n on n.oid = s.relnamespace
        where n.nspname = $1 and s.relkind = 'S' and left(s.relname, length($2)) <> $2
            -- The sequence of an identity column belongs to its column: no statement names it.
            and not exists (select 1 from pg_depend d where d.objid = s.oid and d.classid = 'pg_class'::regclass and d.deptype = 'i')
        union all
        select 'mandatory', t.relname::text, a.attname::text
        from pg_attribute a join pg_class t on t.oid = a.attrelid join pg_namespace n on n.oid = t.relnamespace
        where n.nspname = $1 and t.relkind in ('r', 'p') and left(t.relname, length($2)) <> $2
            -- A computed column has its expression where a default stands in the catalog: it goes with the columns that have one.
            and a.attnum > 0 and not a.attisdropped and a.attnotnull and not a.atthasdef and a.attidentity = ''
        ) found order by kind, "table" collate "C" nulls first, name collate "C"`, [schema, ledgerPrefix]) as Array<{ kind: string, table: string | null, name: string }>;
    const constraints = new Map<string, string[]>();
    const mandatory = new Map<string, string[]>();
    const indexes = new Map<string, string>();
    const sequences: string[] = [];
    for (const row of rows) {
        if (row.kind === 'index') {
            indexes.set(row.name, row.table!);
        } else if (row.kind === 'sequence') {
            sequences.push(row.name);
        } else {
            const of = row.kind === 'constraint' ? constraints : mandatory;
            of.set(row.table!, [...(of.get(row.table!) ?? []), row.name]);
        }
    }
    // The columns of a table come in the order of their names here; the order of the table is that of the names of the schema.
    return { constraints, indexes: new Map([...indexes].sort(([one], [other]) => (one < other ? -1 : 1))), sequences, mandatory };
}
