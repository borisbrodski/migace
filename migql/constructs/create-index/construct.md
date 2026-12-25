# create index

Creates an index on one or more columns of a table.

```text
create [unique] index [concurrently] <name> on <table> (<columns>)
```

## Rules

- The index has a name.
- `concurrently` builds the index while the table stays usable.
- Index types and expressions that only one database knows belong in a `native` part.

## For administrators

Without `concurrently`, the index is built under a SHARE lock: the table can be read, but writes wait until the whole table is read and sorted. With `concurrently` writes go on; the table is read twice, and the statement runs outside a transaction. A failed concurrent build leaves an invalid index, which the next run drops before it tries again.

## For administrators, in a rolling upgrade

The index is built with `concurrently`, whether the part says so or not: the application writes while the table is read twice, and the statement runs outside a transaction. A build that did not end leaves an invalid index, which the next run drops before it tries again.
