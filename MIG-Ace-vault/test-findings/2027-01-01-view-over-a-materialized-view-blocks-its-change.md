---
type: finding
date: 2027-01-01
commit: 90394fb (product as of b8e28a2)
spec: T14, tricky shapes around the materialized views of Mastodon
severity: stops a developer
status: corrected
---

# A plain view over a materialized view blocks every change of it, and no part may take the view away

## What I did

```sql
create materialized view low as select id, title from book;
create view mid as select id, title from low;
```

In the next release `low` gets a column, or `book.title` gets longer, or both views go.

## What I expected, and why

*Views, functions and triggers*: "What is built on the view goes just before the view is replaced, and what your schema folder has is created again right behind it." And for a part: "MIG-Ace drops it before the part and creates it again at the end of the run". Two materialized views on one another are right since b8e28a2, so are three, and a diamond.

## What I saw

| The change | |
|---|---|
| `low` changes | `ERROR: cannot drop materialized view low because other objects depend on it` |
| the type of the column below changes | the same |
| `low` and `mid` both go | the same |
| `mid` goes, `low` changes | the same |
| a function that reads `low` instead of the view | proven |

`mig make` writes `drop materialized view low`, and nobody takes `mid` away before it. By hand:

- `drop view mid` is refused: "Views, functions, procedures and triggers belong in schema/".
- `drop materialized view low cascade` is refused, with the sentence "Leave cascade out: **a run drops the views of schema/ that block a change** and creates them again." That is what it does not do here.

I found no way that goes through.

## How often

Every time, PostgreSQL 18.

## What I think the cause is

The run looks for the views that block a part at `alter table` and `drop table`, and not at `drop materialized view`.

## The scenario as data

`node tests/field/make/hanging-views.mjs 'a view over materialized'`

**Tried again on d1fccef, 2027-01-02:** right. The plain view goes before the materialized one below it changes, and comes back at the end; an upgraded database is as a new one.
