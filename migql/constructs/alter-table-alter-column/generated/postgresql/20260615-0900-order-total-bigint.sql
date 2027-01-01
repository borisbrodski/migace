-- 20260615-0900-order-total-bigint

-- part: widen-total
alter table orders alter column total_cents type bigint;

-- part: quantity-in-tenths
alter table order_item alter column quantity type numeric(8, 1) using quantity / 10;

-- part: widen-price
alter table order_item alter column price_cents type bigint;

-- part: default-level
alter table customer alter column loyalty_level set default 'BRONZE';

-- part: no-default
alter table customer alter column loyalty_level drop default;

-- part: optional-again
alter table customer alter column loyalty_level drop not null;
