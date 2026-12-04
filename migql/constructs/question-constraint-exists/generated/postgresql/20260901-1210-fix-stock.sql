-- 20260901-1210-fix-stock

-- part: fix-stock
-- when: not exists (select 1 from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'book' and k.conname = 'book_stock_check')
update book set stock = 0 where stock < 0;
