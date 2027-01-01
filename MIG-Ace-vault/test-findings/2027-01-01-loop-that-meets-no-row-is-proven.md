---
type: finding
date: 2027-01-01
commit: a3dfa99
spec: T13
severity: misleads
status: in a spec
---

# A `do` block whose loop meets no row is proven, also with a column that does not exist

## What I did

Native SQL with a loop, and a mistake in it: the column is `state`.

```sql
do $$
declare
  one record;
begin
  for one in select id, total from orders where state = 'open' loop
    update orders set stat = 'large' where id = one.id;
  end loop;
end
$$
```

## What I expected, and why

*The proof loop*: "shows that the schema is right and that every statement runs on the test rows." Either the `update` runs, or I hear that it did not.

## What I saw

"Proven with 1 baseline." No test row has the state `open`, so the loop is empty and PL/pgSQL never looks at the `update`. The editor shows nothing either, while a wrong name of a *table* in the head of the loop, which does run, is shown at once and with the right word.

At an installation with an open order the upgrade stops with `column "stat" of relation "orders" does not exist`. With one line of test data it is found: `testdata-before` with a row in the state `open`, and the same `mig test` is red. No message and no page sends anybody there.

## How often

Always when a loop meets no row, and in the same way in an `if` that is not taken.

## What I think the cause is

PL/pgSQL checks a statement when it gets there. MIG-Ace reads the SQL inside a block already, for its colours and for the objects that it uses, so it could check the names of plain statements. Or the walk says it: "part mark: a loop ran for no row; add testdata-before".

## The scenario as data

The block above; `create table orders (id bigint primary key, total integer, state varchar(20))`. In the editor: `tests/field/editors/native.mjs`, "a wrong column inside the do block".

Everything else in 150 lines of native SQL is shown at the right word: wrong columns and tables in a `with` of thirteen steps, syntax errors behind umlauts and typographic quotes, a quote or a `$$` that is not closed, an undeclared variable, `end lop`.
