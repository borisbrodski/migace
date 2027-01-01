---
type: finding
date: 2026-12-31
commit: b7063b8 (product as of b7063b8)
spec: T9
severity: stops a developer
status: in a spec
---

# `batch` does not work on a table whose key is a UUID

## What I did

```yaml
- lower-email:
    do: update customer set email = lower(email) where email <> lower(email)
    batch: 2 by id
```

on tables whose `id` has different types.

## What I expected, and why

*Data migrations* asks for a column that is unique and not empty. A primary key is, whatever its type, and `GenerationType.UUID` is a common choice.

## What I saw

| Type of `id` | |
|---|---|
| `bigint`, `numeric`, `varchar`, `date`, `timestamp`, `timestamptz` | works, all rows changed |
| **`uuid`** | **`ERROR: function max(uuid) does not exist`** |

`mig test` stops at it, so no customer sees it. The message names a function that nobody wrote, and the page has no word about types. A table with such a key often has no other unique column, and then a large table cannot be changed in portions at all.

## How often

Every time: PostgreSQL 18 and 15.

## What I think the cause is

`migace_batch` finds the end of a portion with `select max(k) from (select … order by … limit …)`. These versions of PostgreSQL order a `uuid` and have no `max` for it. The last row of the same ordered selection, `… order by k offset <size - 1> limit 1` with the last row for a shorter portion, needs no `max`.

## The scenario as data

`node tests/field/values/both-write.mjs batch-by-uuid batch-by-bigint batch-by-varchar batch-by-numeric batch-by-date batch-by-timestamp batch-by-timestamptz`
