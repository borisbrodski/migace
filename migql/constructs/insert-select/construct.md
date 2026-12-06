# insert … select

Copies rows from one table into another.

```text
insert into <table> (<columns>) select <values> from <table> [<alias>] [where <condition>]
```

## Rules

- The `select` reads one table. No join and no grouping.
- There are as many selected values as columns.

## For administrators

Writes the new rows under a ROW EXCLUSIVE lock on the target table and reads the source under an ACCESS SHARE lock, so the application keeps reading and writing both. It reads the source rows that its condition selects, the whole table without an index. After a failure the transaction is rolled back and no row is inserted.
