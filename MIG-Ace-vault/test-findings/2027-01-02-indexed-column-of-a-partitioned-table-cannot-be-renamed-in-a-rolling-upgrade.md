---
type: finding
date: 2027-01-02
commit: 8a5d3ab (product as of c6eb588)
spec: T3, T6, T14
severity: stops a developer
status: in a spec
---

# In a rolling project a column of a partitioned table with an index cannot be renamed; with a foreign key the partitions keep a name of MIG-Ace

## What I did

A project with `ha.enabled`. A partitioned table with a default partition; one column gets another name, `mig make` writes `column-rename`, and I answer its question with yes. The snippet that it writes for the partition too is deleted, as [[2027-01-01-each-change-of-a-partitioned-table-is-written-once-for-each-partition]] advises.

```sql
create table sale (id bigint not null, sold date not null, shop_id bigint) partition by range (sold);
create index sale_by_shop on sale (shop_id);
create table sale_rest partition of sale default;
```

## What I expected, and why

*Rolling upgrades* has the rename as the change that MIG-Ace plans over both phases by itself, with the indexes on the column. On an ordinary table it does, in all five cases below.

## What I saw

| On the column | ordinary, rolling | partitioned, plain | partitioned, rolling |
|---|---|---|---|
| nothing | proven | proven | proven |
| a check | proven | proven | proven |
| a foreign key | proven | proven | **red** |
| an index | proven | red by the name of the partition's index | **red** |
| a unique constraint | proven | red by the name of the partition's index | **red** |

**An index or a unique constraint:** `cannot create index on partitioned table "sale" concurrently`. The word is nowhere in the snippet; the construct builds the copy of the index that way. `mig make` says nothing about it beforehand.

Taking the index away first does not help, neither with `do: drop index` nor as a native part with `phase: start` in front of the rename: the construct still copies the index that the release before had.

**A foreign key:** the upgrade goes, on PostgreSQL 15 to 18, and every partition keeps the name that the construct uses on the way:

```text
different   foreign key sale_rest.sale_shop: name: expected sale_shop, actual mig_n_f07ff354_sale_shop
```

The rename in `finish` reaches the constraint of the parent; PostgreSQL does not carry it to those of the partitions. On a server it does no harm that I could find. The proof is red all the same, as soon as `schema/` has a partition.

**The ways round, each proven:**

| For | Way |
|---|---|
| the index | three releases: the index goes; the rename; the index comes as a native part, without `concurrently` |
| the foreign key | one snippet: the key goes in a part before the rename and comes in a part with `phase: finish` behind it. Between the phases nothing guards the column |

## How often

Each case twice. The upgrades with a foreign key on 15, 16, 17 and 18, with 300 rows in two partitions.

## What I think the cause is

The constructs of a rolling upgrade do not ask whether the table is partitioned. For the plain `create index` the page already has the three steps of PostgreSQL's manual; here the run could build the index on each partition and then the one of the table, or the build could say in the message that a partitioned table needs the way round. For the name: `alter table <partition> rename constraint` for each partition.

## The scenario as data

`MIG= node tests/field/make/partitioned-rename.mjs`, with `WAYS=1` only the ways round; `partitioned-foreign-key.mjs` for the servers.

**Played again on 1e43668, 2027-01-02:** the foreign key is right: the partitions carry its name after `finish`, in the proof and on PostgreSQL 16 on a partition that only the server has. The index and the unique constraint are as before.
