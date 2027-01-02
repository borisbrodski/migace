-- 20260701-0910-price-edition-key

-- part: fk-edition
-- step 1 of 2
-- undo: alter table book_price drop constraint if exists "FK Price Edition"
do $migace$
begin
    if current_setting('server_version_num')::integer < 180000
            and exists (select 1 from pg_class c where c.oid = to_regclass('book_price') and c.relkind = 'p') then
        alter table book_price add constraint "FK Price Edition" foreign key (book_id, currency) references book_edition (book_id, currency);
    else
        alter table book_price add constraint "FK Price Edition" foreign key (book_id, currency) references book_edition (book_id, currency) not valid;
    end if;
end
$migace$;
-- step 2 of 2
alter table book_price validate constraint "FK Price Edition";
