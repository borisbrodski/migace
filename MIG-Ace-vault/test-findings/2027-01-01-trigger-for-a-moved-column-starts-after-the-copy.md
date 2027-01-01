---
type: finding
date: 2027-01-01
commit: 5031f46
spec: T10 and T11, advanced scenarios
severity: loses or damages data
status: in a spec
---

# The trigger that the page advises for a moved column begins after the copy, and what the old version writes in between is lost, proven

## What I did

*Moving columns*, "While the application runs", moves `orders.ship_by` into `shipment` in a rolling upgrade. For a new version that changes a copied value, it says: "Then both places have to be kept the same for the time between the phases, **by a trigger of `schema/` on the old table** that writes each change into the new one, which a later release takes away again."

I followed it: the table and the copy in the phase `start`, the trigger in `schema/`, the drop in `finish`. The release has one more snippet behind it, which fills `stock.pieces`. That snippet waits four seconds for a row that a transaction of the application holds. In this time the old version changes the day of one order and takes a new order.

## What I expected, and why

"Both places are kept the same for the time between the phases": every day that the old version writes is in `shipment` after `finish`. `mig test` was green.

## What I saw

| The way | `mig test` | Written while `start` is at a later part | Written after `start` |
|---|---|---|---|
| the copy and the trigger | **proven** | **lost: the changed day and the new order's day** | right |
| and a second copy in `finish`, `on conflict do nothing` | **proven** | **lost: the changed day** | right |
| and the second copy of the page, `do update` | **proven** | right | the day that the **new** version set is overwritten with the older one, as the page says |
| table and trigger in one release, copy and drop in the next | proven | right | right |

```text
expected after finish   1 12-24, 2 03-03, 4 12-31, 5 02-05
there                   1 01-01, 2 03-03,          5 02-05
```

Nothing tells the host or the developer. So the advice of the page has no right form within one release.

**Two forms that a developer writes first do not work either,** and the page does not say so; here the proof helps in the second case, and in the first by an error about something else:

- `new.ship_by` in the function: after `finish` the trigger is still there ("a later release takes it away") and the column is not. Every insert and update on `orders` then fails: `ERROR: record "new" has no field "ship_by"`. It also carried the older day over the newer one as soon as any other column of the order changed.
- `after insert or update of ship_by`: `schema/` cannot be built, because `orders` has no `ship_by` there.

What works has to ask `to_jsonb(new) ? 'ship_by'` and compare the old with the new value.

## How often

Every time: each of the first three rows at least three times on PostgreSQL 18 and once on 15.

## What I think the cause is

"After the snippets, changed functions are replaced, views and triggers are created" (*Views, functions and triggers*). So the trigger comes at the end of `start`, and the copy stands somewhere before it. How long the gap is depends on all parts that follow: an index on a large table, or a part that waits for a lock.

A right order needs the trigger first and the copy after it. In one release there is no way to write that, since a snippet may not create a trigger. Possible ways out: the page describes the way over two releases, which I played and which is right, in place of "Two releases do not help"; or a part may say that it runs behind the objects of `schema/`.

The proof writes its values of the old version once before `start` and twice after it, and none in between, so it cannot see the gap.

It concerns the thirteen lines of T10 whose rolling upgrade "needs a trigger by hand, as the `todo` says".

## The scenario as data

`tests/field/stories/moved.mjs`, eleven stories; the smallest: `node tests/field/stories/moved.mjs "without the column; the old"`. The gap does not depend on luck: a held row of `stock` keeps `start` at the later part.
