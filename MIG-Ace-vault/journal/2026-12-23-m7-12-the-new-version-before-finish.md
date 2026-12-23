---
type: journal
date: 2026-12-23
milestones: [M7.12]
---

# M7.12 The new version before `finish`

The spec [M7.12](../specs/m7-12-the-new-version-before-finish.md) is built. The proof of rolling upgrades looks at the new version too, at the end of the phase `start`, with rows. A drop and a rename of a column are written once and carry both phases. Three corrections are in.

## Where the code is

| Part | Place |
|---|---|
| The comparison for the new version, and the pair of columns of a rename | `stillWorks(old, now, side)` and `withOneOfEachPair` in `core/src/schema/still-works.ts`; `SchemaModel.synced` |
| The cases of a renamed column and their player | `core/src/database/renamed-column-cases.ts` |
| The rows of the new version, written with the columns it knows | `insertTestRows` in `databases/postgresql/src/test-data-run.ts`; `rowWriter(database, schema, knows)` |
| The reader: the trigger of MIG-Ace is left out, the pair is reported | `databases/postgresql/src/schema-reader.ts`, `catalog-queries.ts` |
| A step of the phase `finish` in a part of the phase `start` | `PlanStep.phase`; `partSections` in `databases/postgresql/src/script.ts` |
| What is gone from `schema/` is dropped before the finish parts | `migace_objects_gone`, `goneObjectSections`, `dropGone` in `script.ts` |
| The message for a database that is too old | `migace_archived` in `script.ts`; `Plan.oldestReleases`; `ReleaseSet.oldestWith` |
| The drop of a column in two phases | `dropColumnInPhases` in `migql/generators/postgresql/statements.ts` |
| The rename of a column in two phases | `migql/generators/postgresql/rename-in-phases.ts` |
| The texts for administrators of the two forms | the section "For administrators, in a rolling upgrade" of two construct notes; `ADMINISTRATOR_TEXTS_IN_PHASES` |
| The walk | `walked` and `newVersionWorks` in `cli/src/ha-proof.ts` |
| A release without the status stops, wherever it stands | `haOf` in `cli/src/ha.ts` |
| Every database plays the cases | `migql/test/server/renamed-column-postgresql.test.ts`; `tools/databases/runs.mjs` and its test |

## The proof

- **`schema/ <= started`** (AC-01). `stillWorks` has a third argument, the side. The rules are the same for both sides; the words of a finding differ: for the older version "The column orders.note is gone.", for the new one "The column orders.note is not there yet." At the end of the phase `start` a walk compares `schema/` with the database, as the new version.
- **Test rows on the way to the release** (AC-02). The script of the state of a release runs with the test data of its snippets, as in the proof without phases, and the rule of coverage is checked after each. The walk has a line for it, `test data up to 1.1.0: orders`. A table without its rows fails the walk; the rest of the walk is still reported.
- **Test rows of the new version** (AC-03). After the comparison, the rows of `testdata` of every snippet that came after the release are inserted, in the order of the snippets. They are written as the new version writes: an entry gives its values, and MIG-Ace generates values only for the columns that `schema/` has. A column that only the older version knows is left to the database. So a mandatory column without a default that `schema/` no longer has refuses the row, which is the finding. Both checks are one line of the walk: `start: the new version works; test data: orders`, or `start: the new version does not work yet` with the findings of the comparison and the first refused row.
- **A plain drop of a mandatory column in `phase: finish`** (AC-04) fails by both: the rule `new-mandatory-column`, and the refused row. The same drop without a phase passes.

## A step of the phase `finish` in a part

An action that carries both phases is one part. Its last steps have `phase: finish`. The script says "the parts that follow are of the phase finish" before the first of them and sets the phase back after the last, so a run of the phase `start` does the first steps and leaves the part unfinished, the start parts after it run, and a run of `finish` goes on at the step where `start` ended. The ledger has the part once, with the numbers of its steps. A run without a phase does all steps in their order. The script of a project without `ha.enabled` has no such step and is byte for byte what it was; the fingerprint of the bookshop did not change.

## The drop of a column (AC-07)

`do: alter table orders drop column note`, in a project with `ha.enabled` and without a phase of its own, is two steps: `alter table orders alter column note drop not null` at `start`, the drop at `finish`. The views that use the column go before the second step only. With `phase: finish` the part is the plain drop. The first step is the plain statement, with no question to the catalog, so it is the same in every database; for a column of the primary key and for an identity column PostgreSQL refuses it. Question 131.

Five tests of M7.9 used a drop without a phase as their example of a start part that breaks the release before. Such a drop breaks nothing now, so they use a drop in a native part, which is not split.

## The rename of a column (AC-05, AC-06, AC-08)

`column-rename: { table: customer, from: mail, to: email }` in a project with `ha.enabled` is ten steps.

