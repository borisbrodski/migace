---
type: finding
date: 2027-01-01
commit: a455563 (product as of a455563)
spec: T5
severity: stops a developer
status: in a spec
---

# The index that `mig make` writes for a partitioned table cannot be built

## What I did

`create index ix_a on sale (a);` comes into `schema/`, and `sale` is partitioned. `mig make`, `mig test`.

## What I expected, and why

A part that runs. *Generated snippets*: for a new index "`create index` or `add constraint`, with its name".

## What I saw

`mig make` writes `do: create index concurrently ix_a on sale (a)`, and `mig test` stops:

```text
✗ 20270101-0536-sale, part sale-add-ix-a failed on baseline 1.0.0
ERROR: cannot create index on partitioned table "sale" concurrently
```

PostgreSQL has no `concurrently` for a partitioned table. The way is an index on the parent alone (`on only sale`), one with `concurrently` on each partition, and `attach partition`. Nothing says so. A developer who takes `concurrently` away gets through, and blocks every write to all partitions while the index is built; the other way is a page of native SQL.

## How often

Every time.

## The scenario as data

`node tests/field/odd/odd.mjs 'small: an index on a partitioned table'`
