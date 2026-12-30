-- Tables, keys and sequences of the bookshop, as Hibernate writes them from the entity classes.

create sequence bookshop_seq start with 1 increment by 50;

create table customer (
  id            bigint        not null,
  name          varchar(100)  not null,
  email         varchar(255),
  created_at    timestamp     not null,
  primary key (id)
);

create table customer_profile (
  id            bigint        not null,
  loyalty_level varchar(10)   not null,
  notes          varchar(500),
  primary key (id),
  constraint fk_customer_profile_customer foreign key (id) references customer
);

create table book (
  id          bigint        not null,
  title       varchar(200)  not null,
  author      varchar(200)  not null,
  price_cents integer       not null,
  stock       integer       not null,
  primary key (id),
  constraint ck_book_price check (price_cents >= 0)
);

create table order_status (
  id    bigint      not null,
  code  varchar(20) not null,
  label varchar(50) not null,
  primary key (id),
  constraint uq_order_status_code unique (code)
);

create table orders (
  id          bigint        not null,
  customer_id bigint        not null,
  status      varchar(20)   not null,
  created_at  timestamp     not null,
  total_cents bigint        not null,
  status_id   bigint        not null,
  ship_by     date,
  currency    varchar(3)    not null default 'EUR',
  primary key (id),
  constraint orders_customer_id_fkey foreign key (customer_id) references customer,
  constraint fk_orders_status foreign key (status_id) references order_status
);

create table order_item (
  id          bigint        not null,
  order_id    bigint        not null,
  book_id     bigint        not null,
  quantity    integer       not null,
  price_cents integer       not null,
  primary key (id),
  constraint order_item_order_id_fkey foreign key (order_id) references orders,
  constraint order_item_book_id_fkey foreign key (book_id) references book,
  constraint ck_order_item_price check (price_cents > 0)
);

create table review (
  id          bigint        not null,
  book_id     bigint        not null,
  customer_id bigint        not null,
  stars       integer       not null,
  review_text varchar(2000),
  created_at  timestamp     not null,
  primary key (id),
  constraint review_stars_check check (stars >= 1 and stars <= 5),
  constraint fk_review_book foreign key (book_id) references book,
  constraint fk_review_customer foreign key (customer_id) references customer
);
