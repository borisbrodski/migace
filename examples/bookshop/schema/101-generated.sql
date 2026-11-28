-- Tables, keys and sequences of the bookshop, as Hibernate writes them from the entity classes.

create sequence bookshop_seq start with 1 increment by 50;

create table customer (
  id            bigint        not null,
  name          varchar(100)  not null,
  email         varchar(255),
  created_at    timestamp     not null,
  loyalty_level varchar(10)   not null,
  primary key (id)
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
  customer_id bigint        not null references customer,
  status      varchar(20)   not null,
  created_at  timestamp     not null,
  total_cents bigint        not null,
  status_id   bigint        not null,
  ship_by     date,
  primary key (id),
  constraint fk_orders_status foreign key (status_id) references order_status
);

create table order_item (
  id          bigint        not null,
  order_id    bigint        not null references orders,
  book_id     bigint        not null references book,
  quantity    integer       not null,
  price_cents integer       not null,
  primary key (id)
);

create table review (
  id          bigint         not null,
  book_id     bigint         not null,
  customer_id bigint         not null,
  stars       integer        not null check (stars between 1 and 5),
  review_text varchar(2000),
  created_at  timestamp      not null,
  primary key (id),
  constraint fk_review_book foreign key (book_id) references book,
  constraint fk_review_customer foreign key (customer_id) references customer
);
