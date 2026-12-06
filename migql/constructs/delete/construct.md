# delete

Removes rows from one table.

```text
delete from <table> [<alias>] [where <condition>]
```

## Rules

- One table. No join: use a subquery in the condition.
- State how many rows you expect with `expect-rows`.

## For administrators

Removes rows under a ROW EXCLUSIVE lock, which lets others read and write other rows, and locks each row it removes until its transaction commits. It reads the whole table unless an index finds the rows; with `batch` the rows are removed in portions, each committed on its own. After a failure the statement removed nothing, or with `batch` the portions before the failed one stay removed.
