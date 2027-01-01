// catalog-more.mjs — what catalog() of play.mjs does not look at, because the bookshop has none.
export const MORE = `select 'child '||inhrelid::regclass||' of '||inhparent::regclass||coalesce(' '||pg_get_expr(c.relpartbound, c.oid), '') from pg_inherits join pg_class c on c.oid = inhrelid where c.relkind in ('r','p') and c.relnamespace = 'public'::regnamespace
    union all select 'key of a partitioned table '||partrelid::regclass||' '||pg_get_partkeydef(partrelid) from pg_partitioned_table
    union all select 'aggregate '||oid::regprocedure from pg_proc where prokind = 'a' and pronamespace = 'public'::regnamespace
    union all select 'start of '||sequencename||' '||start_value||' cache '||cache_size||' cycle '||cycle from pg_sequences where schemaname = 'public' and sequencename !~ '^mig_' order by 1`;
