---
type: finding
date: 2026-12-31
commit: dde6d62 (product as of d8131a7)
spec: M7.28
severity: breaks an upgrade
status: corrected
---

# A part that its condition left out is asked again by every release, also when the column of the condition is gone

## What I did

Three releases of a small bookshop:

1. 1.1.0 has a repair that few installations need: `when: exists (select 1 from book where stock < 0)`.
2. 1.2.0 drops the column `book.stock`.
3. 1.3.0 adds a column `isbn`, which has nothing to do with either.

One database takes every release. Another goes from 1.0.0 to 1.3.0 at once. On both the condition is not true, as on nearly every installation.

## What I expected, and why

Both end at 1.3.0. The condition has the form of the example on the page *Conditions*, "The data": `when: exists (select 1 from orders where ship_by is null)`. And *Moving columns to another table* drops that very column, `orders.ship_by`.

## What I saw

| Database | 1.1.0 | 1.2.0 | 1.3.0 |
|---|---|---|---|
| takes every release | part left out | done | **`ERROR: 20270101-0900-repair, part repair: column "stock" does not exist`** |
| goes from 1.0.0 to 1.3.0 | | | done |

**The customer who follows every release is stopped, and by each release from then on.** Nothing is damaged: the part stands before those of the new release, so the run stops before it changes anything.

**With rolling upgrades it costs a downtime.** `start` of 1.3.0 stops with the same error. A repaired release cannot go on by phases then: its `start` is refused with "The upgrade of this database to another release failed and was not repaired", which is as designed, and it takes a full run with the application stopped.

The page says why: "**The next release decides again.** […] it asks every condition of a part that has not run." At 1.2.0 the question comes before the drop and has an answer. At 1.3.0 the column is gone, and the question is an error of PostgreSQL. The database that jumps asks once, before the drop.

**`mig test` sees it,** from 1.2.0 on, in the second run of the proof:

```text
1.0.0      run again: did something                         FAILED
  ✗ the second run did something; a script must be repeatable
    20270101-0900-repair, part repair: column "stock" does not exist
Not proven: 1 of 1 baseline failed.
```

So who proves is warned. The words point at another mistake, though: nothing "did something". And the old snippet is released, so the first thought, to change it, is what the guard forbids.

| What I tried on the old part | Result |
|---|---|
| `when: column book.stock exists and exists (select 1 from book where stock < 0)`, with `changed` | the same error: PostgreSQL reads the whole condition before it answers the first half |
| `retired: The column stock goes with 1.2.0.` | **works:** proven, and the database that was stuck goes on |

`retired` is the way out, and no message and no page connects the two. It has a price: a database that comes from 1.0.0 with a stock below zero does not get the repair any more. Here that does not matter, because the column goes. It would, where the repair moves the value first.

## How often

Every time: PostgreSQL 15 and 18, twice each, and once with phases on 18.

## What I think the cause is

`migace_first_untrue` in the script sends the condition as it stands. The questions of MigQL ("a question about a table or a column that does not exist is false") answer in such a case; a condition with `select` does not. It could: an undefined column or table (`42703`, `42P01`) in a condition of a part that an **earlier** release left out means that a later release has taken the thing away, and the part stays left out. For a part that no run has decided yet it must stay an error, or a typing mistake would never be seen.

Until then, the message of the proof could name the part, the release that dropped the column, and `retired`.

## The scenario as data

`tests/field/conditions/column-gone.sh [version of PostgreSQL]`; with `HA=yes` by `start` and `finish`.

**Tried again on 46cdf25, 2027-01-01:** right. `conditions/column-gone.sh`, with and without rolling upgrades: the release after the one that drops the column goes through on both databases, and the retired part is proven.
