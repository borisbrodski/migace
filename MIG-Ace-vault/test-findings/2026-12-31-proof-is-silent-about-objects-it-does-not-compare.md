---
type: finding
date: 2026-12-31
commit: 142fc49 (product as of 5874435)
spec: T9
severity: misleads
status: in a spec
---

# The proof says nothing about an exclusion constraint, a policy, a rule, a cast and others that it does not compare

## What I did

A small project with a baseline and a release. Then one statement comes into `schema/` and nothing else, as if the developer had forgotten the snippet, and `mig test` judges it. 53 statements, each in a project of its own: `tests/field/first-hour/unseen.mjs`.

## What I expected, and why

`desired-schema.md`: "Some kinds of objects are not in the model yet: […]. They are not compared, so the proof cannot see a difference in them. **`mig compile` and `mig test` say so, one line for every kind**". So each statement either fails the proof or is named.

## What I saw

"Proven with 1 baseline." without a word, for:

| In `schema/` | What a customer after an upgrade lacks |
|---|---|
| `exclude using …` (exclusion constraint) | the rule itself: rows that overlap are accepted |
| `enable row level security`, `create policy` | the protection: every user sees every row |
| `create rule` | what the rule does |
| `create cast`, where its type is there already | see below |
| the collation of a column | another order, another result of `<` |
| `replica identity`, a publication | a subscriber that gets no updates |
| `unlogged` or not | rows after a crash |
| the owner of a sequence (`owned by`) | the sequence stays when the table goes |
| extended statistics, a statistics target | plans |
| the comment of an index, a constraint, a sequence | nothing that matters |
| a row (`insert into …`) | the row |

`seen`: 20, among them everything that the page lists as compared. `named`: aggregates, operators, composite types. Refused with an error: 9. Not in the table, because the page excludes them: rights, and settings of storage.

**The cast is what Hibernate itself writes.** For an enum that is mapped with `@JdbcTypeCode(SqlTypes.NAMED_ENUM)`:

```sql
create type Cover as enum ('HARD','SOFT');
create cast (varchar as Cover) with inout as implicit;
create cast (Cover as varchar) with inout as implicit;
```

`mig make` writes a snippet for the type and none for the two casts, `mig test` proves it, and then two databases of the same release answer differently, on PostgreSQL 15 and 18:

```text
insert into edition (id, cover) values (7, 'HARD'::varchar)
installed:  INSERT 0 1
upgraded:   ERROR: column "cover" is of type cover but expression is of type character varying
```

The application itself wrote its rows on both; a native query with a text parameter is where it shows.

The row is Hibernate's too: `insert into hibernate_sequences(sequence_name, next_val) values ('default',0)` for `GenerationType.TABLE`. Hibernate went on without it.

## How often

Every time.

## What I think the cause is

`NOT_COMPARED_KINDS` in `databases/postgresql/src/catalog-queries.ts` is a list of thirteen kinds with a schema of their own. What hangs on a table (`contype = 'x'`, policies, rules, statistics, `relrowsecurity`, `relpersistence`, `relreplident`, the collation of a column) and what has no schema (casts, publications) is not asked for.

A list by hand will miss the next kind. The other way round finds all: an object with an entry in `pg_depend` or `pg_class` that no query of the reader has read.

## The scenario as data

`node tests/field/first-hour/unseen.mjs`, or with a word of a name: `node tests/field/first-hour/unseen.mjs policy`.
