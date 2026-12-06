# insert … values

Inserts one row.

```text
insert into <table> (<columns>) values (<values>)
```

## Rules

- The columns are named. There are as many values as columns.
- Text needs single quotes. A word without quotes is a name.
- The same operation can be written with the `insert` key in YAML form.

## For administrators

Inserts one row under a ROW EXCLUSIVE lock, which lets others read and write the table. After a failure the transaction is rolled back and the row is not there.
