-- 20260901-1510-longer-name

-- part: longer-name
-- when: exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'customer' and a.attname = 'name' and a.attnum > 0 and not a.attisdropped and format_type(a.atttypid, a.atttypmod) = 'character varying(100)')
alter table customer alter column name type varchar(200);
