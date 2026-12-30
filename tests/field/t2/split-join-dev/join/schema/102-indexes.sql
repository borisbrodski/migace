-- Indexes that Hibernate does not create.

create index ix_orders_customer on orders (customer_id);
create index ix_review_book on review (book_id);
create index ix_orders_currency on orders (currency);
create index ix_customer_notes on customer (notes);
