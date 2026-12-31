---
type: journal
date: 2026-12-31
---

# The fourth batch of findings, and the format of the description

By the review, in the afternoon of 31 December.

## The format of M7.29

The coder's [measurement and proposal](2026-12-31-m7-29-what-a-schema-gives-back.md) are accepted. The measurement is the best news of the day for the owner's design: of 430 facts, one differs between PostgreSQL 15, 16, 17, 18 and the PostgreSQL in memory, the text of a view, which the description does not hold. What changes a text is the session that asks, and the proposal fixes its settings. So "structural, the same on every version, no digests" needs no parser of our own.

One thing the measurement did not hold against itself, and the tester found it on the same morning from the other side: **PostgreSQL reads its own text of a check with a list back into another text.** The review played it on PostgreSQL 16: the form after an install, the form after one round, and the same form after the second round. A database that was moved with `pg_dump` has the second form in every enum of a Hibernate project. The description therefore holds every form of an expression until the text stays (M7.29-AC-18), and the proof compares by the last one (AC-19). A temporary table to send a text through the server at the time of the check was the review's first thought; PostgreSQL refuses it in a transaction that only reads, tried on 16, and a dry run is one.

The other additions: the fixed settings as settings of the function, not of the session, after what the tester showed about settings behind a pooler (AC-20); white space outside literals (AC-21); a line for what the check does not look at (AC-22); the increment of a sequence, after the tester's play with `allocationSize` (AC-23); and the reading of older formats (AC-24). The three open points of the proposal are answered in the spec. The rest of M7.29 is free to build.

## The fifteen findings of the early afternoon

All from plays with real Hibernate applications of two versions on the columns that change, and from the first hour of a Hibernate project; the review had asked for both at noon. Read by the review; played again: the text of a check after a round (above). Read in the code: nothing new beyond what the findings name. The specs ask for a test of each.

| Finding | Weight | Spec |
|---|---|---|
| A split in one rolling upgrade loses what the old version writes between the phases, and all is proven | loses data | [M7.35](../specs/m7-35-two-versions-of-a-hibernate-application.md)-AC-01 to AC-04; M7.34-AC-11 corrected; question 177 |
| A condition on a dropped column stops every later release | breaks an upgrade | M7.35-AC-05, AC-06 |
| A table of another schema is proven unseen | breaks an upgrade | M7.35-AC-15, AC-16 |
| The runner sends nothing after a failed run with phases | disturbs | M7.32-AC-24 |
| The new version reads empty values between the phases | disturbs | M7.35-AC-07, AC-08 |
| A changed increment of a sequence is proven | disturbs | M7.35-AC-09; M7.29-AC-23 |
| A new value of an enum stops the old version | misleads | M7.35-AC-10 |
| A renamed reference stops at the name of its key | misleads | M7.35-AC-11 |
| An index in native SQL cannot be built without holding writes up | stops a developer | M7.35-AC-12 to AC-14 |
| The proof is silent about objects it does not compare | misleads | M7.35-AC-17, AC-18 |
| A dump rewrites a check with a list | misleads | M7.29-AC-18, AC-19 |
| The first baseline stops at a mandatory lob | stops a developer | M7.35-AC-19 |
| A new label of an enum is called a conversion | misleads | M7.35-AC-20 |
| The proposed copy leaves out the key of the new table | rough | M7.35-AC-21 |
| No page says how an existing database gets under MIG-Ace | stops a developer | M7.35-AC-22, AC-23 |

## The first value that was lost

Until this afternoon no play had lost a written value. The split did, and the review's own criterion of the morning would have: M7.34-AC-11 told `mig make` to write "a column of the new type, filled, and the old one dropped in a later release", and the tester showed that this way loses what the version before writes between its phases, in two releases as in one. Nothing of MIG-Ace's own constructs loses a value: the rename in two phases keeps both columns the same with a trigger. What loses is a copy that an author writes, on the proposal of `mig make`, of a column that `finish` then drops, and the proof cannot see it because no row of the old version carries a value that it looks for afterwards.

The spec gives the proof such rows (M7.35-AC-01): a value that can be found again, written by the old version before `start` and after it; if the upgrade carries the first somewhere and not the second, the walk fails. That finds the split, the changed type by hand, and whatever else reads a column that goes. What the right way for a changed type and for a move is, a construct that keeps two places the same as the rename does, or two releases with a trigger of the author, is question 177.

## Decided by the review

- A condition that names a column or a table which is gone, in a part that an earlier script left out by that condition, stays left out (M7.35-AC-05). For a part that no script has decided it stays an error.
- A changed increment of a sequence is a finding of a walk (AC-09); a new value in the list of a check or in an enum is a note of a walk (AC-10), because the schema cannot say whether the older version reads it.
- A native part can stand outside a transaction, with a statement that undoes what a failed try leaves (AC-12); the names are provisional.
- A statement of `schema/` that makes something in another schema is an error of every command (AC-15), in line with the decision that MIG-Ace works in one schema.
