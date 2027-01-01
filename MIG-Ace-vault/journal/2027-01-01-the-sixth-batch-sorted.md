---
type: journal
date: 2027-01-01
---

# The sixth batch, sorted

By the review, at midday of 1 January 2027. In the morning the tester played its four new specs: a year of a Hibernate project (T10), what is new (T11), the manual to the letter (T12) and the editors (T13), and the states and sizes of a project (T5). Fifty-nine findings were unread. The coder had begun to read the findings itself: fifteen small ones it repaired the same day, and thirty-three it sorted into the questions 181 to 189, each with what it would do. Eleven nobody had sorted.

## What the tester's table says

184 changes of entity classes, each played from the two sets of classes to two running applications ([T10 played](../test-findings/t10-played.md)):

| | right | right by hand | by the change itself | finding | no way | not judged |
|---|---|---|---|---|---|---|
| Application stopped | 108 | 39 | 15 | 14 | 1 | 7 |
| Rolling upgrade | 48 | 8 | 23 | 40 | 59 | 6 |

With the application stopped a team can use it, if it reads what `mig make` wrote. With rolling upgrades: for new fields, new sequences and most removals; not for a changed type, which is 51 of the 59 lines without a way and is what M7.36 and M7.37 are decided for; and not for a renamed table, which M7.41-AC-10 to AC-12 open.

## How the review sorted

The coder's recommendations were taken nearly as written. Where the review went another way:

- **Partitions** (181 a, b): not the parent and the bounds in the model now, but a refusal aloud and the entry in the list for after the prototype. Hibernate writes no partitions and the bookshop has none; what must not be is "Proven" for a partition that became a table.
- **A rename with one more change** (182 a): the answer to question 83 stands, a removal is nothing special. What changes is what counts as a candidate of a rename, and a candidate is never dropped without a person's word. The review played it: a column with another name and a longer type is an add, a fill and a drop with "Removed without confirmation".
- **The checksum of an object covers comments and grants** (181 e) without a second form of the rule: MIG-Ace has no release yet.
- **The warning about long locks with measured durations** goes from the pages and to the list for after the prototype; `using` is judged as a change of a type in a rolling upgrade.
- **Question 188**, which was about the review's own criterion: way (b).

Decided by the owner before and used here: one schema (M7.35-AC-15 answers the table that moves to another schema); removals (question 83); the rule of M7.33-AC-01 for the detail of an error.

## The eleven that nobody had sorted

| Finding | Weight | Spec |
|---|---|---|
| A file that is not UTF-8 is read all the same | damages data | M7.40-AC-01 |
| A script that is sent twice takes back that a snippet is complete | breaks an upgrade | M7.40-AC-10 |
| No build warns of a statement that blocks a table, and `using` is a way past the refusal | disturbs | M7.40-AC-13, AC-14; M7.42-AC-06 |
| A dry run does not see a database that is too old | misleads | M7.40-AC-11 |
| Two commands for administrators on *Running migrations* fail | misleads | M7.42-AC-09 |
| *Configuration* describes settings that are not built | stops a developer | M7.42-AC-05 |
| The sample in plain Java stops without rights | stops a developer | M7.42-AC-11 |
| A large baseline ends in the words of a parser | rough | M7.42-AC-14 |
| The masking tells a password that is a word | rough | M7.42-AC-13 |
| Small things of the states of a project | rough | M7.42-AC-15 |
| Small things on the pages | rough | M7.42-AC-06, AC-07 |

## What the owner answered, the same afternoon

- **190, where `mig compile` gets the description from:** not the committed file that the coder and the review recommended. The owner: a committed file of this kind is "a constant source of unneeded merge conflicts", and a copy of the model beside `schema/` is one more thing to keep in step. Built in memory, with a cache in `.migace/state/` under a key of what decides it, and left out of the fingerprint: the script carries every statement of `schema/` for an install, which the review checked on the script of the bookshop (M7.29-AC-04, AC-25).
- **191, the coverage rule:** every optional column is filled in some row and empty in some row (M7.41-AC-15). "I had exactly this in mind."
- **192, a made-up row of a baseline:** the owner moved the question. A baseline that moves makes nothing up; only the first baseline of a project that exists does, and it gets a process for its rows. `mig make` changes no baseline ([M7.43](../specs/m7-43-the-rows-of-a-first-baseline.md)). The review had asked about the repair and not about where the row comes from.

- **194, a later unique constraint at the rows that MIG-Ace made** (the coder's, from a finding of the afternoon): way (a), a generated value differs from row to row. The review had proposed that `mig make` asks whether customers can have two equal rows; the owner: the snippet that makes a column unique takes care of that itself, mostly by a part before it, and the editor can advise other values in the test data (M7.41-AC-16, M8.8-AC-05).

## Two more findings, the same afternoon

Both lose values with "Proven", and both are about a trigger of the application beside a change in two phases: the trigger of a rename fires before a trigger of the application that writes the same column, by the order of their names (M7.40-AC-16); and the trigger that the page of moving columns advises begins after the copy when both are in one release (M7.40-AC-17). In both the proof wrote no value at the moment that matters, and both criteria give it that moment. They are first in the coder's order.

## A rule for the two agents

The coder repairing small findings at once, and sorting the others with a recommendation, saved a day. Two things make it safe: a finding that the coder repairs gets `status: corrected` from the coder in the same commit, so that the tester plays it again; and whatever is no small repair still goes through a question, as it did. `CLAUDE.md` still says that the coder ignores the folder of the findings; that sentence is the owner's to change.
