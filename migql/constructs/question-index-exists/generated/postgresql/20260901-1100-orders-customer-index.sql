-- 20260901-1100-orders-customer-index

-- part: orders-customer-index
-- when: not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'ix_orders_customer' and c.relkind in ('i', 'I'))
create index ix_orders_customer on orders (customer_id);
