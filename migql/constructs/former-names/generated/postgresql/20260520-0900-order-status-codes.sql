-- 20260520-0900-order-status-codes

-- part: upper-codes
update orders set status = upper(status);

-- part: trim-codes
update orders set status = trim(status);
