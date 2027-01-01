---
type: finding
date: 2027-01-01
commit: a455563 (product as of a455563)
spec: T5
severity: breaks an upgrade
status: corrected
---

# A new partition becomes an ordinary table, "Proven", and the first row of the new year is refused

## What I did

A project with a partitioned table adds the partition of the next year to `schema/`, then `mig make`, `mig test`, `mig release`, and the upgrade of a server with PostgreSQL 18:

```sql
create table sale (id bigint not null, day date not null, primary key (id, day)) partition by range (day);
create table sale_2026 partition of sale for values from ('2026-01-01') to ('2028-01-01');
create table sale_2028 partition of sale for values from ('2028-01-01') to ('2029-01-01');   -- new
```

## What I expected, and why

*The desired schema*: "Because MIG-Ace reads the schema from a real PostgreSQL database, everything PostgreSQL can do is allowed in these files." And its list of what is not compared names neither partitions nor inheritance. So: the right statement, or a difference that fails the proof, or a line "not compared".

## What I saw

`mig make` writes

```yaml
  - sale-2028-create-table:
      do: |
        create table sale_2028 (
          id bigint not null,
          day date not null,
          constraint sale_2028_pkey primary key (id, day)
        )
```

`mig test`: "Proven with 1 baseline." The upgrade ends with "Done", the start check passes. Then, in a database that was upgraded:

```text
insert into sale values (1, '2028-05-05');
ERROR:  no partition of relation "sale" found for row
DETAIL:  Partition key of the failing row contains (day) = (2028-05-05).
```

In one that was installed the row goes in. The table `sale_2028` is there in both, so a look at the list of tables shows nothing, and the failure comes on the first day of the new range, maybe months after the upgrade.

The same cause, other shapes, all "Proven":

| New in `schema/` | In an upgraded database |
|---|---|
| a partitioned table with its partitions | `sale` is an ordinary table, its partitions are tables of their own and stay empty |
| `create table novel (pages integer) inherits (book)` | `novel` does not inherit: a row of it is missing in `select … from book` |

And one that stops the developer: a parent gets a column, and `mig make` writes `alter table novel add column b` for the child too, which has the column by then: `ERROR: column "b" of relation "novel" already exists`.

## How often

Every time, runner and `psql` alike.

## What I think the cause is

The model has no `relkind = 'p'`, no key of the partitions and no `pg_inherits`. Until it has, a line "not compared: partitioned table sale" as M7.35-AC-17 wants it is not enough here, because `mig make` writes a wrong statement: it should refuse, or write a `todo`.

## The scenario as data

`node tests/field/odd/odd.mjs 'small: a partition more' 'small: a new partitioned' 'small: a new table that inherits' 'a table that inherits'`

**Tried again on ac82f09, 2027-01-01:** right for partitions. `mig make` writes a `todo` for a new partition, one that goes, a default partition, and a new partitioned table with its partitions, and with the statement written by hand each is proven, and an upgraded database has the layout of a new one. Where only the `todo` line is taken away, `mig test` is red. A new partitioned table needs `--single-snippet` or rows by hand, because its test rows come before its partitions.

**A partition for the wrong year is proven:** the schema says 2028, the part by hand 2029. `mig test` says "not compared: bounds of a partitions sale_2026, sale_2027, sale_2028" above it, so this is said and no finding of its own. It is the mistake that one makes when the snippet of last year is copied, and the first row of 2028 is refused then, as in the finding. (The line should say "of partitions".)

What a table with partitions still costs in ordinary work is in [[2027-01-01-each-change-of-a-partitioned-table-is-written-once-for-each-partition]]. A child of `inherits` still gets the column of its parent a second time.
