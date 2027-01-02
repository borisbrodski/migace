---
type: journal
date: 2027-01-02
---

# The seventh batch, and the night of the coder

By the review, at noon of 2 January 2027, on the owner's questions: are the findings of the tester real, and was the time of the coder well spent?

## The numbers

Between 14:00 of 1 January and 11:30 of 2 January: 147 commits. The tester wrote 88 findings and played T14, five open source projects. The coder made 51 commits that change the product: 22 of them build criteria of M7.40, M7.41 and M8.8, and 29 repair findings or tests. 28 of the 88 findings were repaired the same night, and 19 commits of the tester report repairs that it tried again, most of them as right. 55 findings were unread at noon.

## Are the findings real

The review read all 55, and three of the heaviest in full. Every one is a defect or a gap that a team or a host meets; none is a matter of taste. The review replayed none of them this time. It checked one in the code: the script sets neither the client encoding nor the date style, which is the cause that the tester names for two of them.

| Kind | Findings | Examples |
|---|---|---|
| Loses data, breaks an upgrade or disturbs an application, with "Proven" | 14 | forced row security: every value of a renamed column gone; `psql` on a server with a German locale: another day, other letters; a trigger away while the application writes |
| Stops a developer at an ordinary change | 20 | a wider key in a rolling upgrade; `updated_at` renamed; a German collation; a tree; a default with a function of the project |
| Misleads, or is rough | 21 | words of a `todo`, a message with the wrong cause, `status` that ends with 0 |

Where they come from says more than the count. Most come from two sources that are new: projects of other people, and servers set up as hosts set them up (another locale, a user that is no superuser, row security, replication, two users). The bookshop and the proof have neither. So this is no sign that the code got worse; it is the first time that somebody looked there.

Seven of the 55 were made by a check that was added the day before: the check for another product (two findings), the check of a new sequence (two), the whole definition of an index, the line `\restrict`, the look for a later trigger. Four of these are criteria that the review wrote. A refusal that is built for one case and not tried on the right ones is the pattern, and M7.44-AC-29 is the answer to it.

## Was the time of the coder well spent

Mostly yes.

- It worked in the order of the review: M7.40 nearly whole, M8.8-AC-01, much of M7.41.
- Its repairs were the ones that stood in the way of real projects: Keycloak, Mastodon and ThingsBoard went through because of them, and the upgrade of each gave the rows that the project's own way gives.
- It kept the workflow alive: sixteen of twenty-one full runs green, each red one repaired by the next push or the one after.

What was not good:

- Three repairs made a new finding: the trigger that goes for a time is away while the application writes; the lines of `pg_dump` are cut out of a text too; the sequence check refuses right changes.
- A finding that the coder repairs does not always get its status, so the tester cannot see what to try again. The review asked for that on 1 January.
- Time went into tests that wait for a clock, at least four repairs.
- Nothing of what is new and large moved: the procedure of M7.29, M7.36, M7.37, M7.43, the editors. With the owner's word of today that is the right choice for now, and it is now the rule: M7.44 first.

## What the review decided

The order of M7.44: the session of a run, a run that stops first, between the phases, proven and not so at a customer, the first contact, and what keeps it right. Partitions stay "said aloud now, built after the prototype". The questions 195 to 204 of the coder go to the owner one at a time; the criteria that wait for one say so.
