---
type: journal
date: 2026-12-29
---

# The first test round

By the review. The tester ran with a local model (Qwen) and committed seven findings (`05c7d80`). The owner asked whether the results are useful and whether to go on with that model.

## Each finding, checked

| Finding | Checked how | Result |
|---|---|---|
| `mig baseline` hangs from 453 tables | A script of the review with PGlite 0.5.17 and its tools 0.4.17, Linux x86_64, Node 22 | Confirmed in kind, with another number: 600 tables are dumped in 0.9 s, 650 do not return in 55 s. One table with a dump of 840 KB is fine, so it is the number of objects. |
| `mig baseline` refuses partitioned tables | `test-rows.ts` has no word about partitions | Confirmed by reading; not run. |
| A failed check names no rows | The sentence is on `data-migrations.md`; the script has no such message | Confirmed. |
| "Getting started" skips steps | The four places of the page | Confirmed, each of the four. |
| `npx mig` runs another package | `npm view mig`: version 0.1.3, "MongoDB migration framework" | Confirmed. The most serious one. |
| The `todo` of a rename is not in the manual | `generated-snippets.md` | Confirmed. |
| The sample does not fit the bookshop | `Review.java` has the column `text`, `examples/bookshop` has `review_text` | Confirmed. A mistake of the test specs T1 and T3, which the review wrote. |

Seven of seven hold. None is a misunderstanding of the tool, each is short and exact, and two name the place in the code rightly.

## What the round did not do

- No ground of T1: no grown bookshop, no load, no numbers of a quiet system. One finding says why that could not be done as written.
- No table of what was played, and nothing under `tests/field/`, so the next session cannot see what was tried without a finding.
- Nothing of T2, T3, T4 in depth: no interrupted run, no cluster, no load. Whether this model can hold a long set-up of many steps is not known yet.
- It ran on Node 24, not on the pinned Node. That found nothing wrong, and it should be said in a finding as it was.

## What follows

- The findings are [M7.25](../specs/m7-25-the-first-test-round-and-keywords.md) for the coder.
- The test specs say now: the pinned versions first, the table of what was played after every session, and a session takes one spec.
- T1 and T3 wait for the owner's word about the sample.
