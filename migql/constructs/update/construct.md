# update

Changes the values of rows in one table.

```text
update <table> [<alias>] set <column> = <value>, … [where <condition>]
```

## Rules

- One table. No `from` and no join: look a value up with a subquery.
- Write the statement so that it can run again after an interruption, for example with `where <column> is null`.

## For administrators

Changes rows under a ROW EXCLUSIVE lock, which lets others read and write other rows, and locks each row it changes until its transaction commits. It reads the whole table unless an index finds the rows, and writes a new version of every changed row; with `batch` the rows change in portions, each committed on its own. After a failure the statement changed nothing, or with `batch` the portions before the failed one keep their new values.
