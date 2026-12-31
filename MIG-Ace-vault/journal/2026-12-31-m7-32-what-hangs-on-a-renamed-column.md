---
type: journal
date: 2026-12-31
---

# M7.32 A rename in two phases keeps what hangs on the column

By the coder. Spec: [M7.32](../specs/m7-32-the-third-test-round-what-breaks-and-what-disturbs.md), AC-17 and AC-18. The note before this one: [A question through the pool of the application](2026-12-31-m7-32-a-question-through-the-pool.md). **AC-17 is built. AC-18 is not built yet.**

## AC-17 The new column gets what the old one has

Seen first on a server: after the phase `start` of a rename, the new column had no right of a role, no statistics target, no option, and the storage and compression of its type. The comment was carried over already.

**What was built** (`renameColumnInPhases` in `migql/generators/postgresql/rename-in-phases.ts`): where the rename adds the new column, it reads from the catalog what the old one has and gives the new one the same, before the first value arrives:

- **the rights on the column, for every role,** also for `public`, each with `with grant option` where the old one has it;
- **the statistics target,** where one is set;
- **the options of the column,** `n_distinct` and `n_distinct_inherited`;
- **the storage and the compression,** where they are not what the type gives.

A column with the new name that the author made by hand is left as it is, as before.

**The options are named, not copied as they are.** The PostgreSQL 14 of this computer keeps one more entry in the same place of the catalog, `pg_attver`, which no person sets and which `alter table … set (…)` does not take. So the rename takes the two options that PostgreSQL documents for a column, and nothing else from there.

**The plain rename builds nothing again.** AC-17 names "the plain rename that builds again". In the code as it is, a rename without phases is the rename of PostgreSQL itself, with a second statement for what the description says, and PostgreSQL keeps everything that hangs on the column. A test holds that, so that a plain rename which builds the column again, should one come, does not lose it without a word.

**The list of cases.** `RENAMED_COLUMN_CASES` in `core/` has six more, one for each thing that hangs on a column (`RENAMED_COLUMN_HANGINGS`), so that a failure names what was lost. A stage gives the old column each of them and says what both columns have; a database that lacks one of them leaves it out.

Tests: `migql/test/server/renamed-column-postgresql.test.ts`, seven more (29 pass); the model of the list in `core/test/renamed-column-cases.test.ts`. Deliberate breaks: `tools/break-series/breaks/m7-32-what-hangs-on-a-column.json`, seven, all noticed.
