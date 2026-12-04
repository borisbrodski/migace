-- 20260901-1500-wider-mail

-- part: wider-mail
-- when: exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'customer' and a.attname = 'mail' and a.attnum > 0 and not a.attisdropped and format_type(a.atttypid, a.atttypmod) = 'character varying(255)')
alter table customer alter column mail type varchar(320);
