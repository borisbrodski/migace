---
type: finding
date: 2027-01-01
commit: 22c694d
spec: T10, pairs of changes
severity: stops a developer
status: in a spec
---

# A rename and one more change at the same column, in a project with rolling upgrades: five snippets of `mig make` are refused, though each has a form that is proven

## What I did

A column gets another name, and in the same commit something that stands on it changes. `ha.enabled: true`, `mig make`, yes to every `todo`, `mig test`.

## What I expected, and why

Either a snippet that is proven, or a message that says what to write. Each of these changes can be made while the older version runs, as the last column shows.

## What I saw

| The change beside the rename | `mig test` says | A form that is proven |
|---|---|---|
| The foreign key gets `on delete cascade` | `unexpected  foreign key orders.mig_n_8fa14cdd_f` after `finish` | drop and add of the key with `phase: finish` |
| The new column gets a default | `orders-rename-column-status carries the values of this column to orders.state, and the upgrade drops the column` | the default in the `add column` of `new-column`, or `phase: finish` for the part that sets it |
| Two columns get other names, and one check has both | `constraint "mig_n_4a8a08f0_c" for relation "orders" already exists`; the check stands in `new-column` of both renames | the check in neither, added with `phase: finish` |
| The check goes | `schema/ does not fit the database after the phase start` | its drop as the first part, and the check not in `new-column`. The drop with `phase: finish` is refused too |
| The check gets another text, such as an enum with a constant more | on 22c694d: `column "state" does not exist`. On ca5d9bf, where [the order is repaired](2027-01-01-changed-check-comes-before-the-rename-of-its-column.md): `an application of the release 1.0.0 no longer works after this part`; and with `phase: finish` at the new check: `The table orders still has the check constraint mig_n_403d84fc_orders_status_check, which schema/ does not have` | the old one dropped as the first part, the new one added with `phase: finish` |

The first and the third name a constraint `mig_n_…` that nobody wrote. I needed twelve tries for the five forms, and I know the tool.

## How often

Every time. PostgreSQL 18 in the proof. The forms in the last column were proven by `mig test`; I have not taken them to a server under load.

Not in this list, because the page says it or it is known: a new check, a new unique constraint and a mandatory rule need `phase: finish`; a changed view needs a new name; a renamed table; [a foreign key with another name](2026-12-31-renamed-reference-stops-at-the-name-of-its-key.md).

## What I think the cause is

`mig make` writes the parts beside the rename as it does without rolling upgrades. But between the phases there are two columns, and what stands on the new one has a name of MIG-Ace until `finish`. A part of the phase `start` that drops or changes it under its own name meets only the old one.

If `mig make` does not write the forms of the last column itself, the page on the rename could have this table.

## The scenario as data

`MIG=<mig.mjs> HA_ON=1 node tests/field/make/on-renamed.mjs` for what `mig make` writes, `MIG=<mig.mjs> node tests/field/make/on-renamed-ways.mjs` for the forms, both those that are refused and those that are proven.
