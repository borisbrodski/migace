/**
 * The queries that read the PostgreSQL catalog. Each takes the name of the schema as `$1`.
 *
 * Lists are returned as JSON text, so the reader works with every driver.
 * Objects that an extension created are left out: they belong to the extension.
 */

const IN_SCHEMA = 'n.nspname = $1';

const notFromExtension = (catalog: string, oid: string) =>
    `not exists (select 1 from pg_depend d where d.classid = '${catalog}'::regclass and d.objid = ${oid} and d.deptype = 'e')`;

const columnNames = (numbers: string, table: string) => `(
    select json_agg(a.attname order by k.position)::text
    from unnest(${numbers}) with ordinality as k(number, position)
    join pg_attribute a on a.attrelid = ${table} and a.attnum = k.number)`;

export const TABLES = `
    select c.relname as name, obj_description(c.oid, 'pg_class') as comment, c.relkind = 'p' as partitioned, c.relispartition as partition
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where ${IN_SCHEMA} and c.relkind in ('r', 'p')
    order by c.relname`;

export const COLUMNS = `
    select c.relname as "table", a.attname as name,
           format_type(a.atttypid, a.atttypmod) as type,
           not a.attnotnull as nullable,
           case when a.attgenerated = '' then pg_get_expr(d.adbin, d.adrelid) end as "default",
           case when a.attgenerated <> '' then pg_get_expr(d.adbin, d.adrelid) end as generated,
           a.attgenerated = 'v' as virtual,
           a.attidentity as identity,
           (select json_build_object('start', s.seqstart::text, 'increment', s.seqincrement::text, 'min', s.seqmin::text, 'max', s.seqmax::text,
                                     'cache', s.seqcache::text, 'cycle', s.seqcycle)::text
            from pg_depend dep join pg_sequence s on s.seqrelid = dep.objid
            where dep.classid = 'pg_class'::regclass and dep.refclassid = 'pg_class'::regclass and dep.refobjid = a.attrelid
              and dep.refobjsubid = a.attnum and dep.deptype = 'i') as identity_options,
           col_description(c.oid, a.attnum) as comment
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where ${IN_SCHEMA} and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped
    order by c.relname, a.attnum`;

export const CONSTRAINTS = `
    select c.relname as "table", con.conname as name, con.contype as kind,
           ${columnNames('con.conkey', 'con.conrelid')} as columns,
           target.relname as target,
           ${columnNames('con.confkey', 'con.confrelid')} as target_columns,
           con.confupdtype as on_update, con.confdeltype as on_delete, con.condeferrable as "deferrable", con.condeferred as deferred,
           pg_get_expr(con.conbin, con.conrelid) as expression,
           pg_get_constraintdef(con.oid) as definition,
           obj_description(con.oid, 'pg_constraint') as comment,
           -- Whether a unique constraint treats two empty values as equal. PostgreSQL knows that since version 15; read by
           -- its name from the row, so that an older server, which has no such column, is asked the same question.
           coalesce((select (to_jsonb(x) ->> 'indnullsnotdistinct')::boolean from pg_index x where x.indexrelid = con.conindid), false) as nulls_equal
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_class target on target.oid = con.confrelid
    where ${IN_SCHEMA} and con.contype in ('p', 'u', 'f', 'c')
    order by c.relname, con.conname`;

/** Indexes that the author created. The index behind a constraint belongs to the constraint. */
export const INDEXES = `
    select t.relname as "table", i.relname as name, x.indisunique as "unique", am.amname as method,
           pg_get_indexdef(x.indexrelid) as definition,
           obj_description(x.indexrelid, 'pg_class') as comment,
           pg_get_expr(x.indpred, x.indrelid) as condition,
           coalesce((to_jsonb(x) ->> 'indnullsnotdistinct')::boolean, false) as nulls_equal
    from pg_index x
    join pg_class i on i.oid = x.indexrelid
    join pg_class t on t.oid = x.indrelid
    join pg_namespace n on n.oid = t.relnamespace
    join pg_am am on am.oid = i.relam
    where ${IN_SCHEMA} and not exists (select 1 from pg_constraint con where con.conindid = x.indexrelid)
    order by t.relname, i.relname`;

/** Triggers that the author created. Triggers behind foreign keys are internal. */
export const TRIGGERS = `
    select c.relname as "table", t.tgname as name, t.tgtype::integer as type,
           -- The arguments of the trigger, as texts: the catalog keeps them with a zero byte after each. The bytes are
           -- written as two digits and a space, so that "00 " is a zero byte and never the end of one byte with the start
           -- of the next: the letter p is 70, and "7000" has a 00 one digit too early.
           (select json_agg(convert_from(decode(replace(each.hex, ' ', ''), 'hex'), 'UTF8') order by position)::text
            from regexp_split_to_table(regexp_replace(encode(t.tgargs, 'hex'), '(..)', '\\1 ', 'g'), '00 ') with ordinality as each (hex, position)
            where each.hex <> '') as arguments,
           p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as function,
           pg_get_triggerdef(t.oid, true) as definition,
           obj_description(t.oid, 'pg_trigger') as comment
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_proc p on p.oid = t.tgfoid
    where ${IN_SCHEMA} and not t.tgisinternal
    order by c.relname, t.tgname`;

