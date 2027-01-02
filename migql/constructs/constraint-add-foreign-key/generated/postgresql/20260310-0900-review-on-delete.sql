-- 20260310-0900-review-on-delete

-- part: fk-book
-- step 1 of 2
-- undo: alter table review drop constraint if exists fk_review_book
do $migace$
begin
    if current_setting('server_version_num')::integer < 180000
            and exists (select 1 from pg_class c where c.oid = to_regclass('review') and c.relkind = 'p') then
        alter table review add constraint fk_review_book foreign key (book_id) references book on delete cascade;
    else
        alter table review add constraint fk_review_book foreign key (book_id) references book on delete cascade not valid;
    end if;
end
$migace$;
-- step 2 of 2
alter table review validate constraint fk_review_book;

-- part: fk-customer
-- step 1 of 2
-- undo: alter table review drop constraint if exists fk_review_customer
do $migace$
begin
    if current_setting('server_version_num')::integer < 180000
            and exists (select 1 from pg_class c where c.oid = to_regclass('review') and c.relkind = 'p') then
        alter table review add constraint fk_review_customer foreign key (customer_id) references customer on delete set null;
    else
        alter table review add constraint fk_review_customer foreign key (customer_id) references customer on delete set null not valid;
    end if;
end
$migace$;
-- step 2 of 2
alter table review validate constraint fk_review_customer;
