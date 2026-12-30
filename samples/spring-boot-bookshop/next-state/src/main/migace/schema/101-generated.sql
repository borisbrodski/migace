
    create sequence bookshop_seq start with 1 increment by 50;

    create table book (
        id bigint not null,
        author varchar(200) not null,
        language varchar(2),
        price_cents integer not null,
        stock integer not null,
        title varchar(200) not null,
        primary key (id),
        constraint ck_book_price check (price_cents >= 0)
    );

    create table customer (
        id bigint not null,
        created_at timestamp not null,
        email varchar(255),
        loyalty_level varchar(10) not null,
        name varchar(100) not null,
        primary key (id)
    );

    create table order_item (
        id bigint not null,
        price_cents integer not null,
        quantity integer not null,
        book_id bigint not null,
        order_id bigint not null,
        primary key (id)
    );

    create table order_status (
        id bigint not null,
        code varchar(20) not null,
        label varchar(50) not null,
        primary key (id),
        constraint uq_order_status_code unique (code)
    );

    create table orders (
        id bigint not null,
        created_at timestamp not null,
        ship_by date,
        status varchar(20) not null,
        total_cents bigint not null,
        customer_id bigint not null,
        status_id bigint not null,
        primary key (id)
    );

    create table review (
        id bigint not null,
        created_at timestamp not null,
        stars integer not null check ((stars between 1 and 5)),
        review_text varchar(2000),
        book_id bigint not null,
        customer_id bigint not null,
        primary key (id)
    );

    alter table if exists order_item 
       add constraint order_item_book_id_fkey 
       foreign key (book_id) 
       references book;

    alter table if exists order_item 
       add constraint order_item_order_id_fkey 
       foreign key (order_id) 
       references orders;

    alter table if exists orders 
       add constraint orders_customer_id_fkey 
       foreign key (customer_id) 
       references customer;

    alter table if exists orders 
       add constraint fk_orders_status 
       foreign key (status_id) 
       references order_status;

    alter table if exists review 
       add constraint fk_review_book 
       foreign key (book_id) 
       references book;

    alter table if exists review 
       add constraint fk_review_customer 
       foreign key (customer_id) 
       references customer;
