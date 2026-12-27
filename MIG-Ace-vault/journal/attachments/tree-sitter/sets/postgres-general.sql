create table customer (
  id bigint generated always as identity primary key,
  email text not null unique,
  name varchar(200) not null,
  created_at timestamptz not null default now()
);
--#
create table if not exists shop.orders (
  id bigserial primary key,
  customer_id bigint not null references customer (id) on delete cascade,
  status text not null default 'OPEN' check (status in ('OPEN', 'PAID', 'CANCELLED')),
  total_cents integer not null default 0 check (total_cents >= 0),
  tags text[] not null default '{}',
  payload jsonb,
  constraint orders_customer_status_uq unique (customer_id, status)
);
--#
alter table orders add column note text;
--#
alter table orders
  add column shipped_at timestamp with time zone,
  alter column status set default 'NEW',
  alter column note type varchar(500) using note::varchar(500),
  drop column if exists legacy_flag cascade;
--#
alter table order_item add constraint fk_order_item_order foreign key (order_id) references orders (id) on update restrict on delete cascade deferrable initially deferred;
--#
alter table book add constraint ck_book_price check (price_cents > 0) not valid;
--#
alter table book validate constraint ck_book_price;
--#
alter table customer rename column name to full_name;
--#
alter table customer alter column email set not null;
--#
drop table if exists temp_import, temp_import_errors cascade;
--#
create index concurrently if not exists ix_orders_customer on orders (customer_id);
--#
create unique index ix_customer_email_lower on customer (lower(email));
--#
create index ix_orders_open on orders using btree (created_at desc nulls last) where status = 'OPEN';
--#
create index ix_orders_payload on orders using gin (payload jsonb_path_ops) with (fastupdate = off);
--#
drop index concurrently if exists ix_orders_old;
--#
create or replace view open_orders as
select o.id, c.email, o.total_cents
from orders o
join customer c on c.id = o.customer_id
where o.status = 'OPEN';
--#
create materialized view sales_per_day as
select date_trunc('day', created_at) as day, sum(total_cents) as cents
from orders
group by 1
with no data;
--#
refresh materialized view concurrently sales_per_day;
--#
comment on table customer is 'A person who buys books';
--#
comment on column orders.total_cents is 'Sum of the items, in cents';
--#
grant select, insert, update on table orders to shop_app;
--#
grant usage on schema shop to shop_reader;
--#
revoke all on all tables in schema public from public;
--#
insert into customer (email, name) values ('a@example.org', 'Ada'), ('b@example.org', 'Bob')
on conflict (email) do update set name = excluded.name
returning id, email;
--#
insert into order_status (code) select unnest(array['OPEN', 'PAID']) on conflict do nothing;
--#
update orders o
set total_cents = s.cents
from (select order_id, sum(quantity * price_cents) as cents from order_item group by order_id) s
where s.order_id = o.id and o.status <> 'CANCELLED';
--#
delete from order_item i using orders o where o.id = i.order_id and o.status = 'CANCELLED' returning i.id;
--#
with recursive tree as (
  select id, parent_id, 1 as depth from category where parent_id is null
  union all
  select c.id, c.parent_id, t.depth + 1 from category c join tree t on t.id = c.parent_id
)
select id, depth from tree order by depth, id;
--#
with moved as (
  delete from orders where created_at < now() - interval '5 years' returning *
)
insert into orders_archive select * from moved;
--#
select customer_id,
       total_cents,
       row_number() over (partition by customer_id order by created_at desc) as rn,
       sum(total_cents) over w as running,
       lag(total_cents, 1, 0) over w as previous
from orders
window w as (partition by customer_id order by created_at rows between unbounded preceding and current row);
--#
select payload -> 'address' ->> 'city' as city,
       payload #>> '{items,0,sku}' as first_sku,
       payload @> '{"gift": true}'::jsonb as is_gift,
       payload ? 'coupon' as has_coupon,
       tags[1] as first_tag,
       tags || array['new']::text[] as more_tags,
       cardinality(tags) as n
