---
type: finding
date: 2027-01-01
commit: 8cfdb90
spec: M7.40-AC-15, T10
severity: stops a developer
status: in a spec
---

# The new check of sequences refuses three right changes, one of them as `mig make` writes it

## What I did

The lines of T10 about keys once more, with the check of M7.40-AC-15. `key-sequence-own` was proven before and is red now: `Author` and `Book` took their numbers from one sequence `shop_seq` and get one each. Then eleven shapes in SQL alone, `tests/field/make/numbers.mjs`.

## What I expected, and why

*The proof loop*: "A sequence that an upgrade creates, and that feeds the key of a table which had rows before, must start behind those rows." A renamed sequence is not created, and it keeps its position.

## What I saw

| The change | The parts | `mig test` |
|---|---|---|
| `shop_seq` for two tables becomes `author_seq` and `book_seq`; the keys have no default, as Hibernate writes it | as `mig make` writes them: **`alter sequence shop_seq rename to author_seq`**, `create sequence book_seq` and its `setval` | **red**: `the sequence author_seq would give 1 next, and author.id has the key 9223372036854775807 from before the upgrade` |
| the same, where the keys have `default nextval(…)` | as `mig make` writes them | right |
| a key without a default gets a sequence that starts at a million | `create sequence author_seq start with 1000000` by hand | **red**: `would give 1000000 next`, and the same key |
| a new sequence `author_seq` that numbers another column of `author` | by hand | **red**, the same words about `author.id` |
| a sequence under a name that no table has, one downwards, one set to where the shared one is | by hand | right |

The key 9223372036854775807 is a row that the proof made up itself. No sequence that starts at a chosen number is behind it, and no sequence in production is measured by it.

**The way for the first row** is one more part, `setval` behind the rows, as the message says, though the sequence was at the right place. For the second it is the same, if the developer can do without the million. For the third I found no way but another name for the sequence: behind the key 9223372036854775807 it has no number left to give.

## How often

Every time. In T10 one line of 193, `key-sequence-own`; the other lines with sequences hold.

## What I think the cause is

Where no default names the sequence, it is taken for the one of the table by its name, `author_seq` for `author`. A renamed one is then new under that name. The first row could be told from the part that renames it: where the old name fed the same rows, the position is right. And where the baseline itself has the old sequence below its made-up rows, the same is true of the new one, so it says nothing about the upgrade.

## The scenario as data

`MIG=<mig.mjs> node tests/field/make/numbers.mjs`; with Hibernate `WAY=plain node tests/field/first-hour/year.mjs key-sequence-own`, whose `change.json` has the part more by now.
