---
type: finding
date: 2026-12-31
commit: b7063b8 (product as of b7063b8)
spec: T3
severity: disturbs a running application
status: in a spec
---

# The rename of a column of a partitioned table changes nearly all rows in one statement, and writes wait for it

## What I did

`start` of a `column-rename`, while an application changes single rows of the table, 400 a second in eight sessions. Once the table is plain, once the same table has three partitions.

`mig baseline` refuses a partitioned table (a finding of 28 December), so I took the script of the plain table. Its statements are the same.

## What I expected, and why

*Zero-downtime changes*: "the existing values are copied in portions".

## What I saw

| Table | Rows | The longest write | Writes that waited over 0.5 s | `start` |
|---|---|---|---|---|
| plain | 600,000 | below 0.1 s | 0 of 11,994 | 1.9 s |
| **partitioned** | 600,000 | **1.6 s** | **339** of 12,018 | 2.0 s |
| **partitioned** | 1,000,000 | **2.6 s** | **852** of 12,082 | 3.1 s |

The wait grows with the table: a write that meets the copy waits until the whole statement is through. At a hundred million rows that would be minutes. That number is mine, from the two above; I did not play it.

No write failed, and no value was lost.

## How often

Three of three with partitions, none of two without; PostgreSQL 18.

## What I think the cause is

The copy counts the blocks of the table with `pg_relation_size`, and a partitioned table has none itself. So the portions end after the first one, and the last statement, "What the portions did not reach, such as the rows of a partition", changes all the rest at once.

The new giving way (M7.32-AC-06) makes it harder there: where this statement has to wait for a row of the application, it gives back everything and starts again with everything.

Going through the partitions, `pg_partition_tree`, each in portions by its own blocks, would do.

## The scenario as data

`tests/field/values/rename-under-load.sh parted 18 1000000` and `… plain 18`.
