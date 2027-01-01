---
type: finding
date: 2027-01-01
commit: 1be5f25
spec: T10
severity: stops a developer
status: in a spec
---

# An enum of the database that Hibernate made cannot be dropped: its two casts hold it

## What I did

A field with `@JdbcTypeCode(SqlTypes.NAMED_ENUM)` goes, or becomes an ordinary `varchar` with `@Enumerated(EnumType.STRING)`. For such a field Hibernate writes three statements, never the first alone:

```sql
create type mood as enum ('GLAD','SAD');
create cast (varchar as mood) with inout as implicit;
create cast (mood as varchar) with inout as implicit;
```

Then `mig make` and `mig test`.

## What I expected, and why

"Proven": nothing uses the type any more, and `mig make` sees that and writes its removal.

## What I saw

The part is `drop type mood`, and the proof stops:

```text
  ✗ 20270101-0631-mood, part mood-drop-enum failed on baseline 1.0.0
    ERROR: cannot drop type mood because other objects depend on it
```

Which objects, it does not say. PostgreSQL says it in its `DETAIL`, "cast from character varying to mood depends on type mood", and that line is not shown. `drop type mood cascade`, the next idea of most people, is refused by the build, with a reason that speaks of views and triggers.

The way out is two native parts before it, `drop cast (varchar as mood)` and `drop cast (mood as varchar)`. No page and no message names it.

## How often

Always with the two casts, so for each enum of a Hibernate project. Without them, which Hibernate never writes, it is proven.

## What I think the cause is

MIG-Ace does not know casts ([[2026-12-31-proof-is-silent-about-objects-it-does-not-compare]]), so nothing drops them first. The same gap the other way round: after an upgrade that brings the type, the casts are missing.

For the message: the `DETAIL` of PostgreSQL belongs under the `ERROR`, here and for each statement that fails.

## The scenario as data

```sql
-- 1.0.0: the three statements above, and
create table customer (id bigint primary key, name varchar(50), mood mood);
-- 1.1.0
create table customer (id bigint primary key, name varchar(50));
```

`tests/field/first-hour/year/enum-named-to-string/`.
