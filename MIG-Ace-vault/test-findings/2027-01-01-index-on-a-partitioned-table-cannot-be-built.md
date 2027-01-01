---
type: finding
date: 2027-01-01
commit: a455563 (product as of a455563)
spec: T5
severity: stops a developer
status: corrected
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

**Tried again on ac82f09, 2027-01-01:** half right. With the application stopped `mig make` writes the index without `concurrently`, and its `doc` names the three steps of the manual of PostgreSQL. The part is right; beside it stand parts for the same index on each partition, which fail: [[2027-01-01-each-change-of-a-partitioned-table-is-written-once-for-each-partition]].

**In a project with rolling upgrades it is as before.** The snippet has `do: create index sale_amount on sale (amount)`, and the build makes `create index concurrently` of it: `cannot create index on partitioned table "sale" concurrently`. The developer sees a word that is not in the file. The same for a unique constraint.

The three steps work, with and without rolling upgrades, if each is written in the right language (`tests/field/make/partitioned-index.mjs`):

```yaml
  - on-sale:
      native:
        postgresql: create index sale_amount on only sale (amount)
  - on-2026:
      do: create index sale_2026_amount_idx on sale_2026 (amount)
  - attach-2026:
      native:
        postgresql: alter index sale_amount attach partition sale_2026_amount_idx
```

With `create index concurrently` in the native part, as the manual has it, they fail: `CREATE INDEX CONCURRENTLY cannot run inside a transaction block`. One `create index` for all as a native part is proven in a project with rolling upgrades too, without a word about the writes that wait.
