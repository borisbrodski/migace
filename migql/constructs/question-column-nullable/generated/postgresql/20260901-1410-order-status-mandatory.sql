-- 20260901-1410-order-status-mandatory

-- part: order-status-mandatory
-- when: exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'orders' and a.attname = 'status' and a.attnum > 0 and not a.attisdropped and a.attnotnull)
update orders set status = upper(status);