from orders
where tags && array['urgent', 'vip'] and payload @? '$.items[*] ? (@.qty > 1)';
--#
select '42'::int + cast('1' as integer), now()::date, '{1,2,3}'::int[], (total_cents / 100.0)::numeric(10, 2), e'tab\there', $q$it's$q$ from orders limit 10 offset 5;
--#
select distinct on (customer_id) customer_id, id, created_at
from orders
where created_at between date '2026-01-01' and date '2026-12-31'
  and status is not distinct from 'PAID'
  and email ilike '%@example.org'
order by customer_id, created_at desc
fetch first 5 rows only;
--#
select c.name, coalesce(t.cnt, 0) as cnt, case when t.cnt > 10 then 'many' when t.cnt > 0 then 'some' else 'none' end as level
from customer c
left join lateral (select count(*) filter (where o.status = 'PAID') as cnt from orders o where o.customer_id = c.id) t on true
where exists (select 1 from orders o where o.customer_id = c.id)
group by grouping sets ((c.name, t.cnt), ())
having count(*) > 0;
--#
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'shop_app') then
    create role shop_app login;
  end if;
end $$;
--#
do $body$
declare
  r record;
  n integer := 0;
begin
  for r in select id from orders where status = 'OPEN' loop
    update orders set status = 'CANCELLED' where id = r.id;
    n := n + 1;
  end loop;
  raise notice 'cancelled % orders', n;
exception
  when unique_violation then
    raise warning 'duplicate';
  when others then
    raise exception 'failed: %', sqlerrm using errcode = 'P0001';
end
$body$ language plpgsql;
--#
create function add_cents(a integer, b integer) returns integer
language sql immutable strict parallel safe
as $$ select a + b $$;
--#
create or replace function order_total(p_order_id bigint) returns integer
language sql stable
return (select coalesce(sum(quantity * price_cents), 0) from order_item where order_id = p_order_id);
--#
create or replace function set_updated_at() returns trigger as $fn$
declare
  v_now timestamptz := clock_timestamp();
  v_count int;
begin
  if tg_op = 'UPDATE' and new is not distinct from old then
    return old;
  elsif tg_op = 'DELETE' then
    return old;
  end if;
  new.updated_at := v_now;
  select count(*) into v_count from audit where row_id = new.id;
  while v_count > 100 loop
    delete from audit where id = (select min(id) from audit where row_id = new.id);
    v_count := v_count - 1;
  end loop;
  begin
    insert into audit (row_id, at) values (new.id, v_now);
  exception when unique_violation then
    null;
  end;
  return new;
end;
$fn$ language plpgsql security definer set search_path = public;
--#
create trigger trg_orders_updated
  before insert or update of status, total_cents on orders
  for each row
  when (new.status is distinct from 'ARCHIVED')
  execute function set_updated_at();
--#
drop trigger if exists trg_orders_updated on orders;
--#
create type order_state as enum ('open', 'paid', 'cancelled');
--#
alter type order_state add value if not exists 'refunded' after 'paid';
--#
create type money_amount as (cents bigint, currency char(3));
--#
create sequence if not exists order_number_seq as bigint increment by 1 minvalue 1000 start with 1000 cache 20 no cycle owned by orders.id;
--#
alter sequence order_number_seq restart with 5000;
--#
select nextval('order_number_seq'), currval('order_number_seq'::regclass), setval('order_number_seq', 9000, false);
--#
create extension if not exists pgcrypto with schema public;
--#
create schema if not exists shop authorization shop_owner;
--#
alter table orders enable row level security;
--#
create policy orders_owner on orders for select to shop_app using (customer_id = current_setting('app.customer_id')::bigint);
--#
create table measurement (
  city_id int not null,
  logdate date not null,
  peaktemp int
) partition by range (logdate);
--#
create table measurement_y2026 partition of measurement for values from ('2026-01-01') to ('2027-01-01');
--#
truncate table order_item, orders restart identity cascade;
--#
begin;
--#
set local lock_timeout = '5s';
--#
commit;
