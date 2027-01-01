---
type: finding
date: 2026-12-31
commit: 0bb042b (product as of 0bb042b)
spec: T7
severity: loses or damages data
status: in a spec
---

# Two renames of one column, taken in one rolling upgrade, lose what the old version writes, and all is proven

## What I did

A column is renamed twice, each time in a release of its own, both times with the action `column-rename`:

| Release | The column |
|---|---|
| 1.0.0 | `customer.mail` |
| 1.1.0 | `customer.email` |
| 1.2.0 | `customer.address` |

All three have `ha-relevant: true`, and the HA baseline is 1.0.0. A customer goes from 1.0.0 to 1.2.0 at once: `start` of 1.2.0, then the old version writes `mail`, the new one writes `address`, then `finish`.

There is no part of an author in this: no copy, no native SQL, no trigger.

## What I expected, and why

The page *Zero-downtime changes*: "a write to `mail` by version 1.2.0 also arrives in `email`, and the other way round". And 1.2.0 names 1.0.0 as a release from which it can come, with a walk that proves it.

## What I saw

`mig test` says "Proven", also for the walk from 1.0.0. `start` and `finish` end well.

| Row | What was written between the phases | After `finish` |
|---|---|---|
| 1 | the **old** version changes `a` to `b` | **`a`** |
| 11 | the **old** version inserts `b` | **empty** |
| 2 | the new version changes `a` to `b` | `b` |
| 12 | the new version inserts `b` | `b` |

Between the phases the new version already reads the wrong values: `a` and nothing.

**The names decide it.** With `a_mail`, `b_mail`, `c_mail` in this order, all values are there at the end, and it is the old version that does not see what the new one writes. With the order reversed, the values are lost. So a developer who tries it with one set of names may find it right.

| The column | `a_mail > b_mail > c_mail` | `c_mail > b_mail > a_mail` and `mail > email > address` |
|---|---|---|
| may be empty | Proven; the old version reads old values until `finish` | **Proven; the values are lost** |
| is mandatory | not proven: the insert of the new version is refused | not proven: the insert of the old version is refused |

## How often

Every time: PostgreSQL 18 (three times) and 15 (twice). A customer who takes 1.1.0 with `start` and `finish` first is not concerned.

## What I think the cause is

Each rename brings a trigger of its own, `mig_sync_customer_mail` and `mig_sync_customer_email`. PostgreSQL fires the triggers of a table in the order of their names, each of them once. `…_email` comes before `…_mail`:

1. The old version writes `mail`.
2. `mig_sync_customer_email` compares `email` and `address`: nothing has changed yet.
3. `mig_sync_customer_mail` copies `mail` to `email`. Nobody carries it on to `address`.

For a chain, no order is right for both directions: one version writes the first column and the other the last. The columns of a chain need one trigger that carries a value through all of them, or each function has to look at the whole chain.

The proof stops a mandatory column by its structure and has nothing to say about one that may be empty. M7.35-AC-01, a value of the old version that is looked for after `finish`, would find it, if the walk from a release before both renames is among those that get such a row.

**For question 177:** its argument is that only something which keeps both places the same is right, and that the rename does so. That holds for one rename. A construct for a moved column or a changed type would stand in the same place in a chain: a rename in one release and a changed type in the next.

## The scenario as data

`node tests/field/values/both-write.mjs two-renames-mail-email-address two-renames-a-b-c two-renames-c-b-a two-renames-a-b-c-mandatory two-renames-c-b-a-mandatory`, with `POSTGRESQL=15` for another server.
