---
type: finding
date: 2027-01-02
commit: f46bae9 (product as of c6eb588)
spec: T14 (a year with Keycloak), T6
severity: breaks an upgrade
status: in a spec
---

# A column of a unique constraint gets mandatory: the fill that `mig make` writes is proven and makes rows equal at a customer

## What I did

```sql
create table copy (
  id bigint primary key,
  book_id bigint not null,
  shelf varchar(20),                              -- next release: not null default 'none'
  constraint copy_once unique (book_id, shelf)
);
```

`mig make` writes the fill, with a `todo` for its value:

```yaml
- fill:
    todo: Choose a value for the rows of copy that exist
    do: update copy set shelf = ? where shelf is null
```

I answer with the new default, `'none'`. What else would one take.

## What I saw

`mig test`: **Proven.** On a server with two copies of one book without a shelf, which the constraint allowed until then, because empty values are never equal:

```text
20280101-0900-wrong, part fill: FAILED: duplicate key value violates unique constraint "copy_once"
```

## What I expected, and why

That the `todo` or a warning says it. The answer is in the schema: the column is part of a unique constraint or of a unique index, and the statement gives one constant to every empty row. The manual names the proof as the place where such a thing is found.

In the year with Keycloak the proof did find it, by luck: there both made-up rows belong to the same person, since `user_entity` has few rows to point to. And then it said that it is [only about a test row](2027-01-02-proof-calls-a-real-mistake-one-of-its-test-rows.md).

## How often

Every time that the rows made up by the proof differ in another column of the constraint. Since 3b0138e they always do, unless a foreign key brings them together: the value has the number of the row in it.

## What I think the cause is

No row of the proof has the values that are possible only because one of them is empty. Two ways: `mig make` says at the `todo` "`shelf` is part of the unique constraint copy_once: two rows with the same book_id and an empty shelf get equal"; or the proof adds, for a unique rule with a column that may be empty, one pair of rows that are equal but for the key and have that column empty. Both are allowed by the schema that the release before had.

## The scenario as data

`MIG= RUNNER= node tests/field/make/it-is-about-a-test-row.mjs`, its first case.

**Read again on 72067b70, 2027-01-02:** the `todo` names the constraint or the index, says that rows get equal with one value for all, and what to do; for a constraint over one column or two, a unique index and a partial one, with and without rolling upgrades. An index on an expression, `unique (lower(shelf))`, is not named. The proof is as before, and *Generated snippets* says so.
