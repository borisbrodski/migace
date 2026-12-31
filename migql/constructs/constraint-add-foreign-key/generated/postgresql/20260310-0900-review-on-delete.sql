-- 20260310-0900-review-on-delete

-- part: fk-book
-- step 1 of 2
-- undo: alter table review drop constraint if exists fk_review_book
alter table review add constraint fk_review_book foreign key (book_id) references book on delete cascade not valid;
-- step 2 of 2
alter table review validate constraint fk_review_book;

-- part: fk-customer
-- step 1 of 2
-- undo: alter table review drop constraint if exists fk_review_customer
alter table review add constraint fk_review_customer foreign key (customer_id) references customer on delete set null not valid;
-- step 2 of 2
alter table review validate constraint fk_review_customer;
