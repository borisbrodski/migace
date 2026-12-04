-- 20260901-0910-legacy-status

-- part: legacy-status
-- when: exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'order_status_legacy' and c.relkind in ('r', 'p'))
drop table order_status_legacy;
