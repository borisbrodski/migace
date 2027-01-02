---
type: finding
date: 2027-01-01
commit: c8b41bb (product as of 5031f46)
spec: T10, two changes of one column in two releases
severity: stops a developer
status: in a spec
---

# A rolling upgrade over two releases runs the newer `start` before the older `finish`; no page tells it, and each message leads to the other red

## What I did

Two changes of one column in two releases, 1.1.0 and 1.2.0, in a project with rolling upgrades, and 1.0.0 as the HA baseline. So `mig test` makes two walks for 1.2.0: from 1.0.0, which takes both releases at once, and from 1.1.0. All pairs of 13 changes from two starting states, `tests/field/stories/chains.mjs`.

## What I expected, and why

That a change which is right behind 1.1.0 has one right form, and that the page on rolling upgrades says what happens when a database takes two releases at once. *A host whose database is too old* promises that a database "is upgraded in one run, however many releases it jumps over".

## What I saw

**With the application stopped everything is right: 146 chains of 146.** Step by step and in one jump gave the same rows, and the same schema as a new installation.

**In a rolling upgrade the proof is right, and the developer is left alone.** Where 1.1.0 does something in `finish`, and 1.2.0 takes it back or builds on it, the jump runs the parts of `start` of 1.2.0 first, and then the parts of `finish` of 1.1.0:

| 1.1.0 (finish) | 1.2.0 | The part of 1.2.0 in `start` | in `finish` | What is proven |
|---|---|---|---|---|
| mandatory | optional again | **red** from 1.0.0: "A and the finished schema differ" | **red** from 1.1.0: "takes no empty value yet" | the same part twice, in `start` and in `finish` |
| a check | it goes again | **red** from 1.0.0: `constraint "customer_filled" of relation "customer" does not exist` | **red** from 1.1.0: "still has the check constraint" | twice, each with `when: constraint customer.customer_filled exists` |
| a unique constraint | it goes again | **red** from 1.0.0, as above | **red** from 1.1.0, as above | twice, with the condition |
| a column goes | one of the same name comes | **red** from 1.0.0: `column "mail" of relation "customer" already exists` | **red** from 1.1.0: "is not there yet" | I found none but to move the HA baseline |
| mandatory | gets another name | **red** from 1.0.0: `check constraint "mig_sync_customer_mail_set" … is violated by some row` | not allowed | the new column optional, and mandatory by a part of its own in `finish` |

A developer meets the first red and reads that a constraint does not exist which 1.1.0 has added. Nothing says that 1.1.0 adds it *later* in this walk. Moving the part to `finish`, which the messages suggest elsewhere, gives the second red.

**One message names the wrong part.** 1.1.0 renames `mail` to `email`, and 1.2.0 gives `email` a default, in `start`. In the jump an insert of the old version gets the default in place of its value. The proof sees it, and blames the rename that is released and right:

```text
  ✗ customer.mail: 20270102-0900-first, part rename-to-email carries the values of this column to customer.email, and the upgrade drops the column.
    … A part that reads it once in the phase start does not see what they write afterwards.
    Read the column once more in the phase finish, … otherwise a trigger of schema/ has to keep both places the same
```

What helps is `phase: finish` at the part that sets the default. The page knows that "the default moves at finish" for the rename itself.

## How often

Every time. 5 kinds of pairs, and the default behind a rename; each played twice, in `chains.mjs` and by itself.

## What I think the cause is

The order is right: no part of `finish` may run while 1.0.0 still does. What is missing is the sentence. A paragraph on *Zero-downtime changes*, "When a database takes two releases at once", with this order and the form with `when:` in both phases, would do. So would a line in the failed walk: "In this walk the parts of `finish` of 1.1.0 have not run yet: customer-add-customer-filled, …".

`mig make` writes the single part in `start` in all five cases.

The refusal of two renames in one upgrade is the good example: it names the earlier release, the reason and the way out.

## The scenario as data

`MIG=<mig.mjs> node tests/field/stories/jump.mjs`, with `WORDS=1` for the whole messages. All pairs: `WAY=rolling node tests/field/stories/chains.mjs`.
