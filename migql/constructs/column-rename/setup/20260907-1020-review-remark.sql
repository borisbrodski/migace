create table review (
  id          bigint         not null,
  book_id     bigint         not null,
  customer_id bigint         not null,
  stars       integer        not null,
  review_text varchar(2000)  not null default '',
  created_at  timestamp      not null,
  primary key (id),
  constraint uq_review_book_remark unique (book_id, review_text),
  constraint ck_review_remark check (review_text <> '-')
);
create index ix_review_remark on review (review_text);
create index ix_review_remark_lower on review (lower(review_text)) where stars > 3;
