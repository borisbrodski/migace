create table review (
  id      bigint not null,
  book_id bigint not null,
  primary key (id),
  constraint "FK Review Book" foreign key (book_id) references book
);
