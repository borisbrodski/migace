-- 20260311-0900-wish-list

-- part: create-table
create table wish (
    id bigint not null primary key,
    customer_id bigint not null references customer (id) on delete cascade,
    book_id bigint references book on delete set null,
    constraint fk_wish_book foreign key (book_id) references book (id) on delete set null
);
