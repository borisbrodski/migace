---
type: finding
date: 2027-01-01
commit: ac82f09
spec: M7.41-AC-01, T5
severity: stops a developer
status: in a spec
---

# A change of a partitioned table is written once more for each partition, and none of these snippets is proven as `mig make` writes it

## What I did

`sale`, partitioned by range of the day, with one partition for each year, as people have it for a table that grows. Nineteen plays, `tests/field/make/partitions.mjs`: `mig make`, `mig test`, and where that is proven the upgrade on PostgreSQL 18, compared with a new installation. First as `mig make` writes it, then with what a developer has to do by hand.

## What I expected, and why

*Generated snippets* says of a partition that is new or goes that the part has to be written by hand, and it does say so. For a new column of `sale` it says nothing, so one `alter table sale add column note varchar(50)`.

## What I saw

```text
- sale-add-column-note           alter table sale add column note varchar(50)
- sale-2026-add-column-note      alter table sale_2026 add column note varchar(50)
- sale-2027-add-column-note      alter table sale_2027 add column note varchar(50)

  ✗ part sale-2026-add-column-note failed on baseline 1.0.0
    ERROR: cannot add column to a partition
```

| The change of `sale` | What PostgreSQL says of the part for the partition |
|---|---|
| a column more, one less, one with a default, another name, a longer type, optional again | `cannot add column to a partition` and the like |
| an index, a unique constraint | `relation "sale_2026_amount_idx" already exists` |
| a check, a foreign key | `constraint "positive" for relation "sale_2026" already exists` |
| a child of `inherits` and a column of its parent | `column "note" of relation "novel" already exists` |

Ten ordinary changes of a partitioned table, and **none of them is proven as it is written**. With sixty partitions, one for each month of five years, the snippets are sixty-one.

**By hand all ten are right** with the application stopped, with the schema of a new installation:

1. Take away every part that names a partition.
2. Give the test rows a day for which there is a partition. `mig make` writes rows without one, and they end in `no partition of relation "sale" found for row`.
3. Give each partition two rows of its own, `fill: all` and `fill: required`. The proof asks for them for every partition of a table that the snippet changes: `sale_2027 has no row with a value in every column`. With sixty partitions that is a hundred and twenty rows in each snippet.

The child of `inherits` I did not get through; its parent's column asks for a row that my play does not write.

**In a project with rolling upgrades** the same changes are right by hand, but for those that need `phase: finish` or have no way on any table. An index and a unique constraint stop also without the parts for the partitions: the build writes `concurrently` into them by itself, see the retry in [[2027-01-01-index-on-a-partitioned-table-cannot-be-built]].

## How often

Every time. For a partitioned table the rows of the first baseline have to be given by hand too, which `mig baseline` says well: "Give these rows in a file … `--rows <file>`".

## What I think the cause is

The model has each partition as a table with columns, indexes and constraints of its own, and compares them one by one. What a partition has from its parent comes along by itself, in `pg_attribute.attislocal`, `pg_index` with a parent in `pg_inherits`, and `pg_constraint.conparentid`.

## The scenario as data

`MIG= RUNNER= AS_MADE=1 node tests/field/make/partitions.mjs` as it is written, without `AS_MADE` by hand, `HA_ON=1` with rolling upgrades.
