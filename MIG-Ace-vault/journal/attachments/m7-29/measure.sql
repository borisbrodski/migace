\pset format unaligned
\pset tuples_only on
\pset fieldsep ' | '
select kind, name, property, value from (
  select 'column' as kind, c.relname || '.' || a.attname as name, 'type' as property, format_type(a.atttypid, a.atttypmod) as value
    from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
  union all select 'column', c.relname || '.' || a.attname, 'mandatory', a.attnotnull::text
    from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
  union all select 'column', c.relname || '.' || a.attname, case when a.attgenerated = '' then 'default' else 'generated' end, pg_get_expr(d.adbin, d.adrelid)
    from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum join pg_class c on c.oid = a.attrelid where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  union all select 'column', c.relname || '.' || a.attname, 'identity', a.attidentity::text || ' ' || (select s.seqstart || ' ' || s.seqincrement || ' ' || s.seqmin || ' ' || s.seqmax || ' ' || s.seqcache || ' ' || s.seqcycle from pg_sequence s where s.seqrelid = pg_get_serial_sequence(c.oid::regclass::text, a.attname)::regclass)
    from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attidentity <> ''
  union all select 'check', c.relname || '.' || o.conname, 'definition', pg_get_constraintdef(o.oid)
    from pg_constraint o join pg_class c on c.oid = o.conrelid where c.relnamespace = 'public'::regnamespace and o.contype = 'c'
  union all select 'check', c.relname || '.' || o.conname, 'expression', pg_get_expr(o.conbin, o.conrelid)
    from pg_constraint o join pg_class c on c.oid = o.conrelid where c.relnamespace = 'public'::regnamespace and o.contype = 'c'
  union all select 'key', c.relname || '.' || o.conname, 'definition', pg_get_constraintdef(o.oid)
    from pg_constraint o join pg_class c on c.oid = o.conrelid where c.relnamespace = 'public'::regnamespace and o.contype in ('p', 'u')
  union all select 'foreign key', c.relname || '.' || o.conname, 'definition', pg_get_constraintdef(o.oid)
    from pg_constraint o join pg_class c on c.oid = o.conrelid where c.relnamespace = 'public'::regnamespace and o.contype = 'f'
  union all select 'foreign key', c.relname || '.' || o.conname, 'rules', o.confupdtype::text || ' ' || o.confdeltype::text || ' ' || o.condeferrable || ' ' || o.condeferred || ' ' || o.confmatchtype::text
    from pg_constraint o join pg_class c on c.oid = o.conrelid where c.relnamespace = 'public'::regnamespace and o.contype = 'f'
  union all select 'index', i.relname, 'definition', pg_get_indexdef(x.indexrelid)
    from pg_index x join pg_class i on i.oid = x.indexrelid where i.relnamespace = 'public'::regnamespace and not exists (select 1 from pg_constraint o where o.conindid = x.indexrelid)
  union all select 'index', i.relname, 'column ' || n, pg_get_indexdef(x.indexrelid, n, true) || coalesce(' / ' || (select o.opcname from pg_opclass o where o.oid = x.indclass[n - 1] and not o.opcdefault), '') || ' / option ' || x.indoption[n - 1]
    from pg_index x join pg_class i on i.oid = x.indexrelid, generate_series(1, x.indnkeyatts) as n where i.relnamespace = 'public'::regnamespace and not exists (select 1 from pg_constraint o where o.conindid = x.indexrelid)
  union all select 'index', i.relname, 'condition', pg_get_expr(x.indpred, x.indrelid)
    from pg_index x join pg_class i on i.oid = x.indexrelid where i.relnamespace = 'public'::regnamespace and x.indpred is not null
  union all select 'index', i.relname, 'method unique included', (select amname from pg_am where oid = i.relam) || ' ' || x.indisunique || ' ' || (x.indnatts - x.indnkeyatts)
    from pg_index x join pg_class i on i.oid = x.indexrelid where i.relnamespace = 'public'::regnamespace and not exists (select 1 from pg_constraint o where o.conindid = x.indexrelid)
  union all select 'enum', t.typname, 'labels', (select string_agg(e.enumlabel, ', ' order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid)
    from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype = 'e'
  union all select 'domain', t.typname, 'type', format_type(t.typbasetype, t.typtypmod) || ' / mandatory ' || t.typnotnull || ' / default ' || coalesce(t.typdefault, '-')
    from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype = 'd'
  union all select 'domain', t.typname || '.' || o.conname, 'check', pg_get_constraintdef(o.oid)
    from pg_constraint o join pg_type t on t.oid = o.contypid where t.typnamespace = 'public'::regnamespace and o.contype = 'c'
  union all select 'sequence', c.relname, 'values', format_type(s.seqtypid, null) || ' ' || s.seqstart || ' ' || s.seqincrement || ' ' || s.seqmin || ' ' || s.seqmax || ' ' || s.seqcache || ' ' || s.seqcycle
    from pg_sequence s join pg_class c on c.oid = s.seqrelid where c.relnamespace = 'public'::regnamespace and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'i')
  union all select 'view', c.relname, 'text', regexp_replace(pg_get_viewdef(c.oid), '\s+', ' ', 'g')
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
  union all select 'view', c.relname || '.' || a.attname, 'column type', format_type(a.atttypid, a.atttypmod)
    from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and a.attnum > 0
  union all select 'routine', p.proname, 'signature', pg_get_function_identity_arguments(p.oid) || ' returns ' || pg_get_function_result(p.oid)
    from pg_proc p where p.pronamespace = 'public'::regnamespace
) as facts order by kind, name, property;
