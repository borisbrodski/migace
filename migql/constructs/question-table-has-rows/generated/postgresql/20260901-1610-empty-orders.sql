-- 20260901-1610-empty-orders

-- part: empty-orders
-- when: case when exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'orders' and c.relkind in ('r', 'p')) then query_to_xml(format('select 1 from %I.%I limit 1', current_schema(), 'orders'), false, true, '')::text <> '' else false end
update orders set status = trim(status);
