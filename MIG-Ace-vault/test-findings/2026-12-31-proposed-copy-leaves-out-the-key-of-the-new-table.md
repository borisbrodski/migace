---
type: finding
date: 2026-12-31
commit: 71dacf0 (product as of 5874435)
spec: M7.28
severity: rough
status: in a spec
---

# The copy that `mig make` proposes for a split cannot run where the new table has a key of its own

## What I did

A split, as on the page *Moving columns to another table*, but with the table that Hibernate writes for an ordinary entity: with an `id` of its own.

```sql
create table shipment (
  id       bigint not null,
  order_id bigint not null,
  ship_by  date,
  primary key (id),
  constraint uq_shipment_order unique (order_id),
  constraint fk_shipment_order foreign key (order_id) references orders
);
```

`mig make`, and the statement that the `todo` proposes put before the drop, word for word.

## What I expected, and why

A statement that works, or one that shows what is missing. The page says so for the join: where `mig make` cannot know something, "it writes `?` at the place of the columns […], and you fill them in".

## What I saw

```text
A part before this one can copy them, such as "insert into shipment (order_id, ship_by) select id, ship_by from orders".
```

```text
✗ 20261231-1221-shipment, part copy-orders-drop-column-ship-by-1 failed on baseline 1.0.0
ERROR: null value in column "id" of relation "shipment" violates not-null constraint
```

`id` is mandatory, `mig make` has just written the table, and the proposal does not mention it. MigQL has the words for it: `next value for bookshop_seq`. The same with a mandatory column that nobody has a value for, such as `carrier varchar(50) not null`.

**No value is lost:** the build waits at the `todo`, and `mig test` stops at the statement. It costs a round, and the developer has to find the reason.

## How often

Every time, 3 of 3 shapes with such a column. The page shows the one form that works, a table whose key is the key of the old one. The other shapes are in [the table](t9-played.md).

## What I think the cause is

`copyProposal` in `cli/src/make/moves.ts` names the columns of the foreign key and those that move. It does not look for other columns of the new table that are mandatory and have no default.

## The scenario as data

```text
RELEASES=<folder of tests/field/conditions/build.sh>/plain RUNNER=<migace-runner> node tests/field/make/moves.mjs "key of its own" "without a reference" "nobody has"
```