/** Sequences of their own. The sequence behind an identity column belongs to the column. */
export const SEQUENCES = `
    select c.relname as name, format_type(s.seqtypid, null) as type,
           s.seqstart::text as start, s.seqincrement::text as increment,
           s.seqmin::text as min, s.seqmax::text as max, s.seqcache::text as cache, s.seqcycle as cycle,
           obj_description(c.oid, 'pg_class') as comment,
           (select owner.relname || '.' || a.attname from pg_depend d
            join pg_class owner on owner.oid = d.refobjid join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
            where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.refclassid = 'pg_class'::regclass and d.deptype = 'a') as owned_by
    from pg_sequence s
    join pg_class c on c.oid = s.seqrelid
    join pg_namespace n on n.oid = c.relnamespace
    where ${IN_SCHEMA}
      and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'i')
    order by c.relname`;

export const VIEWS = `
    select c.relname as name, pg_get_viewdef(c.oid, true) as definition, obj_description(c.oid, 'pg_class') as comment
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where ${IN_SCHEMA} and c.relkind = 'v' and ${notFromExtension('pg_class', 'c.oid')}
    order by c.relname`;

export const MATERIALIZED_VIEWS = `
    select c.relname as name, pg_get_viewdef(c.oid, true) as definition, obj_description(c.oid, 'pg_class') as comment,
           (select json_agg(json_build_object('name', a.attname, 'type', format_type(a.atttypid, a.atttypmod)) order by a.attnum)::text
            from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where ${IN_SCHEMA} and c.relkind = 'm' and ${notFromExtension('pg_class', 'c.oid')}
    order by c.relname`;

export const ROUTINES = `
    select p.proname as name, p.prokind as kind,
           pg_get_function_identity_arguments(p.oid) as arguments,
           pg_get_function_result(p.oid) as returns,
           l.lanname as language, p.prosrc as body,
           obj_description(p.oid, 'pg_proc') as comment
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    join pg_language l on l.oid = p.prolang
    where ${IN_SCHEMA} and p.prokind in ('f', 'p') and ${notFromExtension('pg_proc', 'p.oid')}
    order by p.proname, 3`;

export const ENUMS = `
    select t.typname as name, obj_description(t.oid, 'pg_type') as comment,
           (select json_agg(e.enumlabel order by e.enumsortorder)::text from pg_enum e where e.enumtypid = t.oid) as labels
    from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where ${IN_SCHEMA} and t.typtype = 'e' and ${notFromExtension('pg_type', 't.oid')}
    order by t.typname`;

export const DOMAINS = `
    select t.typname as name, format_type(t.typbasetype, t.typtypmod) as type,
           not t.typnotnull as nullable, t.typdefault as "default", obj_description(t.oid, 'pg_type') as comment,
           (select json_agg(json_build_object('name', con.conname, 'definition', pg_get_constraintdef(con.oid)) order by con.conname)::text
            from pg_constraint con where con.contypid = t.oid and con.contype = 'c') as checks
    from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where ${IN_SCHEMA} and t.typtype = 'd' and ${notFromExtension('pg_type', 't.oid')}
    order by t.typname`;

/** The kinds of objects that the model does not read, in the order of the notes. */
export const NOT_COMPARED_KINDS = [
    'foreign table', 'composite type', 'range type', 'base type', 'collation', 'operator', 'operator class', 'operator family',
    'text search configuration', 'text search dictionary', 'conversion', 'aggregate', 'window function',
    // Of these the model has the table, and not this part of it.
    'key of a partitioned table', 'bounds of a partition',
] as const;

/** Where each kind is in the catalog: the catalog, its name and schema columns, and the condition for the kind. */
const OTHER_KINDS: Record<typeof NOT_COMPARED_KINDS[number], [string, string, string, string?]> = {
    'foreign table': ['pg_class', 'relname', 'relnamespace', "o.relkind = 'f'"],
    'composite type': ['pg_type', 'typname', 'typnamespace', "o.typtype = 'c' and (select r.relkind from pg_class r where r.oid = o.typrelid) = 'c'"],
    'range type': ['pg_type', 'typname', 'typnamespace', "o.typtype = 'r'"],
    'base type': ['pg_type', 'typname', 'typnamespace', "o.typtype = 'b' and o.typcategory <> 'A'"],
    'collation': ['pg_collation', 'collname', 'collnamespace'],
    'operator': ['pg_operator', 'oprname', 'oprnamespace'],
    'operator class': ['pg_opclass', 'opcname', 'opcnamespace'],
    'operator family': ['pg_opfamily', 'opfname', 'opfnamespace'],
    'text search configuration': ['pg_ts_config', 'cfgname', 'cfgnamespace'],
    'text search dictionary': ['pg_ts_dict', 'dictname', 'dictnamespace'],
    'conversion': ['pg_conversion', 'conname', 'connamespace'],
    'aggregate': ['pg_proc', 'proname', 'pronamespace', "o.prokind = 'a'"],
    'window function': ['pg_proc', 'proname', 'pronamespace', "o.prokind = 'w'"],
    'key of a partitioned table': ['pg_class', 'relname', 'relnamespace', "o.relkind = 'p'"],
    'bounds of a partition': ['pg_class', 'relname', 'relnamespace', "o.relispartition and o.relkind in ('r', 'p')"],
};

/** The objects of the schema of a kind that the model does not read, so that the proof can say it does not compare them. */
export const NOT_COMPARED = `
    select kind, name from (${NOT_COMPARED_KINDS.map((kind, position) => {
        const [table, name, schema, condition] = OTHER_KINDS[kind];
        return `
        select ${position} as position, '${kind}' as kind, o.${name}::text as name
        from ${table} o join pg_namespace n on n.oid = o.${schema}
        where ${IN_SCHEMA} and ${condition ?? 'true'} and ${notFromExtension(table, 'o.oid')}`;
    }).join('\n        union all')}
    ) objects
    order by position, name collate "C"`;

/** Extensions belong to the database, not to one schema. */
export const EXTENSIONS = `
    select e.extname as name from pg_extension e order by e.extname`;
