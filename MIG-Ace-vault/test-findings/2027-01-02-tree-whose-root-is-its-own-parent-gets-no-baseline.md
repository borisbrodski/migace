---
type: finding
date: 2027-01-02
commit: 72067b70 (product as of b5db15b)
spec: T9 (an idea of my own: rules as real tables have them)
severity: stops a developer
status: corrected
---

# A tree whose root is its own parent gets no baseline, with a right row in `--rows` either

## What I did

```sql
create table category (
  id bigint primary key,
  name varchar(40) not null,
  parent_id bigint not null,
  constraint parent foreign key (parent_id) references category (id)
);
```

A common form of a tree: the root points to itself, so that no code has to ask for an empty parent. PostgreSQL takes it: `insert into category values (1, 'all', 1)`.

`mig baseline 1.0.0 --no-llm`, and then with `--rows` and a file with `row: { id: 1, parent_id: 1 }`.

## What I saw

Both times code 1, and no baseline for any table:

```text
mig baseline: the table category refers to itself with the foreign key parent, which can neither be empty nor be checked at the end of a transaction. No row can be the first. Let a column of it be empty, or make it deferrable.
```

"No row can be the first" is not so, and the file with that first row is not read.

## What I expected, and why

For a table whose rows cannot be made `mig baseline` has a good answer already: it writes the baseline without them, names the table and asks for `--rows`. At the least that here. Better: the first row of such a table refers to itself.

## How often

Every time. One such table stops a project at its first command.

## The way out

`deferrable initially deferred` at the key, as the message says: then baseline, a new column, the proof and a server go. But the customers have the key as it was, and the schema of a project that begins with MIG-Ace should be theirs.

## The scenario as data

`MIG= RUNNER= node tests/field/make/tree-with-a-root.mjs`

**Tried again on ca0d3a59, 2027-01-02:** right. The baseline has its rows, `--rows` with the root goes, a new column is proven and arrives on a server. Five of nine forms of such a table go as well; the others have a way and [a finding of their own](2027-01-02-other-trees-get-a-red-proof-from-the-rows-that-mig-make-wrote.md).
