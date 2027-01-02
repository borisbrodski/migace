---
type: finding
date: 2027-01-02
commit: 544097e (product as of b8e28a2)
spec: T5
severity: misleads
status: corrected
---

# A column that PostgreSQL computes when it is read becomes a stored one by the upgrade, and that is proven

## What I did

```sql
create table book (id bigint primary key, title varchar(40), price integer,
  gross integer generated always as (price * 2) virtual);   -- new
```

`mig make`, `mig test`. Also a stored column that becomes virtual in `schema/`, and the other way round.

## What I expected, and why

*The desired schema*: "everything PostgreSQL can do is allowed in these files", and the list of what is not compared does not name it. `virtual` came with PostgreSQL 18, and there it is what a generated column is without a word behind it.

## What I saw

```text
alter table book add column gross integer generated always as (price * 2) stored
Proven with 1 baseline.
```

An installed database computes the value at each read, an upgraded one has it on disk. The upgrade writes the whole table again while nobody can read it, which the author wanted to avoid with `virtual`. From stored to virtual and back `mig make` writes nothing, and "Proven" again.

With `postgresql.version: 15`, where `virtual` is an error of syntax, an upgrade goes through and only a new installation stops.

## How often

Every time, on all three ways.

## What I think the cause is

The model reads the expression, and not `pg_attribute.attgenerated`, which is `s` or `v`.

## The scenario as data

`MIG= RUNNER= POSTGRESQL=18 node tests/field/make/older-postgresql.mjs 'computed when'`

**Tried again on 1e43668, 2027-01-02:** right. `virtual`, and no word behind it, stays virtual, in a new column and in a new table, with and without rolling upgrades; `stored` stays stored. From one to the other `mig make` writes a `todo` that says what PostgreSQL cannot do.
