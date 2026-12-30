---
type: finding
date: 2026-12-29
commit: b77c49f
spec: t1-the-ground
severity: rough
status: in a spec
---

# The sample application cannot run on the bookshop that T1 and T3 use

## What I did

Started `samples/spring-boot-bookshop` on a database of `examples/bookshop`.

## What I expected, and why

T1 wants a load on the sample application that touches every table. T3 runs that application on the grown bookshop of T1.

## What I saw

```text
Schema validation: missing column [text] in table [review]
```

The sample has a schema of its own with `book`, `customer` and `review`, and two endpoints. The bookshop calls the column `review_text`, and has orders, order items and more.

## How often

Every time.

## What I think the cause is

They are two schemas with one name. Either the sample grows to the schema of `examples/bookshop`, or T1 and T3 name another application.

## Tried again

Tried again on 2026-12-30, commit `3e3b4e4`, Node 22.22.2, PostgreSQL 17.12. The sample now grows to the bookshop (M7.25-AC-07): `examples/bookshop` compiled with the new mig
(10 snippets, 22 parts), installed into `bookshop_f3c` (16 steps, run 1 `done`); the sample JAR started
on that database with `bookshop.database=migrate` found nothing to do — the install had already brought it up to date
(`mig_run` run 2 = `nothing to do`, the log says "Nothing to do."), the check said up to date, and POST `/customers` and `/books` wrote rows; a second
start with `check` passed; `mig test` says `compared: A = B`. **Corrected:** the sample
serves the bookshop database.

```text
MigAceCheck : The schema of the connection is up to date: s1:2864427c...
mig test: 1.0.0  migrated: 10 snippets, 22 parts  ok     compared: A = B  ok
```

Log: `/workspace/logs/f3-retest.log`.
