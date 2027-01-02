---
type: finding
date: 2027-01-02
commit: 946cc20b (product as of 270fec6e)
spec: T10 (renames)
severity: rough
status: in a spec
---

# A `serial` column gets another name in a rolling upgrade: `mig make` also renames the sequence, and the proof refuses it in both phases

## What I did

`orders.number bigserial not null` becomes `order_number bigserial not null`, in a project with `ha.enabled`. In PostgreSQL the sequence has its name from the column, so `schema/` now has `orders_order_number_seq` in place of `orders_number_seq`. `mig make --batch`, both decisions confirmed.

## What I saw

`mig make` writes `alter sequence orders_number_seq rename to orders_order_number_seq` and the `column-rename`. `mig test`:

| The rename of the sequence | |
|---|---|
| in `start`, as `mig make` writes it | red: "an application of the release 1.0.0 no longer works after this part" |
| with `phase: finish` | red: "schema/ does not fit the database after the phase start … sequence-gone, sequence orders_order_number_seq" |

Both are right by the rules of a rolling upgrade: a version may ask the sequence by its name, as Hibernate does. But no part that the developer can write gets there, and nothing says what does.

## The way out

`schema/` keeps the name of the sequence, written out. Proven:

```sql
create sequence orders_number_seq;
create table orders (…, order_number bigint not null default nextval('orders_number_seq'));
```

## What I expected, and why

With rolling upgrades on, the `todo` of `mig make` says it: "in a rolling upgrade a sequence cannot change its name; keep the old name in schema/". It knows the setting already for the `todo` of a move.

## How often

Every time. Without rolling upgrades the same snippet is proven and right.

## Beside it, and all right

Twelve plays on PostgreSQL 18: `serial`, `serial` with a unique rule, a sequence of its own, one owned by the column, and two identities, each with and without rolling upgrades. Wherever the run went, also past a red proof, no number came twice, no row was without one, and the numbers went on behind the last one, with writes between the phases too. An identity in a rolling upgrade is refused with a clear message.

## The scenario as data

`MIG= RUNNER= node tests/field/values/numbers-of-a-renamed-column.mjs`
