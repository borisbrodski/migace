---
type: finding
date: 2026-12-29
commit: 300cd0b
spec: T2
severity: breaks an upgrade
status: in a spec
---

# The trigger refresh_order_total() sums integers and overflows on the largest prices

**What I did.** Play 3 of T2 on the grown variant of the ground. The release 1.4.0 has a part that
writes `order_item.price_cents` for the items that exist, from the price of the book each item
names. On a database the ground itself seeded, that part failed:

```
ERROR:  20261229-1809-fill-order-item-price, part fill-price-cents: integer out of range
```

The same part ran on the small variant of the same seed and passed, which is what made the number
worth checking rather than guessing at.

**What I expected and why.** `order_item.price_cents` is `integer` and `book.price_cents` is
`integer`, so writing one into the other cannot overflow. The ground's own seed knows this: the
recompute it runs at the end of loading casts, `sum(quantity::bigint * price_cents)` (seed.mjs, the
comment says "The sum is cast to bigint: quantity * price_cents would overflow integer on the
largest prices").

**What I saw.** The trigger `trg_order_item_total` on `order_item` fires `refresh_order_total()`
after every insert, update and delete, and that function sums without a cast. It is not the tester's
function: it comes from `examples/bookshop/schema/120-functions.sql`, so the overflow is in the
bookshop of the repository and not in the ground:

```sql
set total_cents = (select coalesce(sum(i.quantity * i.price_cents), 0)
                   from order_item i where i.order_id = o.id)
```

`quantity * price_cents` is `integer * integer`, so PostgreSQL evaluates it as `integer`. The seed
puts the largest `int` values into the ground — every 1000th book carries `2147483647` and every
1000th order item copies the price of its book, so one of the items the fill writes names such a
book (`select count(*) from book where price_cents = 2147483647` answers **50** on the grown
variant). One row of the trigger's sum is enough to overflow.

Checked twice, with the trigger turned off and on:

| The update of the part | Result |
|---|---|
| trigger enabled | `integer out of range`, the part stops |
| trigger disabled | succeeds, `select count(*) from order_item where price_cents <= 0` answers **0** |

So the overflow is in the trigger of the bookshop and not in the release. The release's part is right;
it is the schema of the example that cannot hold the rows the release is asked to repair.

**What this is not.** It is not a defect of MIG-Ace. The runner reported the failure plainly, stopped
before the parts that follow, and left the database in a state a second run could continue from —
which is what the part promises. That is the behaviour the test is for.

**What I would change.** Add the cast in `examples/bookshop/schema/120-functions.sql`, the way
seed.mjs already does it: `sum(cast(i.quantity as bigint) * i.price_cents)`. Until then a test that
writes a column of `order_item` for every row cannot pass on the grown variant, and the tester has to
know that before writing a line about a release.

## Tried again

Tried again on 2026-12-30, commit `3e3b4e4`, Node 22.22.2, PostgreSQL 17.12. Fresh
`bookshop_trigger_overflow` on the grown seed (the check dropped before the seed), upgraded with
the rebuilt runner. **Still there:** the part fails with `integer out of range` and stops before
the parts that follow. The part that fails is now `fill-cents` (snippet
`20261230-1636-recompute-order-totals`), the part the rebuilt script uses for the same write;
the overflow is the same — `quantity * price_cents` is evaluated as `integer`.

```text
20261230-1636-recompute-order-totals, part fill-cents: FAILED: integer out of range
Stopped. Nothing after the failed part was run.
ERROR: 20261230-1636-recompute-order-totals, part fill-cents: integer out of range
```

Log: `/workspace/logs/trigger-overflow2.log`.