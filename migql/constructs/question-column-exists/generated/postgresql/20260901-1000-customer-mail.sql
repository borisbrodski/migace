-- 20260901-1000-customer-mail

-- part: customer-mail
-- when: not exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'customer' and a.attname = 'mail' and a.attnum > 0 and not a.attisdropped)
alter table customer add column mail varchar(255);
