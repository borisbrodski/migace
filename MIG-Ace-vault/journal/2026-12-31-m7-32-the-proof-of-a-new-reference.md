---
type: journal
date: 2026-12-31
---

# M7.32 The proof of a new reference

By the coder. Spec: [M7.32](../specs/m7-32-the-third-test-round-what-breaks-and-what-disturbs.md), AC-19 to AC-22. The note before this one: [A rename in two phases keeps what hangs on the column](2026-12-31-m7-32-what-hangs-on-a-renamed-column.md). **AC-19 is built. AC-20 to AC-22 are not built yet.** This note grows with them.

## AC-19 A constraint that the older release cannot break is no finding

The rule `new-constraint` of the proof of a rolling upgrade looked at the table and not at the columns. It looks at the columns now (`breaksIt` in `core/src/schema/still-works.ts`).

**"Never written" has one meaning:** every column of the constraint is one that the older release does not have, that may be empty, and that gets no value from the database: no default, no identity, not computed. The rows of the older release have such columns empty. Then:

- **A foreign key passes.**
- **A unique constraint or a unique index passes,** unless it treats empty values as equal (`nulls not distinct`), where the second row of the older release would break it; the finding then says so. A partial unique index and an index on an expression keep the finding: what they compute from is not known in the comparison.
- **A check passes when it holds for a row in which these columns are empty.** Only the database knows the value of an expression, so the proof asks it: `checksToAsk` names the checks that qualify, and `checksThatHoldWhenEmpty` in `databases/postgresql/src/proof.ts` asks, for each, whether the expression is anything but false for a row of empty values, which is how PostgreSQL lets a row in. Where it does not hold, the finding stays, with that reason.

A column with a default keeps the finding, as the spec says. The other side of the comparison, the new version on the database between the phases, is as before.

**Two facts that the model of a schema did not have, and the reader gives now:** the columns that a check names (`CheckConstraint.columns`), and whether a unique constraint or index treats empty values as equal (`nullsNotDistinct`). PostgreSQL knows the second since version 15; the reader asks for it by its name in the row of the catalog, so that an older server gets the same question.

**The scenario of the finding** is a test of the slow stage: a new table, a new column of `book` that may be empty, the foreign key and an index, as four parts of the phase `start`, with test rows for both tables. The walk from the release before passes without an edit.

**What followed from the new fact of a check:** `mig make` compares a check of before with one of after, and a renamed column has another name in the columns of its check. Eleven round trips of `mig make` with a renamed column failed until the rename of the model renamed it there too, in `mig make` and in the comparison of a rolling upgrade.

Tests: nine in `core/test/still-works.test.ts`, one in the reader, two for the question to the database, three in `cli/test/ha-bookshop.slow.test.ts`. Deliberate breaks: `tools/break-series/breaks/m7-32-a-constraint-that-cannot-be-broken.json`, fifteen, all noticed; one needed a test more, a column that the older release has and that may be empty.
