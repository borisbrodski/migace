-- 20260901-1300-first-customer

-- part: first-customer
-- when: exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'bookshop_seq' and c.relkind in ('S'))
insert into customer (id, name, created_at) values (nextval('bookshop_seq'), 'First', date '2026-09-01');
