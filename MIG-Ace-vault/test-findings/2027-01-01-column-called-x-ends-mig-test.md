---
type: finding
date: 2027-01-01
commit: 1be5f25
spec: T10
severity: stops a developer
status: corrected
---

# `mig test` ends with an error of MIG-Ace itself when a table with a column `x` loses or renames a column

## What I did

A project with rolling upgrades and one table, `create table customer (id bigint primary key, x int, mail varchar(50))`. The next release renames `mail` to `email`, or drops `x`, or renames `x`.

## What I expected, and why

"Proven", as with every other name that I tried. A column `x` stands in each table that has a position: `x`, `y`.

## What I saw

```text
ha 1.0.0   test data up to 1.0.0: no rows                   ok
mig test: an error of MIG-Ace itself. Please report it.
error: cannot call jsonb_each_text on a non-object
```

## How often

Always, for a column with the name `x`.

| The change | Result |
|---|---|
| `x` renamed to `y`, `w` renamed to `x` | error |
| `x` stays, another column of the table is renamed | error |
| `x` dropped | error |
| `x` added; `x` and `y` stay and a column comes | proven |
| columns named a, b, c, j, k, n, o, q, r, s, t, v, y, z, code, value renamed | proven |

`p` has an error of its own, see [[2027-01-01-rename-of-a-column-that-ends-in-p-ends-mig-test]].

Without rolling upgrades it is proven.

## What I think the cause is

A statement of the walk, which looks where the values of the older version went, calls the row `x` and then says `to_jsonb(x)`. Where the table has a column `x`, PostgreSQL takes the column. `to_jsonb(x.*)`, or an alias that no column has, would be right.

## The scenario as data

```sql
-- 1.0.0
create table customer (id bigint primary key, x int, mail varchar(50));
-- 1.1.0
create table customer (id bigint primary key, x int, email varchar(50));
```

**Tried again on 5031f46, 2027-01-01:** right, with the application stopped and rolling. Also with columns called `cap`, `o`, `n`, `c` and `t` in one table.