| Step | Phase | What it does |
|---|---|---|
| 1 | start | Adds `email` with the type and the collation of `mail`, and its comment. Stops, and changes nothing, when the column is not there, the new name is taken, or the column cannot be renamed this way. |
| 2, 3 | start | The function `mig_sync_customer_mail()` and the trigger of the same name, before insert or update, for each row, with the two column names as its arguments. |
| 4 | start | The copy: `update … set email = mail` for the rows of 64 blocks of the table at a time, each portion committed; then once for what is left, which reaches the rows of partitions. Sent outside a transaction. |
| 5 to 8 | start | Where `mail` is mandatory: `email` becomes mandatory in the four steps of `column-set-not-null`. |
| 9 | start | Every unique constraint, foreign key and check constraint that names `mail`, and every index of the author that uses it, again with `email`, under the name `mig_n_` and 24 digits of the MD5 of the original's name. |
| 10 | finish | Drops the trigger and its function, sets the default of `mail` on `email`, gives a sequence that belongs to `mail` to `email`, drops `mail`, and renames the copies to the names of the originals. |

- **The names** (asked for by the spec). The trigger and its function: the prefix of the ledger, `sync_`, the table, the old column: `mig_sync_customer_mail`. Above 56 characters the name is cut to 47 and ends with eight digits of a digest. The helper constraint of the mandatory rule: that name and `_set`. A copy of a constraint or an index between the phases: `mig_n_<24 hex digits>`. After `finish` every copy has the name of its original, so the result is what a plain rename leaves.
- **The rule of the trigger.** On insert: when the new column has a value, the old one takes it; otherwise the new one takes the value of the old. On update: the column that changed is followed, the new one where both changed. PostgreSQL checks the mandatory rule after such a trigger, so both columns can be mandatory and each version inserts with its own column only.
- **The default moves at `finish`.** With a default on both columns, an insert of the older version would give both a value of their own, and for a default such as `nextval` or `now()` the two would differ. So the new column has no default between the phases. An insert of the new version without a value gets the default of the old column by way of the trigger. The comparison knows this: for the new version, the default of the old column counts for the new one.
- **Portions without a key.** A `batch` of MigQL needs a unique column, which an action does not know. The copy goes through the table by its blocks, with a range of row addresses, which PostgreSQL reads without a scan of the whole table since version 14. It needs no key and no index.
- **After `finish` the schema is that of the plain rename.** A test runs the same snippet with and without `ha.enabled` and compares the two schemas with the comparison of the proof: no difference. The place of the column among the others differs, which the model does not look at. So the same snippet serves both kinds of project, which M7.13 will need.
- **`phase: finish` on the action is an error** (AC-08) that says to leave the phase out.
- **Without `ha.enabled`** (AC-06) the action is the one statement it was.
- **The steps are code of MIG-Ace.** They ask the catalog and build statements there, which the rules for a part of an author forbid ("executes a text that is built while the do block runs", "creates the trigger"). The compiler does not apply these rules to the steps of this action.

### The pair of columns in the comparisons (choice 2)

The reader leaves a trigger and a function whose names start with the prefix of the ledger out of the model, and reports for every such trigger with two arguments the pair of columns: `synced: [{ table, from, to }]`. `stillWorks` looks at the schema as an application meets it that knows one of the two names: the other column is taken out, every constraint and index that names it is read with the known name, and a default of the other column counts for the known one. A pair of which the application knows both names or neither is left alone. The comparison `==` after `finish` does not look at the pairs; there are none then.

### The test for every database (AC-09)

`RENAMED_COLUMN_CASES` in `core/` is seven cases, each as rows, writes of the two versions and the values that both columns hold afterwards: the older version inserts, the new version inserts, each updates its own column, both columns mandatory, a value set to empty, two sessions on the same row, the copy while both versions write (3,000 rows). `playRenamedColumnCase` plays a case on a stage that a database package gives: prepare, copy, a session, the rows. A test in `core/` plays the list on a model of the trigger in memory, so that the expected values are checked without a database. The PostgreSQL run is in the server stage and uses the statements of the generator. `tools/databases/runs.mjs` finds every folder of `migql/generators/` and fails a test when a database has no `renamed-column-<database>.test.ts` that plays every case.

### What the copy does to a large table

Measured on this computer, PostgreSQL 14.25, a table of 1,000,000 rows and 111 MB with a unique constraint and an index on an expression of the old column, while a second session updated single rows of the table all the time.

| Step | Time | The writes of the other session meanwhile |
|---|---|---|
| Add the column | 6 ms | 10, the longest 3 ms |
| The function, the trigger | 8 ms | no wait |
| The copy, portions of 64 blocks | 20.4 s | 63,685, the longest 99 ms |
| The copy, portions of 256 blocks (tried first) | 20.1 s | 17,928, the longest 441 ms |
| The mandatory rule: add the check, validate, set, drop the check | 4, 182, 0 and 3 ms | 1,248 during the validation, the longest 2 ms |
| The copies of the unique constraint and the index | 1.5 s | 36; one waited 1,509 ms |
| `finish` | 50 ms | |

