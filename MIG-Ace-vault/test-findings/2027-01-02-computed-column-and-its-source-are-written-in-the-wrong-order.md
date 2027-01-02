---
type: finding
date: 2027-01-02
commit: 752000f1 (product as of eb9c6269)
spec: T9 (an idea of my own)
severity: rough
status: in a spec
---

# A computed column and the column that it is made of: `mig make` writes the removal in the wrong order, and a wider type without the computed one

## What I did

```sql
create table book (
  id bigint primary key,
  price integer,
  twice bigint generated always as (price * 2) stored,
  title varchar(40)
);
```

In the next release `price` and `twice` both go. Or `price` becomes a `bigint` and `twice` stays. `mig make --batch`.

## What I saw

| Change | `mig make` writes | Its check |
|---|---|---|
| both go | `drop column price`, then `drop column twice` | "cannot drop column price of table book because other objects depend on it" |
| `price` gets wider | `alter column price type bigint`, nothing else | "cannot alter type of a column used by a generated column" |

The same for `stored` and `virtual`, and with rolling upgrades. `mig make` sees it itself and says "The new snippets fail on the baseline. Correct them", with code 1. Nothing is proven and wrong.

## What I expected, and why

For the removal the right order; it is the same two lines. For the wider type a `todo`, as there is for a computed column whose expression changes: "remove the column and add it again". The message of PostgreSQL names neither the computed column nor the way.

## How often

The wider type every time; the removal where the source stands before the computed column, which is the usual order. A check over two columns, a partial index, an index on an expression and a reference of another table on the same column go right, for all three changes in a project without rolling upgrades.

## The way out

By hand, both proven and right on a server with a row in a project without rolling upgrades: `drop column twice` before `drop column price`; and `drop column twice`, the wider type, and `twice` added again in a native part. With rolling upgrades the removal goes too. The wider type does not go there in this form.

## What I think the cause is

The order of the parts that remove columns is the one in which the columns stand in the table, and does not ask what the expression of a computed column reads. Where `twice` stands before `price` in the table, the removal is right, with code 0; the names play no part (tried with `twice` and `doubled`).

## The scenario as data

`MIG= RUNNER= node tests/field/make/source-of-a-computed-column.mjs`, and `ONLY='computed|a check|partial|expression|reference'` with `tests/field/make/what-hangs-on-the-column.mjs`.
