-- 20260901-1110-drop-old-index

-- part: drop-old-index
-- when: exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'ix_orders_status_old' and c.relkind in ('i', 'I'))
drop index ix_orders_status_old;
