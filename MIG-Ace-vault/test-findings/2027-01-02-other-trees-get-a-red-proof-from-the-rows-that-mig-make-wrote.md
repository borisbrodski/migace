---
type: finding
date: 2027-01-02
commit: ca0d3a59 (with the correction 270fec6e)
spec: T9, a retry with more around it
severity: misleads
status: in a spec
---

# Four other forms of a tree: the snippet of `mig make` is red at its own test rows, and for an identity the message advises what PostgreSQL refuses

## What I did

Since 270fec6e the first row of a tree with a mandatory `parent_id` may refer to itself, and [that finding](2027-01-02-tree-whose-root-is-its-own-parent-gets-no-baseline.md) is right now. I played nine forms of such a table: `mig baseline --no-llm`, one column more, `mig make --batch`, `mig test`, and, where that was green, a customer on PostgreSQL 18.

## What I saw

| The table `category` | `mig baseline` | The snippet of `mig make` |
|---|---|---|
| one key; a reference to another unique column; two references to itself; another table refers to it; it refers to another table | rows | proven, and right on the server |
| **key of two columns**, `(shop_id, parent_id)` refers to `(shop_id, id)` | no row: "null value in column "shop_id"" | **red**, the same words |
| **`id uuid default gen_random_uuid()`** | no row, "the database gives the value of id only when the row is there" | **red**, the same words |
| **`id` as an identity**, `always` or `by default` | the same | **red** for `always`; `by default` I played only with the way below |
| **`parent_id` is unique too** | one row | **red**: "duplicate key value violates unique constraint" |

(The ninth, a check that forbids a row to be its own parent, can have no first row in PostgreSQL either.)

The baseline itself is written in every case, and names the table. That is good, and what the earlier finding asked for.

**The message for an identity leads nowhere.** "Give id a value in the entry, under "row:"". With `generated always` PostgreSQL refuses it: "cannot insert a non-DEFAULT value into column "id"", with `--rows` and in the snippet.

## The ways that go

| Form | Way |
|---|---|
| key of two columns | `mig baseline --rows` with `row: { shop_id: 1, id: 1, parent_id: 1 }`; then the snippet is proven as `mig make` wrote it |
| uuid, identity `by default` | the same, with a value for `id` and the same for `parent_id` |
| identity `always` | **`row: { parent_id: 1 }` without `id`**: the first number is 1. With `--rows`, or in the first test row of the snippet |
| unique `parent_id` | `row: { id: 7, parent_id: 7 }` under `fill: all` |

## What I expected, and why

- For an identity: "give parent_id the number that the database gives next, such as 1", which goes for both kinds.
- For the key of two columns: the same first row as for a key of one. `shop_id` is a plain number, and the generator leaves it empty because it is part of the reference.
- For a value that the database gives by a default (`gen_random_uuid()`), the generator may give one itself.

## How often

Every time. An `id` that the database gives is the ordinary key of today; a mandatory reference to itself is the rarer half.

## The scenario as data

`MIG= RUNNER= node tests/field/make/trees-of-other-forms.mjs`
