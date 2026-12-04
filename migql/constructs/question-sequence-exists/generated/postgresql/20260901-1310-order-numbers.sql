-- 20260901-1310-order-numbers

-- part: order-numbers
-- when: not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'order_seq' and c.relkind in ('S'))
alter table orders add column order_number bigint;
