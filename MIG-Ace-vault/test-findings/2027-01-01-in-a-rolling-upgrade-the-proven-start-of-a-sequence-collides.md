---
type: finding
date: 2027-01-01
commit: 92dd9a0
spec: M7.40-AC-15, M7.39-AC-15
severity: disturbs a running application
status: in a spec
---

# A new sequence in a rolling upgrade: the form that `mig test` asks for lets the inserts of both versions collide, and the form that holds is refused

## What I did

A project with rolling upgrades. `author` and `book` take their keys from one sequence, `shop_seq`; the application asks it for a number before each insert, as Hibernate does. In 1.1.0 `book` gets a sequence of its own, `book_seq`. Four forms of the part that sets it, each through `mig test`, and then on PostgreSQL 18: 50 authors and 50 books, `start`, and both versions insert books in turn, 60 each. The older one still takes its numbers from `shop_seq`.

## What I expected, and why

That what is proven can run beside the older version: that is what the walk is for, and since 95d2180 "a walk of a rolling upgrade holds a new sequence against the keys of its release too".

## What I saw

| The part behind `create sequence book_seq`, in `start` | `mig test` | Of 120 inserts between the phases |
|---|---|---|
| `setval('book_seq', max(id)::bigint)`, which `mig make` writes and the message of the proof asks for | **proven** | **60 fail**: `duplicate key value violates unique constraint "book_pkey"` |
| `setval('book_seq', last_value + 1000000) from shop_seq` | **refused**: `would give 1000002 next, and book.id has the key 9223372036854775807` | 0 fail |
| `setval('book_seq', max(id) + 1000000)` | refused: `bigint out of range` | 0 fail |
| `setval('book_seq', least(max(id)::numeric + 1000000, 9223372036854775807)::bigint)` | proven | 0 fail |

The first form puts the new sequence right behind the rows, and that is where the old one goes on too. From then on the two hand out the same numbers, and whoever comes second gets the error. It hits both versions, in the middle of the working day, and goes on until `finish`, or until somebody finds the sequence.

The second form was proven until this check came: it is the one of T10 and of [[2026-12-31-new-sequence-starts-at-one-for-old-rows]], where I had written it down as the way for rolling upgrades. A developer who knows the matter is now led from the right form to the wrong one, by a message that names the statement.

## How often

Every time. In the play the collisions began with the first inserts, because the sequence of 1.0.0 and the highest key were at the same place, which is the ordinary case. **With Hibernate it is the same.** `key-table-to-sequence` of T10, as `mig make` writes it, is proven. Then 144 saves of the new version failed beside the older one, 61 during `finish`, and 36 after `finish`, when the older version was gone: the new sequence still had to climb over the numbers that the older one had used.

**With the fourth form all five lines of T10 that get a new sequence are right in a rolling upgrade,** 35,044 values: from an identity, from a table of numbers, a renamed one, one for each entity, and one for two entities. It is the only line that had to be changed in three of them; a renamed sequence has to be a new one and a drop in `finish` besides.

## What I think the cause is

The check asks "is the sequence behind the rows that are there". Between the phases rows keep coming from the older version's sequence, so the question is "does it stay away from the numbers that are still to come". And the made-up key 9223372036854775807 leaves no place above it, so that each form with a distance fails at a row that no installation has.

In a project with rolling upgrades `mig make` and the message could give the fourth form, or the check could leave out the made-up highest key and ask for the distance.

## The scenario as data

`MIG= RUNNER= node tests/field/stories/own-numbers.mjs`. What the check does without rolling upgrades: [[2027-01-01-proof-refuses-a-sequence-that-keeps-its-position]].
