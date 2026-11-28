-- Rows that a new database needs from the first day. The existing shops got them from the part add-statuses.
insert into order_status (id, code, label) values
  (1, 'OPEN',      'Open'),
  (2, 'PAID',      'Paid'),
  (3, 'SHIPPED',   'Shipped'),
  (4, 'CANCELLED', 'Cancelled'),
  (5, 'UNKNOWN',   'Unknown');
