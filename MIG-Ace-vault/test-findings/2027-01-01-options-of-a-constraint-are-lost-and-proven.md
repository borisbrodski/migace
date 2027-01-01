---
type: finding
date: 2027-01-01
commit: a455563 (product as of a455563)
spec: T5
severity: breaks an upgrade
status: corrected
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

**Played again on 136975e (M7.41-AC-03), 2027-01-01,** although the status is still "in a spec": the first half is there, **nothing is proven and wrong any more.** `tests/field/make/options.mjs`: 17 options of constraints and indexes, each new, changed, taken away, beside a rename of its column, both together, and beside a rename of its table; 101 plays. Where an option is lost the proof is red, and says what is missing in the words of PostgreSQL: `unique constraint t.k: definition: expected UNIQUE (n) DEFERRABLE INITIALLY DEFERRED, actual UNIQUE (n)`.

What `mig make` writes is as before. For a new or a changed option the part lacks it, so the developer writes it by hand: `deferrable` of a unique constraint, `nulls not distinct`, `include`, `match full`, the columns of `on delete set null`, `no inherit` of a check. For `on delete set default (x)` the part does not get past the build: `Expected "null", but found "default"`. Right, new and changed: the order and the place of the nulls in an index, an operator class, a collation, `using hash`.

A rename beside an option that stays is right, and the definition is compared with the new name. With `nulls not distinct` the test rows of `mig make` have two empty values, `duplicate key value violates unique constraint "k"`, so a rename of such a column is red, and of its table too.

One thing came along that was not meant, I think: [[2027-01-01-storage-setting-of-an-index-makes-the-proof-red]].

**Tried again on eab04e0 (M7.41-AC-04), 2027-01-01:** right, but for one word. `tests/field/make/options.mjs`, 102 plays: 91 right, 11 red, none proven and wrong. `mig make` now writes `deferrable` of a unique constraint, `include`, `match full`, the columns of `set null` and `set default`, `nulls not distinct` and `no inherit` itself, new, changed and beside a rename. The circle with `nulls not distinct` is gone.

The 11 red ones: six are a rename beside `nulls not distinct`, where both test rows of `mig make` have the same empty value (`duplicate key value violates unique constraint "k"`), as on 136975e. Four are a new foreign key whose made-up rows point to nothing. One is new as a finding of its own, [[2027-01-01-on-delete-set-default-is-written-and-not-read]].
