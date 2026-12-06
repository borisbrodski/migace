# drop index

Removes an index.

```text
drop index [concurrently] <name>
```

## Rules

- The index is named. The table is not needed.
- `concurrently` removes the index while the table stays usable.

## For administrators

Without `concurrently`, takes an ACCESS EXCLUSIVE lock on the table for a moment, which blocks reads and writes. With `concurrently` the statement waits for the transactions that use the index and blocks nobody, and it runs outside a transaction. After a failure the index is kept.
