-- 20260901-1600-first-customer

-- part: first-customer
-- when: not pg_temp.migace_has_rows('customer')
insert into customer (id, name, created_at) values (1, 'First', date '2026-09-01');
