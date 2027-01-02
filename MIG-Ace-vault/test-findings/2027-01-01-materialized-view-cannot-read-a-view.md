---
type: finding
date: 2027-01-01
commit: 90394fb (product as of b8e28a2)
spec: T14, tricky shapes around the materialized views of Mastodon
severity: stops a developer
status: in a spec
---

# A materialized view that reads a view cannot be installed, and no page says so

## What I did

```sql
create view base as select id, title from book;
create materialized view top as select id from base;
```

`mig baseline`. Then the other way: `base` is there, and `top` comes in the next release.

## What I expected, and why

That it works. A report that is computed once from a view is the ordinary use of a materialized view, and PostgreSQL takes the file as it stands.

## What I saw

| | |
|---|---|
| both in the first baseline | `mig baseline: the install failed: install, part 101.sql: relation "base" does not exist` |
| `top` comes later, as `mig make` writes it | `uses the view base of schema/. Views of schema/ are installed after the snippets, so a snippet cannot use them.` |
| a materialized view becomes a plain one, and another materialized view over it stays | the same |

The first message names a view that stands two lines above in the same file. *Native SQL* says that a native part creates a materialized view, and *Views, functions and triggers* that views come after the snippets; that the two together rule out this case stands nowhere.

The way out is to write the query of the view into the materialized view once more.

## How often

Every time.

## What I think the cause is

Materialized views are made with the tables, plain views behind all snippets. At an install the order of the file would do. For an upgrade it needs a decision; until then a sentence on the page and a message that says what is the matter.

## The scenario as data

`node tests/field/make/hanging-views.mjs 'materialized'`
