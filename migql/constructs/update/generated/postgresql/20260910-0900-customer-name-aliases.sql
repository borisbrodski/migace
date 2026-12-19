-- 20260910-0900-customer-name-aliases

-- part: tidy-names
update customer c set name = coalesce(upper(substr(c.name, 1, 1)), '') || coalesce(lower(substr(c.name, 2, length(c.name))), '') where char_length(c.name) > 0;
