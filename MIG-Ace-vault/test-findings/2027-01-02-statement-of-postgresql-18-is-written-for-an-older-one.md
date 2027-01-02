---
type: finding
date: 2027-01-02
commit: 544097e (product as of b8e28a2)
spec: T5, T14
severity: breaks an upgrade
status: corrected
---

# A foreign key on a partitioned table is proven for PostgreSQL 15, 16 and 17, and the upgrade of such a server stops at it

## What I did

`migace.yaml` names the version of production, `postgresql: version: 16`. A partitioned table gets a column and its foreign key:

```sql
create table sale (id bigint not null, day bigint not null, price integer, shop_id bigint) partition by range (day);
create table sale_0 partition of sale for values from (0) to (100);
alter table sale add constraint sale_shop foreign key (shop_id) references shop (id);
```

`mig make`, `mig test`, `mig release`, and the upgrade of a server of that version with 50 rows.

## What I expected, and why

*Configuration* says of `postgresql.version`: "Use the version you run in production." And *Native SQL* shows that it is used: a function that PostgreSQL 15 does not have is refused. So a statement that this version refuses is not written by `mig make`, or the proof names it.

## What I saw

`mig test`: "Proven with 1 baseline", with one general line, `production runs PostgreSQL 16; MIG-Ace proves on PostgreSQL 18.7`. Then, at the customer:

```text
20270102-0020-sale, part sale-add-sale-shop: cannot add NOT VALID foreign key on partitioned table "sale" referencing relation "shop"
Stopped.
```

PostgreSQL takes `not valid` for a foreign key of a partitioned table since version 18. The snippet has `constraint-add-foreign-key`, so the author never sees the `not valid`.

| Change, written by `mig make`, "Proven" | 15 | 16 | 17 | 18 |
|---|---|---|---|---|
| a foreign key on a partitioned table, also with rolling upgrades | **stops** | **stops** | **stops** | goes |
| an identity column on a table that has partitions: `cannot recursively add identity column to table that has child tables` | **stops** | **stops** | goes | goes |
| a foreign key or a check `not enforced`, syntax of 18 | stops | stops | stops | goes |
| a view that calls `any_value`, a function of 16 | stops | goes | goes | goes |

The first two are the ones that matter: the file in `schema/` is right for that version, a new installation goes through, and only the upgrade stops. In the last two a developer wrote something into `schema/` that their own version does not have, and the install stops too; the same function in a default **is** refused, with a clear message, though as "this is a defect of MIG-Ace. Please report it."

**A way out** for the foreign key: a native part, `alter table sale add constraint sale_shop foreign key (shop_id) references shop (id)`. Proven, and the upgrade on 16 goes. But nobody knows it before the first customer stops.

## How often

Every time; all else in the play goes on all four versions: a check, an index with `include`, `unique nulls not distinct`, `security_invoker`, a trigger.

## What I think the cause is

The functions are compared with a list for each version, the statements are not. The two rows at the top are known to the build without a server: the table is partitioned, and the version stands in `migace.yaml`.

## The scenario as data

`MIG= RUNNER= POSTGRESQL=16 node tests/field/make/older-postgresql.mjs`, and `HA=1` with phases.

**Tried again on 336e5b6, 2027-01-02:** the foreign key is right. On PostgreSQL 15, 16, 17 and 18, as one run and as a rolling upgrade, with and without `on delete cascade`, and when the column of the key is renamed: the key is there and validated on the table and on a partition that only the server has. A row that points nowhere stops the run with the name of the key, and after the row went the next run ends well (`partitioned-foreign-key.mjs`, ten cases on each version). The identity column and the syntax of 18 stop as before; they are question 200.
