-- 20260901-1600-first-customer

-- part: first-customer
-- when: not case when exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'customer' and c.relkind in ('r', 'p')) then query_to_xml(format('select 1 from %I.%I limit 1', current_schema(), 'customer'), false, true, '')::text <> '' else false end
insert into customer (id, name, created_at) values (1, 'First', date '2026-09-01');
