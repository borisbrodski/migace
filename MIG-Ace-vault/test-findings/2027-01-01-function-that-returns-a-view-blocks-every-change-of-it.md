---
type: finding
date: 2027-01-01
commit: 42e6958 (product as of 5646f38)
spec: T10, found beside the retry of the view that becomes a table
severity: stops a developer
status: corrected
---

# A function that returns the rows of a view, or takes one, blocks every change of that view

## What I did

```sql
create view customer as select id, name from person;
create function named(n text) returns setof customer language sql as $$ select * from customer where name = n $$;
```

In the next release the view changes, goes, or becomes a table, and once the type of `person.name` changes.

## What I expected, and why

*The desired schema*: for views and functions "you only keep their current definition in the schema folder, and you write no snippets for them".

## What I saw

`ERROR: cannot drop view customer because other objects depend on it: function named(text) depends on type customer`

| The change | `returns setof customer` | `loud(c customer)` | a function that only reads the view |
|---|---|---|---|
| the view gets a column at its end | red | red | proven |
| the view loses a column | red | red | proven |
| a column of the table below gets longer | red | red | proven |
| the view and the function go | red | red | proven |
| the view becomes a table | red | red | proven |
| the view becomes a table, the function goes | red | red | proven |

No way out that I tried goes through:

| The way | |
|---|---|
| the function gets `returns table (…)` in the same release | red, the view is dropped before the function is replaced |
| the function gets it in 1.1.0, the view changes in 1.2.0 | red for a customer of 1.0.0, because the views and functions are brought up to date once, at the end |
| the function goes, and comes back a release later | red in the first of the two already |
| a part by hand, `drop function named(text)` | refused: "Views, functions, procedures and triggers belong in schema/" |
| the same as `execute` in a `do` block | refused with the same words |

## How often

Every time, on PostgreSQL 18.

## What I think the cause is

The objects that hang on a view are looked up among the views. A function hangs on the row type of the view, in `pg_depend` through `pg_type`. It would have to go before the view and come back behind it, as a view over the view does.

## The scenario as data

`node tests/field/make/function-of-a-view.mjs`

**Tried again on d1fccef, 2027-01-02:** right. All 18 plays of `function-of-a-view.mjs` are proven, and an upgraded database is as a new one: the view gets a column, loses one, changes a type, becomes a table, or goes, and the function returns its rows, takes one, or only reads it. What the function keeps and what not, its owner above all, is in [[2027-01-02-view-or-function-that-goes-for-a-time-has-another-owner]].
