# alter table … rename column

Gives a column another name, as SQL writes it.

```text
alter table <table> rename column <old> to <new>
```

## Rules

- `do` runs this one statement.
- An older application version that uses the old name stops working.
- The action [`column-rename`](../column-rename/construct.md) has the same result in a run without a phase. With the phases `start` and `finish` it keeps older versions working.

## For administrators

Changes only the catalog, under an ACCESS EXCLUSIVE lock on the table that is held for a moment. Views and constraints follow the new name, but an application that still uses the old name fails from then on. After a failure nothing is changed.
