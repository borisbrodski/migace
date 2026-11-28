-- 20260310-0910-review-on-delete

-- part: fk-book
alter table review add constraint fk_review_book foreign key (book_id) references book on delete restrict;

-- part: fk-customer
alter table review add constraint fk_review_customer foreign key (customer_id) references customer (id) on delete no action;
