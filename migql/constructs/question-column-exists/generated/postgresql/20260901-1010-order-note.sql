-- 20260901-1010-order-note

-- part: order-note
-- when: exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'orders' and a.attname = 'note' and a.attnum > 0 and not a.attisdropped)
update orders set note = trim(note);