- The copy locks rows, not the table. A write to a row of the portion that is being copied waits for the end of that portion. With 64 blocks a portion took about a tenth of a second here, which is why 64 was chosen.
- The copies of the indexes are the one step that blocks: PostgreSQL builds an index under a lock that refuses writes. Question 130.
- The table had 233 MB afterwards: the copy writes every row once. The space comes back with a vacuum.
- The trigger of MIG-Ace and the triggers of the table itself fire for every row that the copy writes.

## The corrections

- **A release without the status** (AC-10). With `ha.enabled`, every release file without `ha-relevant` stops `mig compile`, `mig test` and `mig release`, also one that is older than the HA baseline, and also when no HA baseline is set. A project without a release, or with none that is relevant, goes on. `mig release <version> --ha-relevant` on a file that exists still works, since it is the way out.
- **A database older than the baseline** (AC-11). The message: "This database is older than the oldest version that this version of the application can upgrade: its ledger does not have the snippet …, which is archived. Install an older version of the application first, the release 1.2.1, and upgrade the database with it. Then install this version again." The release is found from the release files: the oldest releases that have every archived snippet. Without release files the message says "one that still has this snippet". The folder name of the baseline is not used: it is any name.
- **What is gone from `schema/`, before the finish parts** (AC-12). The test of the spec failed first: PostgreSQL refused to drop a column that a function with a body in SQL (`begin atomic`) of the older release used. A view alone did not fail, because the script drops the views that use a column before the part (M4.6). Now the phase `finish` of a script with phases drops what the ledger installed and the script no longer has before its first part, with the same statements that the end of a run uses. A run without a phase, and a script without phases, drop at the end as before.
- **The three cures for a prepared statement** (AC-13) are on the page Zero-downtime changes, with the condition in the table of safe changes.

## What differs from the spec, and what was chosen

1. A drop without a phase is split for every column, not only for a mandatory one. Question 131.
2. The rows of `testdata-before` of the later snippets are not inserted in a walk. Question 132.
3. What the rename cannot do, and how it treats defaults and constraints: question 129.
4. The copies of indexes are built under a lock that blocks writes. Question 130.
5. The check `schema/ <= started` and the rows of the new version are one step of the report, so that a walk shows both findings at once, as AC-04 asks.
6. A change of a type (choice 3) is not built as an action; the page of the website says how to do it by hand.

## Tests

| Stage | What |
|---|---|
| Fast, `core` | The second side of the comparison; the pair of columns; the cases and their player on a model |
| Fast, `databases/postgresql` | Rows written with the columns that a version knows; the reader with the trigger of MIG-Ace |
| Fast, `migql` | The plan of the drop and of the rename; the script with a part of both phases; the rename on PGlite, with its result against a plain rename; what is gone before the finish parts; the message for an older database |
| Fast, `cli` | The walks: the new version, the rows on the way to the release, the rows of the new version, the drop and the rename of a mandatory column; the status of every release |
| Server | The seven cases on a real PostgreSQL; a view and a `begin atomic` function on a column that a finish part drops. Run here as a dry run on PostgreSQL 14; the workflow runs them on 18 |

## Deliberate breaks

The file is `tools/break-series/breaks/m7-12-phases.json`, 83 breaks: 17 in `core/`, 8 in the rows and the reader, 6 in the script, 12 in the compiler and the release files, 24 in the rename, 11 in the walk and the commands, 5 in the check of the tools. The first run had 83 too, with one that was taken out afterwards and without one that was added; it noticed 77. The other six:

| Break | What it showed | What was done |
|---|---|---|
| The pair: a part of a longer name is replaced | The test used a column whose name contains the old name, where the comparison hides the new one | The test has two columns that start and end with the hidden name, and a second break for the other end of the word |
| The copy without the sweep at its end | The partitions of the test had fewer blocks than one portion | A partition of more than 128 blocks |
| The portions copy nothing | The sweep copied everything, with the same result | A test that the rows of a large table are written by more than one transaction |
| The index behind a constraint is copied as an index too | The condition was not needed: the catalog records the column as a dependency of such an index's constraint, not of the index | The condition is gone, in `start` and in `finish`; the break is taken out |
| A refused row of the new version passes | Every refused row of the tests came with a finding of the comparison | A test with a row that the database refuses where `schema/` fits |
| The new version writes no column of a table that `schema/` lacks | No test had such a table | A test with a table that one snippet creates and a later one drops at `finish` |

After these changes all 83 are noticed. The older files `m7-3`, `m7-9` name lines that this milestone changed; their texts were brought up to date.

## Found by the workflow

The workflow of the commit failed on Windows, in one test of the tools: the test of the check for every database made its folder under `/tmp`, which Windows does not have. It uses the temporary folder of the system now, as every other test does. Linux and macOS passed; the rest of the run on Windows passed too.

## For the owner

Questions 129 to 132 in [Open questions](../questions/open-questions.md).
