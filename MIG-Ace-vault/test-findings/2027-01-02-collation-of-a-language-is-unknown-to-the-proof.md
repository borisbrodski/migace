---
type: finding
date: 2027-01-02
commit: 7bdb998e (product as of 5bfc8dd)
spec: T9 (an idea of my own), T14
severity: stops a developer
status: in a spec
---

# A column sorted in German or Swedish cannot be used: the proof does not know the collations of the languages

## What I did

```sql
create table book (
  id bigint primary key,
  title varchar(40) collate "de-x-icu"
);
```

`mig baseline 1.0.0`, or any command that builds `schema/`.

## What I saw

```text
schema/101.sql:1: error: PostgreSQL refused this statement: collation "de-x-icu" for encoding "UTF8" does not exist
```

PostgreSQL 18 in its official image knows it, as does every PostgreSQL that is built with ICU: these collations are made by `initdb`.

| Collation | Server | `mig` |
|---|---|---|
| `"C"`, `"POSIX"`, `"default"`, `ucs_basic`, `unicode`, `pg_c_utf8`, `"und-x-icu"`, `"en_US"`, `"en_US.utf8"` | yes | goes |
| `"de-x-icu"`, `"de-DE-x-icu"`, `"sv-x-icu"`, `"en-US-x-icu"` | yes | **does not exist** |

The same for a file of `pg_dump` (`COLLATE pg_catalog."de-x-icu"`), for an index, for a view with `order by title collate …`, and for a native part. So a project that has one of them already cannot take its first baseline.

## What I expected, and why

*The desired schema*: "everything PostgreSQL can do is allowed in these files." The page says that collations are not compared; it does not say that the ones of PostgreSQL are missing. The message sounds like a typing mistake of the developer, who looks at their server and finds the collation there.

## How often

Every time, with each collation of a language.

## The way out

A collation of the project itself is proven, sorts as it should on the server (`apfel Äpfel Zebra`), and would be worth a line in the message and on the page:

```sql
create collation german (provider = icu, locale = 'de');
```

It serves a new column. For a column that exists with `"de-x-icu"` it is another collation, and the change of a column's collation [is not seen by the proof](2026-12-31-proof-is-silent-about-objects-it-does-not-compare.md).

## What I think the cause is

The database in memory has the rules of ICU (the collation `german` works), but not the rows in `pg_collation` that `initdb` makes from the list of ICU. They could be added when it starts, from a list of names, or when a statement asks for one of the form `<language>-x-icu`.

## The scenario as data

`MIG= RUNNER= node tests/field/make/collations.mjs`
