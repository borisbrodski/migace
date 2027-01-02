---
type: finding
date: 2027-01-02
commit: 544097e (product as of b8e28a2)
spec: T14, T5
severity: stops a developer
status: in a spec
---

# A table whose partitions the application makes cannot be changed with a proof: the proof asks for a row that no partition takes

## What I did

ThingsBoard, and then the same with the bookshop. An application that writes a lot makes its partitions while it runs, one for each month or day. `schema/` has the table and says nothing of partitions:

```sql
create table sale (id bigint not null, day bigint not null, note varchar(20), price integer not null) partition by range (day);
```

Then eleven ordinary changes of `sale`: `mig make`, `mig test`, and the upgrade of a database that has three partitions and 90 rows.

## What I expected, and why

A way to a proven release. The structure is the common one; ThingsBoard has ten such tables, and the extension pg_partman works like this.

## What I saw

The **scripts are right**: all eleven upgrades on PostgreSQL 18 go through, with every row and with the change in each partition. The **proof** is not to be had for nine of them:

```text
  ✗ 20270102-0006-sale, the test row at 20270102-0006-sale.migql.yaml:12 failed on baseline 1.0.0
    ERROR: no partition of relation "sale" found for row
```

and without these test rows:

```text
  ✗ sale has no row with a value in every column
    Add a testdata entry with "fill: all" to 20270102-0006-sale.
```

So the advice leads in a circle. Only an index and the removal of the table are proven.

Nor do the partitions come in by another door. A baseline from a real database, which has them, differs from `schema/`:

```text
  ✗ A and B differ
    unexpected  table ts_kv_2026_11
    unexpected  table ts_kv_2026_12
```

and `mig make` then writes a part for each of them with "Write this part by hand". It drops none of them, which is good. `mig baseline` says "no partition of relation "sale" found for row" and "Give these rows in a file", and that file cannot help either.

**A way out that I found, and that changes the product:** a default partition in `schema/`, `create table sale_rest partition of sale default`, and after each `mig make` the snippets for `sale_rest` deleted, see [[2027-01-01-each-change-of-a-partitioned-table-is-written-once-for-each-partition]]. Then all eleven are proven, and right at the customer. But every customer gets a partition that is there for the proof, and PostgreSQL searches a default partition each time the application makes a new one. ThingsBoard reads the names of its partitions and logs a warning for a name that is no number.

## How often

Every change of such a table that is more than an index.

## What I think the cause is

The coverage rule asks each changed table for its two rows, and does not know a table that can hold none. Two ideas: the proof gives a partitioned table without a partition a default one in its own databases, A and B alike, and the comparison leaves it out. And a partition of a table in `schema/` that `schema/` does not name is no difference, as the partitions are data of the running product there.

## The scenario as data

`MIG= RUNNER= node tests/field/make/run-time-partitions.mjs`; `DEFAULT=1` with a default partition, `DEFAULT=2` with its snippets deleted.

**The first such table of a project, 2027-01-02, acdd7ed.** A new table with `partition by range (day)` and no partition in `schema/`: `mig make` writes an ordinary `create table sale (…)` without `partition by` and without a `todo`, and ends with

```text
  ✗ the new snippets leave 1 difference; this is a defect of MIG-Ace. Please report it. The files stay.
    different   table sale: partitioned: expected yes, actual nothing
```

With a partition in `schema/` the part for that partition has a `todo`, and the one for the table has none either. Nothing wrong reaches a customer, as the proof is red. But the key of the partitions is the one thing that the developer has to know here, and the line "not compared: key of a partitioned table sale" stands above, so a wrong key is proven.
