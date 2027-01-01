---
type: finding
date: 2027-01-01
commit: 22c694d
spec: T10, pairs of changes
severity: stops a developer
status: corrected
---

# A field with an enum gets another name and the enum a constant: the new check is written before the rename

## What I did

`Orders.status` becomes `Orders.state`, and the enum gets the constant `SENT`. Hibernate 7.4 writes a check for the constants. `mig make`, yes to its one `todo`, `mig test`.

## What I expected, and why

That it is proven. Since M7.40-AC-02 to AC-04 "the rename comes first, and what else changed follows as parts of their own" (*Generated snippets*).

## What I saw

The check comes first:

```text
  - orders-add-orders-state-check        check: (state IN ('NEW', 'PAID', 'SENT'))
  - orders-rename-column-status          column-rename: { table: orders, from: status, to: state }
  - orders-drop-orders-status-check
```

```text
✗ 20270101-1528-orders, part orders-add-orders-state-check failed on baseline 1.0.0
  ERROR: column "state" does not exist
```

With the part moved behind the rename it is a minute's work for somebody who knows the tool. The message names a column that the developer sees in `schema/`.

## How often

Every time a check has another text and a column in it has another name. Of 27 things that can be new on a renamed column, with the application stopped, these three were in the wrong order, and nothing else was: the check with another text, the check with another name and text, the check of two columns with another text. Right are a check, a unique constraint, an index, a computed column, a view, a default and a comment that are new, and indexes and constraints that change.

One more of the 27 was red: a foreign key that is new on the renamed column, where the made-up number of the baseline's test row names no author. That has nothing to do with the order.

## What I think the cause is

For a check that changes, the new one is added before the old one goes, so that the rows are never without a check. That pair seems to be placed before the renames, as if its column were there already.

## The scenario as data

`MIG=<mig.mjs> node tests/field/make/on-renamed.mjs "another text"`, and with Hibernate `WAY=plain node tests/field/first-hour/year.mjs pair-enum-renamed-and-constant-added`.

**Tried again on ca5d9bf, 2027-01-01:** right with the application stopped. All three kinds stand behind the rename now and are proven, and `pair-enum-renamed-and-constant-added` has its 2,583 values without a line by hand. Of the 27 things beside a rename, 26 are proven as `mig make` writes them; the one that is left fails at a made-up row of the baseline and not at the order. A rolling upgrade still needs another form: [[2027-01-01-what-stands-beside-a-rename-is-refused-in-a-rolling-upgrade]].
