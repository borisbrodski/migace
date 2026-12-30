-- Indexes that Hibernate does not create.

create index ix_orders_customer on orders (customer_id);
create index ix_review_book on review (book_id);
