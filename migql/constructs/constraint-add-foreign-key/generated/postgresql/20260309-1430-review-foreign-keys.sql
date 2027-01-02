-- 20260309-1430-review-foreign-keys

-- part: fk-book
-- step 1 of 2
-- undo: alter table review drop constraint if exists fk_review_book
do $migace$
begin
    if current_setting('server_version_num')::integer < 180000
            and exists (select 1 from pg_class c where c.oid = to_regclass('review') and c.relkind = 'p') then
        alter table review add constraint fk_review_book foreign key (book_id) references book;
    else
        alter table review add constraint fk_review_book foreign key (book_id) references book not valid;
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
        alter table review add constraint fk_review_customer foreign key (customer_id) references customer (id);
    else
        alter table review add constraint fk_review_customer foreign key (customer_id) references customer (id) not valid;
    end if;
end
$migace$;
-- step 2 of 2
alter table review validate constraint fk_review_customer;
