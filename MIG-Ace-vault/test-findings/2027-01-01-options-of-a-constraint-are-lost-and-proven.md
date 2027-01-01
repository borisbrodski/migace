---
type: finding
date: 2027-01-01
commit: a455563 (product as of a455563)
spec: T5
severity: breaks an upgrade
status: in a spec
---

# `mig make` writes another constraint or index than `schema/` has, and the proof does not see it

## What I did

A constraint or an index with one of the options below comes into `schema/`; `mig make`, `mig test`, `mig release`; a server with PostgreSQL 18 is upgraded by the runner, another one by `psql`, and both are compared with a fresh install.

## What I expected, and why

*The desired schema* says that primary keys, foreign keys, unique and check constraints and indexes are compared. *Proven* means that an upgraded database has the schema of an installed one.

## What I saw

"Proven" each time, and after the upgrade:

| In `schema/` | What `mig make` writes | What an upgraded customer has, and a new one not |
|---|---|---|
| `unique (n) deferrable initially deferred`, new | `unique (n)` | a transaction that swaps two numbers fails |
| an existing `unique (n)` becomes `deferrable` | nothing: "Nothing to generate" | the same |
| `unique nulls not distinct (n)`, and the same of an index | `unique (n)` | two rows without a value, which the rule forbids |
| `foreign key (x, y) … match full` | without `match full` | a row with half a reference goes in |
| `on delete set null (y)` | `on delete set null` | the delete sets `x` too, and fails when `x` is mandatory |
| `create index … include (a)`, `unique (b) include (a)` | without `include` | a slower query |

For a foreign key, `deferrable` and `on delete cascade` are right, both new and changed.

**With `nulls not distinct` it goes in a circle as well.** `mig test` says "Proven", and `mig make` after it finds a difference: it writes a second snippet that drops `uk_n` and adds it again, in the same wrong words, and says "the new snippets reach schema/". Each further `mig make` writes one more.

## How often

Every time.

## What I think the cause is

The model has no place for these options ([the journal of M7.29](../journal/2027-01-01-m7-29-the-description-from-the-model.md) lists `match full`, the columns of `set null` and the included columns; it does not list `deferrable` of a unique constraint and `nulls not distinct`). `pg_get_constraintdef` and `pg_get_indexdef` have all of them in one text.

## The scenario as data

`node tests/field/odd/odd.mjs 'small: a unique' 'small: an index with include' 'match full' 'set null of one'`
