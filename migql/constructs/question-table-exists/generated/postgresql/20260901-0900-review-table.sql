-- 20260901-0900-review-table

-- part: review-table
-- when: not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = current_schema() and c.relname = 'review' and c.relkind in ('r', 'p'))
create table review (
    id bigint primary key,
    book_id bigint not null,
    stars integer not null
);
