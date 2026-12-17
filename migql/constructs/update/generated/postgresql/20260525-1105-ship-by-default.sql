-- 20260525-1105-ship-by-default

-- part: ship-within-a-week
update orders set ship_by = current_date + make_interval(days => 7) where ship_by is null and created_at < current_timestamp;
