# alter table … add constraint

Adds a constraint to an existing table.

```text
alter table <table> add constraint <name> primary key (<columns>)
alter table <table> add constraint <name> unique (<columns>)
alter table <table> add constraint <name> check (<condition>)
alter table <table> add constraint <name> foreign key (<columns>) references <table> [(<columns>)]
```

## Rules

- Give the constraint a name. A later snippet can only drop a constraint it can name.
- Existing rows must fulfil the constraint.

## Actions

- `do` runs `add constraint` as one statement. It checks all rows under its lock. The actions [`constraint-add-foreign-key`](../constraint-add-foreign-key/construct.md) and [`constraint-add-check`](../constraint-add-check/construct.md) have the same result in two steps that check the rows under a weak lock.

## For administrators

A check or unique constraint takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes, and reads every row while it holds it; a unique constraint builds its index meanwhile. A foreign key takes a SHARE ROW EXCLUSIVE lock on both tables, which blocks writes, and reads every row of the table. After a failure the transaction is rolled back and nothing is left; the actions constraint-add-check and constraint-add-foreign-key check the rows without blocking writes.

## For administrators, in a rolling upgrade

The index of a unique constraint is built first, with `create unique index concurrently` outside a transaction: the application writes while the table is read twice. The constraint then takes that index under an ACCESS EXCLUSIVE lock held for a moment. A build that did not end leaves an invalid index, which the next run drops before it tries again.
