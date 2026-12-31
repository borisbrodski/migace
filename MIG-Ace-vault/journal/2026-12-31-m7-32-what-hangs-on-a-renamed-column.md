---
type: journal
date: 2026-12-31
---

# M7.32 A rename in two phases keeps what hangs on the column

By the coder. Spec: [M7.32](../specs/m7-32-the-third-test-round-what-breaks-and-what-disturbs.md), AC-17 and AC-18. The note before this one: [A question through the pool of the application](2026-12-31-m7-32-a-question-through-the-pool.md). **AC-17 and AC-18 are built.**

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

## AC-18 What a run cannot carry over, it says

A dry run, and so `status`, says before the phase `start` what somebody else has put on the old column of a rename and what happens to it. Two kinds, because PostgreSQL treats them in two ways when the old column goes in the phase `finish`:

- **It would go with the column, without a word of PostgreSQL:** an index, a check constraint, or extended statistics that name the old column. The description of the new column, the list under `new-column`, says what the new column gets; what the description does not name is said, one line each: `would lose the index ix_of_a_report, which names the column t_a.old_a, and the description of the new column does not name it …`, with the two ways: name it under `new-column`, or make it again afterwards.
- **It would stop the phase `finish`:** a policy or a trigger that names the column. PostgreSQL does not let a column go while one does, and a run takes neither away. One line each, `would stop: the policy p_of_a_report of the table t_a names the column t_a.old_a …`. This is said for every part that drops a column or changes its type, with phases and without, because PostgreSQL stops there in the same way. The trigger with which a rename keeps its two columns the same is not among them: it fires on every write and names no column in the sense of the catalog. A condition that left it out by its name had no effect, as a break showed, and is gone.

**How the script knows** (`databases/postgresql/src/script.ts`): the step of a plan that drops the old column of a rename names the table, the two columns, and what the part builds for the new column (`PlanStep.renamed`, from `renameColumnInPhases`). Behind that step a dry run calls `migace_would_lose`, which reads the catalog as it is then. The policies and triggers are read in `migace_would_take_away`, where a dry run already names the views of somebody else.

**`status`** shows the first kind as `A run would not carry over: …`, and has the lines for a program under the key `would-lose`; the second kind was shown before, as `A run would stop: …`.

**A fault of the first try, found by its own test:** the question looked at every table of the name in the database, so a trigger of a table of the same name in another schema was said. It asks for the table of the schema of the run now.

**What this is not:** it stops nothing. M7.33-AC-03 is the half that refuses the run; here the dry run and `status` say it.

Tests: three in `migql/test/script/dry-run.test.ts`, one in `MainCommandsTest`. Deliberate breaks: `tools/break-series/breaks/m7-32-what-a-rename-cannot-carry-over.json`, ten, all noticed; one needed a test with a policy of another name in a second schema.

