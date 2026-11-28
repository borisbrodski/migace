-- 20260518-1000-order-status

-- part: normalize-status
update orders set status = upper(trim(status));
