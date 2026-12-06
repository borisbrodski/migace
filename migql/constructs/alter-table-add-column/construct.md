# alter table … add column

Adds one column to an existing table.

```text
alter table <table> add column <column> <type> [not null] [default <value>] …
```

## Rules

- The column is written as in `create table`.
- A column that is `not null` without a default fails on a table with rows. Add it as optional, fill it, then set `not null`.

## For administrators

Takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes, for a moment: without a default, or with a constant default, PostgreSQL changes only the catalog. A default that is computed for each row, such as `clock_timestamp()`, rewrites the whole table while the lock is held. After a failure the transaction is rolled back and the table is as before.
