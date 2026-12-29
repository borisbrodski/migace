---
type: finding
date: 2026-12-28
commit: b77c49f
spec: t5-odd-input
severity: misleads
status: in a spec
---

# `mig baseline` refuses every project with a partitioned table

## What I did

One partitioned table in `schema/`, then `mig baseline 0.0.1`:

```sql
create table book (id bigint not null, title varchar(200) not null, primary key (id)) partition by range (id);
create table book_p1 partition of book for values from (minvalue) to (1000000);
```

## What I expected, and why

A baseline with a row that fits a partition, or a hint how to give one. The manual does not mention partitions.

## What I saw

```text
a row of book cannot be inserted: no partition of relation "book" found for row
```

The generated row takes a value that no partition holds:

| Partitioned by | Value of the generated row |
|---|---|
| range of `bigint` | 9223372036854775807 |
| range of `date` | 2000-01-01 |
| list of text | the name of the column |

A default partition does not help; PostgreSQL then answers "violates partition constraint". Without a baseline no change of such a project can be proven. Compile, install and upgrade work with partitioned tables.

## How often

Every time, for range and list, with and without a default partition.

## What I think the cause is

`databases/postgresql/src/test-rows.ts` does not read the bounds of the partitions.
