---
type: finding
date: 2026-12-31
commit: 988cb0f (product as of d8131a7)
spec: M7.28
severity: loses or damages data
status: corrected
---

# With rolling upgrades, the copy that `mig make` proposes loses what the old version writes between the phases, and all is proven

## What I did

The bookshop with `ha.enabled`. In `schema/`, `orders.ship_by` moves to a table of its own, `shipment`, as on the page *Moving columns to another table*. Then `mig make split`, and the statement of its `todo` before the drop, word for word:

```yaml
- orders-copy-ship-by:
    do: insert into shipment (order_id, ship_by) select id, ship_by from orders
- orders-drop-column-ship-by:
    do: alter table orders drop column ship_by
```

`mig test`, release 9.2.0. On the server: 9.1.0 with 300 orders; `start`; then what the version before does while both run, an update of the day of 100 orders and 50 new orders with a day; `finish`.

## What I expected, and why

That one of the two stops me, or says a word. `mig make` knows that the project has rolling upgrades, and its `todo` is the text that a developer follows. `mig test` plays the rolling upgrade.

The page knows it: "In a project with rolling upgrades a move is more than a copy: between the two phases the older version still writes the old column […]. Take it in two releases". It is one paragraph between the split and the join, and nothing on the way of `mig make` leads there.

## What I saw

The `todo` is the same as in a project without phases: "A part before this one can copy them, such as […]. Then take this todo away". Then:

```text
$ mig test                 Proven with 1 baseline and 3 walks of rolling upgrades.
$ migace-runner start      Done: 5 steps ran.
$ migace-runner finish     The database is marked as finished at this release
$ migace-runner check      The schema of the connection is up to date
```

| Orders | Their day afterwards |
|---|---|
| 200 that the old version did not touch | right |
| **100 that the old version changed after `start`** | **the day from before the change** |
| **50 that the old version wrote after `start`** | **none** |

The copy ran in `start`. The old version went on writing `orders.ship_by`, as it must. `finish` dropped the column with its values. No line of any command names the 150.

Nobody sees it at the upgrade, and later the column is gone.

## How often

Every time: 3 of 3, on PostgreSQL 18 (twice) and 15. How many values it takes depends on how long the two versions run together.

## What I think the cause is

`withMoves` and `copyProposal` in `cli/src/make/moves.ts` do not ask whether the project has phases. And the walk of the proof writes rows for the versions, but no row of the **old** version between `start` and `finish` whose value it looks for afterwards, so it cannot see that one is lost.

The first is quick: with `ha.enabled` the `todo` says what the page says, and names it.

The second would find more than this case. Every part of `start` that reads a column which `finish` drops has the same hole, also one that somebody writes by hand.

**A way in one release** passes the proof and brings all 350 days: the copy once more, in `finish`, before a drop in `finish`:

```yaml
- orders-copy-ship-by-again:
    phase: finish
    native:
      postgresql: |
        insert into shipment (order_id, ship_by) select id, ship_by from orders
        on conflict (order_id) do update set ship_by = excluded.ship_by where shipment.ship_by is distinct from excluded.ship_by
```

It is right only while the new version does not change the day of an order that was there before: the second copy would write the old day over it. So the two releases of the page are the rule.

**Played later the same day,** with both versions writing (`tests/field/values/both-write.mjs`, product as of 0bb042b, PostgreSQL 18 and 15): the second copy loses more than I wrote above. A day that the new version changed goes back to the old one, **and an order that the new version wrote itself loses its day**, because its old column is empty. Both are "Proven". All values are right when the new version writes both places until `finish`, so that the old column stays the one that counts.

**Two releases need the second copy too.** What the version before the first of them writes between its phases stands in the old column alone. This holds for the way that M7.34-AC-11 is to print for a changed type, "a column of the new type, filled, and the old one dropped in a later release". I played it with `orders.ship_by` as a new column `ship_at` of the type `timestamp`: 9.2.0 adds and fills it, 9.3.0 drops the old one. Both releases are proven, with three and four walks, and of 350 orders 100 have the day of before and 50 have none. With the fill once more in `finish` of 9.2.0 all 350 are right.

**The join loses in the same way** (case `join`). With the `update` that the page and the `todo` propose, and `drop table` in `finish`, the old version changes a day, adds a shipment and deletes one: none of the three arrives, and the deleted day is there again. Proven, on PostgreSQL 18 and 15.

## The scenario as data

`tests/field/make/split-in-phases.sh <folder of tests/field/conditions/build.sh>`; with `AGAIN=yes` the second copy. The changed type: `tests/field/make/type-in-two-releases.sh`, with the same arguments.

**Tried again on 1be5f25, 2027-01-01:** corrected. The copy once in `start`: the walk fails and names the column, the part and the two kinds of values that did not arrive. The way of the page, once more in `finish`: proven. The `todo` says it too. No copy at all, the drop in `finish`: proven, as the page says for a column that may go.
