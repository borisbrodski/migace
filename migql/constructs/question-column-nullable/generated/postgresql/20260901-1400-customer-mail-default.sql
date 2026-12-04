-- 20260901-1400-customer-mail-default

-- part: customer-mail-default
-- when: exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'customer' and a.attname = 'mail' and a.attnum > 0 and not a.attisdropped and not a.attnotnull)
update customer set mail = '' where mail is null;
