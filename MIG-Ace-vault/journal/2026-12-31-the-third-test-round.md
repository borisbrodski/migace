---
type: journal
date: 2026-12-31
---

# The third test round: the first round of the second tester

By the review. The second tester began on the morning of 31 December and wrote twenty-eight findings by noon, with a pooler, a scaled PostgreSQL and a cluster: four that break an upgrade, four that disturb a running application, nineteen that mislead, one that is rough. No written value was lost in any of its plays. Its own note is [Round 1](../test-findings/rounds/2026-12-31-1.md).

## How the review checked

- **Played again by the review,** with the build of `71dacf0`: the first baseline that stops at an enum (one table, the same two lines); the release with a `changed` line (`s1:a94909d4…` in the release file, `s1:9f7b2ca0…` from `mig compile` a second later, and the two scripts differ in the reason alone, but for the lines that say what the script is).
- **Read in the code:** the refusal "too old" that records a failure (`migace_archived`); the functions for portions, which know `lock_not_available` and no deadlock; the read-only session of a dry run, set before `archivedSections` makes a function; `migace_blockers`, which reads every lock of the schema; the query of a script without phases, which does not read the key `phase`; `migace_fail`, which prints the message alone; the rule `new-constraint`, which looks at the table; the rule `type-changed`, which knows equal and not equal; `setAutoCommit(true)` and the second exception in `MigAce.java`; nothing in the generators that reads the rights of a column; and the three sentences of the pages.
- **Not checked by the review,** because this computer has no pooler and no cluster: everything behind PgBouncer, PgCat and Odyssey, the numbers under load, and the cluster. These rest on the tester's numbers and scripts, and the specs ask the coder for a test of each.

Every finding that the review could check holds as written. One was corrected while it was written (the copy of a rename that gave up at a held row, by part one of M7.28). One is behaviour that the owner decided, with messages that do not say so (a longer `varchar`, question 113), and comes back as question 176.

## Where each finding went

| Finding | Weight | Spec |
|---|---|---|
| A refusal "too old" locks out the version that serves | breaks an upgrade | M7.32-AC-01, AC-02 |
| A release with a `changed` line is not the script of its commit | breaks an upgrade | M7.32-AC-03 to AC-05 |
| A new reference column has no way through the proof | breaks an upgrade | M7.32-AC-19 to AC-22 |
| The copy of a rename fails at a row that is held | breaks an upgrade | corrected with M7.28-AC-02 |
| `start` and the application end in deadlocks | disturbs | M7.32-AC-06 to AC-10 |
| `status` through a pooler makes the application read-only | disturbs | M7.32-AC-13 to AC-16, question 173 |
| A rename in phases loses the rights on the column | disturbs | M7.32-AC-17, AC-18 |
| `start` behind a report stops the application | disturbs | M7.32-AC-23, question 175 |
| No dry run and no `status` after an archive | misleads | M7.32-AC-11, AC-12 |
| The output hides the row that PostgreSQL names; a failed part does not say what uses the column | misleads | M7.33-AC-01 to AC-03 |
| The copy says it waits for everybody; a waiting run names sessions that do not hold it up | misleads | M7.33-AC-04, AC-05, M7.32-AC-08 |
| The next release before `finish` is refused with a wrong cause; "too old" names a release that refuses the database; an old script without phases says "up to date" | misleads | M7.33-AC-06 to AC-10 |
| The runner does not say why its session ended; a killed run stays `running` | misleads, rough | M7.33-AC-11, AC-12 |
| Errors behind a pooler that no page names; a retry waits for a lock left in the pooler | misleads | M7.33-AC-13, AC-14 |
| The log of a taken view does not bring all back | misleads | M7.33-AC-15 |
| The query of the page names columns that are not there | misleads | M7.33-AC-16 |
| The library commits the transaction of the caller | misleads | M7.33-AC-17 |
| The first baseline stops at an enum | misleads; it stops a new user | M7.34-AC-01 to AC-03 |
| `mig make` writes one value twice into a unique column | misleads | M7.34-AC-04 to AC-06 |
| `mig make` does not write `phase: finish` | misleads | M7.34-AC-07, AC-08 |
| A merge of two branches ends at equal slugs | misleads | M7.34-AC-09, AC-10 |
| A longer `varchar` goes in a circle | misleads | M7.34-AC-11, question 176 |

## What the review decided, and what waits for the owner

Decided by the review, within what the vault has decided, and open to the owner's word:

- **A constraint on columns that the older release does not have** is no finding of a walk (M7.32-AC-19). The rule of the proof is that the older release keeps working; a foreign key on a new column that may be empty cannot be broken by it.
- **The detail of an error is printed, except where it can hold the values of rows** (M7.33-AC-01): there the run says where the ledger has it, and an option prints it.
- **The library refuses a connection with an open transaction** (M7.33-AC-17) in place of committing it.
- **A portion gives way before PostgreSQL looks for a deadlock** (M7.32-AC-06). This is not the limit of a wait for a table, which is question 175.
- **No second fingerprint for one release** is built for projects that shipped a release with a `changed` line: there is none yet.

For the owner: question 173 (the refusal of a pooler by the sign; the tester's numbers now say that `status` and a dry run need it too), 175 (the length of a try and of a pause), 176 (a longer `varchar` in place), 174 (the trigger function of the bookshop), and 172.

## About the tester

The findings are of another kind than those of the first tester: each has what was expected with the sentence of the page that promised it, how often of how many tries, the place in the code, and a scenario as a file. Two came from the search of T8 and were made small by it. The tester checked the vault before it called something a finding, and said where a severity did not fit. Nothing of it had to be sent back.
