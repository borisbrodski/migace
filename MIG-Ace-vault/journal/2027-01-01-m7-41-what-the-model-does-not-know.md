---
type: journal
date: 2027-01-01
---

# M7.41: what the model does not know

Spec: [M7.41](../specs/m7-41-what-the-model-does-not-know.md). This note grows with the criteria.

## AC-01, first half: the model knows a partition

[Finding](../test-findings/2027-01-01-new-partition-becomes-an-ordinary-table.md): a new partition for the new year became an ordinary table in the upgraded database, that was proven, and the first row of the new year was refused. The model read a partition as a table and nothing said which it was.

- **The model** has two marks on a table, `partitioned` and `partition` (`core/src/schema/model.ts`), and no more: not the parent, not the key, not the bounds. The reader sets them from the catalog (`TABLES` in `databases/postgresql/src/catalog-queries.ts`).
- **The comparison** says them as properties of the table where they hold, so a table that is a partition on one side and an ordinary table on the other is a difference: "table sale_2027: partition: expected yes, actual nothing". The text of a schema without partitions is what it was, and no golden file changed.
- **What is not compared is said:** the proof names "key of a partitioned table" and "bounds of a partition" with their tables in its line of what it does not compare.

**Still to do of AC-01:** `mig make` writes an ordinary `create table` for a partition today. It is to stop with a `todo` that says what `schema/` has and that the part is written by hand; and an index on a partitioned table is to be written without `concurrently`, with the three steps of PostgreSQL's manual named. The build of a project with rolling upgrades also writes `concurrently` for an index of the phase `start`, and does not know whether its table is partitioned.

Breaks: `tools/break-series/breaks/m7-41-partitions.json`, five, all noticed.
