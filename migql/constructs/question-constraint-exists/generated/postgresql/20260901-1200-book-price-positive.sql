-- 20260901-1200-book-price-positive

-- part: book-price-positive
-- when: not exists (select 1 from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'book' and k.conname = 'book_price_positive')
alter table book add constraint book_price_positive check (price_cents > 0);
