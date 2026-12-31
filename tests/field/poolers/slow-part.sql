-- The bookshop at 1.4.0 gets 12000 order items and a trigger that makes the data part fill-cents of 1.5.0 take about
-- ten seconds, so that something can happen in the middle of it. The trigger of the totals goes; the upgrade makes it again.
insert into customer (id, name, created_at, loyalty_level) values (1000, 'c', now(), 0);
insert into book (id, title, author, price_cents, stock) values (1000, 'b', 'a', 100, 1);
insert into orders (id, customer_id, status, status_id, total_cents, created_at) select 1000, 1000, code, id, 0, now() from order_status order by id limit 1;
alter table order_item disable trigger user;
insert into order_item (id, order_id, book_id, quantity, price_cents) select g, 1000, 1000, 1, 1 from generate_series(1000, 13000) g;
drop trigger trg_order_item_total on order_item;
create function slow() returns trigger language plpgsql as $$ begin perform pg_sleep(0.0002); return new; end $$;
create trigger slow before update on order_item for each row execute function slow();
