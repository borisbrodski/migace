create view v_order_totals as
  select o.customer_id,
         count(*)           as orders,
         sum(o.total_cents) as total_cents,
         max(o.created_at)  as last_order_at
  from orders o
  group by o.customer_id;

-- Built on v_order_totals: a change of that view replaces this one in the same transaction.
create view v_top_customers as
  select t.customer_id, c.name, t.total_cents
  from v_order_totals t
  join customer c on c.id = t.customer_id
  where t.total_cents >= 100000;

comment on view v_top_customers is 'Customers whose orders add up to 1000 or more';
