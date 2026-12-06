-- 20260901-1610-empty-orders

-- part: empty-orders
-- when: pg_temp.migace_has_rows('orders')
update orders set status = trim(status);
