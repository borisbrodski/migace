---
type: journal
---

# M7.39: an older build on a database of a release, and the rename in two phases

1 January 2027, the coder.

## AC-19, with M7.38-AC-06: an older build does not take a release back

The section of the script that asks whether the database has been further (`furtherSection` in `databases/postgresql/src/script.ts`) has one more case. It holds when all of this is true:

- the script calls itself `after <X>`: a build that no release file has;
- the database is at a release, not at a build after one;
- the database names `<X>` among the releases before its own;
- the script knows the release of the database neither by its fingerprint nor by its name.

The run ends then with the code `MA005`, as every run on a database that has been further, for every phase and a dry run: "This script is a build after release 1.2.1 (…), which does not know release 9.0.0: the database names 1.2.1 among the releases before its own, so this build is older, or of a branch that does not have release 9.0.0."

**Why "or of a branch".** A build of the main line after 1.4.0, on a database of the hotfix 1.4.1 that the main line has not taken, is refused by the same rule, and it is not older. The message says both, and the way out is the same: a build that has the release.

**A database of a build is left alone.** Two builds after one release name the same release before them, and neither is a release: which of them is older is the question of M7.38-AC-02, which asks git. A test holds that such a run goes through.

**The fourth condition can hardly be false** with release files that one project wrote: a build that knows the release of the database has a newer "newest release" than the one the database names before its own. Two release lines can give it, because the newest release of a build is the last head in the order of the files. It is kept as a guard against a refusal that would be wrong, and two tests hold it.

Tests: `migql/test/script/archive.test.ts` (six in "a build after a release, on a database of a release that it does not know"), and the review's play as a fourth play of `migql/test/server/older-script-on-server.test.ts`, with the runner, `psql` and the library. Breaks: `tools/break-series/breaks/m7-39-an-older-build.json`, six, all noticed after two tests were made sharper. The page of the messages has the message.

## Part one: the rename in two phases

### AC-03 A value that is equal and not the same

The trigger and the copy of a rename compare the two columns as they are stored: `row(a)::record *<> row(b)::record` (`writtenAgain` in `migql/generators/postgresql/rename-in-phases.ts`). The comparison of records by their stored form tells `1.0` from `1.00` and `anna` from `Anna` under every collation, treats two empty values as the same, and every type has it, `json` too.

- **Why the cast to `record`.** `row(a) *<> row(b)` without it is read by PostgreSQL as a comparison of two row constructors, column by column, with an operator of the type of the column: `operator does not exist: text *<> text`. Tried on PostgreSQL 14.
- **The other candidate,** the values as texts under the collation `"C"`, works too and was not taken: the form of a text depends on settings of the session for some types, and the stored form does not.
- **The cases.** `RENAMED_COLUMN_CASES` has five more, one for each kind of column in `RENAMED_COLUMN_KINDS` of `core/`: a decimal number without a fixed scale, a document that is kept as it was written, a document in the form of the database, a text under a collation that ignores case, and a text of a type that ignores case. In each the older version and the new one write a value again in another form. The last one is marked `whereTheDatabaseHasIt`: on PostgreSQL it is `citext`, and the test skips it where the server cannot install the extension. The collation is made with ICU (`und-u-ks-level2`, not deterministic); a server that was built without ICU fails that case, which the workflow will show.
- Before the change four of the five failed on the server; `jsonb` passed, because its equality is that of its stored form.

### AC-04 A start that stops leaves nothing of its part

A step that fails now takes away what the steps before it made, the last one first, by the `undo` that each step names, and the part starts again at its first step (`migace_undo_before` in `databases/postgresql/src/script.ts`, called by `migace_fail` and by the statement that records the failure of a statement outside a transaction). The run says so in one line, and the log has an event `undone` whose message names the part and the last try; the tries up to it count for nothing from then on (`v_taken_away` in `migace_begin`). No state of the ledger is new, so the format of the ledger is the same.

This is wider than the rename: it holds for **every part of several steps**, by the words of the criterion ("the `undo` of the step, run when the step after it fails in the same part"). What it changes for a host:

- A part with several steps that fails no longer "continues at the step that failed". It starts at its first step at the next run. `column-set-not-null` that failed at its validation ran three steps at the second run and runs four now; the result is the same.
- **Not in the phase `finish`.** There the new version of the application writes what the steps of the phase `start` made: a step of `finish` that fails leaves everything, as before. A test holds it with a trigger of somebody else that stops the drop of the old column.
- **Not when the run gave up at a lock,** which is no failure, and not in a dry run.
- **An undo that the database refuses** (a view of somebody on the new column) takes nothing away: the undo is one block, so all of it is taken back. The run says why, the log has `not undone`, and the part goes on at the step that failed, as before M7.39.
- **What M7.28 built stays:** a part that stopped with its things in place and whose text was changed still starts again with the undo at its first step. Such databases exist: every installation that a script of before broke, a part whose undo was refused, and a session that ended in the middle. The tests of M7.28 make that state with `leavingWhatItMade` of `migql/test/script/support.ts`, which switches the new function off in the text of the script.

**Every construct of several steps names an undo at its first step.** Checked in the expected files: `column-rename`, `column-set-not-null`, `constraint-add-check`, `constraint-add-foreign-key`, and in the generators the three forms for two phases. A later step without an undo is covered by the first (the validation of a constraint goes with the constraint). A new construct of several steps must keep that, or its part cannot start again.

**A side of the undo that was there before:** the undo of the first step of a rename drops the new column also where the table had it already, empty, before the rename. Nothing is lost, and the rename makes the column again; where a view reads it, the undo is refused, as above.

### AC-05 A table in partitions

The copy goes through the tables that hold the rows, the table itself or the leaves of its tree of partitions, each in portions of 64 blocks of its own (`v_leaves`). `pg_partition_tree` gives nothing for a table that is no partitioned one, which the first version of this change did not know: the copy of an ordinary table had become one statement, and the test of the portions found it. A partition that is a foreign table is left to the last statement, which is also for a partition that came during the copy.

The test on a server, `migql/test/server/partitioned-table-on-server.test.ts`: orders in three partitions of 12,000 rows, a session that changes an order every two milliseconds, and a trigger that notes for each changed row its transaction. No transaction of the copy changed more rows than 64 blocks of one partition hold, each partition had several, and no write of the session failed. `batch` on the same table: by its key it never depended on blocks; no transaction changed more rows than the part says.

### AC-01, AC-02 Two renames of one column in one rolling upgrade

**The tester's play against the values of M7.35-AC-01: they find it.** Played in a copy of the repository with the new error switched off: the bookshop with rolling upgrades from 1.2.1, which has a rename of `customer.mail` to `email` that no release has, and two more renames, `email` to `contact` and `contact` to `address`. `mig test`:

```text
ha 1.2.1   finish: 1.2.1 loses values that it writes        FAILED
  ✗ customer.mail: 20260907-1000-customer-email, part rename-mail carries the values of this column to customer.address, and the upgrade drops the column.
    The value of a row that was there before the phase start arrived. Of what an application of the release 1.2.1 wrote after the phase start, these did not: the value of a row that it added, the value that it changed in a row.
```

So since M7.35-AC-01 the proof no longer says "Proven" for this. Its message names the first rename as the part that carries the values, which does not tell an author what is wrong.

**The build says it before any walk** (`chainsOf` and `chainText` in `migql/generators/postgresql/plan.ts`): a `column-rename` that is generated in two phases, in a snippet that a rolling upgrade can run, whose old column is the new column of an earlier such rename of the same table. It is an error at the second rename, with the snippet and the release of the first, and the way out: the HA baseline at that release, or, where no release has the first rename, one rename in place of two. A snippet that the HA baseline has is not counted, and nothing is said without `ha.enabled` or with the application stopped.

**Not built, because the other constructs are not:** the same rule for a rename with a conversion (M7.36) and for a rename of a column that has a guard of M7.37. When those are built they join the list that `chainsOf` reads.

The page *Zero-downtime changes* has the rule, and three sentences for AC-03 to AC-05; `tools/website/the-rename-in-two-phases.test.ts` holds them.

### Breaks

`tools/break-series/breaks/m7-39-the-rename-in-two-phases.json`: thirteen, all noticed after a test was added for an undo that the database refuses. Entries of `m7-12-phases.json` and `m7-24-names-in-a-rename.json` that named changed lines were written again.

### What followed from AC-04 elsewhere

- **The proof of a repair** (`proveBrokenInstallations`) plays the installation that is broken at each step of a part. Its failing plan names no undo for the steps before (`failingAt` in `cli/src/release-proof.ts`): what they made stays, which is the harder case and the one that M7.28 built the proof for. The case in which the failed step took everything away is the upgrade for the first step, but for the rows of the ledger.
- **The scenario `foreign-key-wrong-table`** of `tests/mistakes/`: on the broken installation the repair no longer says "starts again at its first step", because the failed upgrade took the constraint away. It says `done`.
- **The pages:** *You shipped a mistake* says the new rule first and the rule of M7.28 for the databases that still have the things of the first steps; *Running migrations* no longer says that an action continues at its second statement. The pages of the host say "goes on at the step that failed" about a part, which stays true.
- **Two tests of the plan** read the first line of a step that starts with `update`; the portion of the copy is sent with `execute` now, so they read the last statement of the copy.

### Checks

On PostgreSQL 14 of this computer, as a dry run: the server stage (278 pass, 3 skipped), the scenarios on a server (68), the slow stage (741 of the commands, 13 of the acceptance, 42 scenarios), the fast stage, and the Java runner. The slow stage had stopped at its first failure; the parts behind it were run on their own afterwards.

## Part two, AC-09: `batch` by a key of any type

`migace_batch` found the end of a portion with `max`, which PostgreSQL does not have for `uuid`. It takes the last row of the ordered selection now. The first form of that statement gave its result the name of the key, and `order by` then ordered the keys as texts, `9` behind `10`: portions of nine rows, which the tests of M4.7 found. The text has a name of its own. The test plays the key as `bigint`, `numeric`, `varchar`, `date`, `timestamp`, `timestamptz` and `uuid`. Breaks: `tools/break-series/breaks/m7-39-batch-by-any-key.json`, three, all noticed.

**A test that I had changed without running it on a server.** In `d8caabe` the first test of `gives-way-on-server.test.ts` got three seconds in place of a second and a half, for a second try that once came too late on Windows. With three seconds the portions become so small that they do not grow back to the size of the part, which the same test holds. The wait is a second and a half again, and the test holds one try. The run of `d8caabe` in the workflow fails there on every system.

## Part two, AC-06 and AC-08: a run has a time zone of its own

The script keeps the zone of the session with the other settings, sets its own behind the lock of the run and only in the session that holds that lock (the rule of M7.32-AC-13), and gives the session its zone back with the statement that gives back the search path and the limits. The zone is `UTC` (`RUN_TIME_ZONE` in `databases/postgresql/src/script.ts`), unless the project names another one with `postgresql.time-zone`, which reaches the script as `Plan.timeZone`. A run says once when the session came with another zone.

- **Another zone is one that gives another time.** PGlite's sessions have `GMT`, and the first form of the notice called that another zone than `UTC`. The script compares what the two zones make of one noon in January and one in July.
- **The test on a server** (`migql/test/server/psql.test.ts`, "The same script from clients of several time zones"): a table with two times without a zone becomes one with a zone, by the runner of the tests in sessions of UTC, Berlin and New York, and by `psql` with the zone of the server and with `PGTZ` of New York. The five databases hold the same two moments, and the session of the runner has its own zone again.
- **The tests say the same on every computer:** the temporary server of the tests runs with `timezone=UTC`, and the Java program of the server tests with `-Duser.timezone=UTC`. On this computer the server is in Berlin, and the notice had appeared in six older tests of `psql` that compare every line.
- **Not built of AC-06:** the databases of `mig test`, `mig make` and an editor do not take the zone of a project that names another one than UTC. They are PGlite, whose zone is GMT, so with the default all agree; the migration of the proof is the script itself and has the zone of the project. What runs outside the script there, such as the test rows, has GMT.
- **AC-07 is open:** the question of `mig make` for a column that changes between `timestamp` and `timestamptz`, and the warning of `mig compile`; it needs `using` (AC-13).

The pages *Running migrations* and *Configuration* have the zone; `tools/website/the-time-zone-of-a-run.test.ts` holds them. The schemas of the bookshop and the two samples were written again for the new setting. Breaks: `tools/break-series/breaks/m7-39-the-time-zone-of-a-run.json`, seven, all noticed.

## Part four, AC-13: `using`

`alter table <table> alter column <column> type <type> using <expression>` is a statement of MigQL, also behind `set data type`. The expression is every expression of MigQL over the column; the generator writes it behind the type. `using` is a word of the grammar that may still be a name without quotes (`MIG-Ace-vault/migql/keywords.md`).

- **The construct** is `alter-table-alter-column`, which has one more example (`quantity-in-tenths`), its expected file and its rule in `construct.md`. It has no undo: a conversion cannot be taken back, and the statement is one step.
- **The editor** completes the columns of the table behind `using` already, by the names of M8.2; a test holds it.
- **`mig make`** writes a conversion that the author gives as MigQL where MigQL reads its expression, and as native SQL otherwise. Before, every conversion was native. The `todo` says `or give the conversion behind the type, as "using <expression>"`; a first wording had a colon in it, and the writer of a snippet then puts the text into a block, which two cases of the round-trip test found.
- **Not built: `postgresql: <SQL>` inside the statement.** The criterion names it "where MigQL lacks the function". A `do` is one statement of MigQL, and the lexer has no place in it from which the rest of the line is the text of another language; the list `new-column` has such items because they are entries of YAML. Where MigQL lacks the function, the whole statement is a `native` part, as everywhere else, and the `todo`, the construct and the page say so. `at time zone`, which AC-07 needs, is such a case today.

Breaks: `tools/break-series/breaks/m7-39-using.json`, three, all noticed. The pages *Statements* and *Generated snippets* show the form.

## Part three, AC-11: a new foreign key that stops a delete of the older version

`deletesStopped` in `core/src/schema/still-works.ts` gives the foreign keys that the older release does not have and that point to one of its tables with `no action` or `restrict`. A key that is there under another name is the same key, and a key to a table that is new too is none. A walk of `mig test` asks after every part of the phase `start` and says a note once for each key, at the part that brought it (`deleteStoppedText` in `cli/src/ha-proof.ts`): the older version cannot delete a row that the new table refers to, and `on delete cascade` or `on delete set null` lets it. It is a note, and the walk is proven.

The first line of the table of safe changes on *Zero-downtime changes* has the condition. **Not built:** the same sentence in the `todo` of a split by `mig make`, and the mirror that the tester found later, a table that goes and stops the deletes of the new version (question 183 (d)).

Breaks: `tools/break-series/breaks/m7-39-a-delete-of-the-older-version.json`, eight, all noticed after the test of a key that was there before got a key that says nothing about a delete.

## Part four, AC-14: a renamed sequence is renamed

Where a sequence goes and one comes that is the same but for its name, `mig make` asks whether it is the same one, as for a table and a column, and writes `alter sequence … rename to …` (`rename-sequence` in `cli/src/make/changes.ts`, its part in `parts.ts`). Without an answer the part has a `todo` that says what the other choice costs: a new sequence starts at its first number. Where a table is renamed in the same run, a pair of sequences whose names follow it is tried before any other pair, so that `customer_seq` becomes `client_seq` and not the first sequence that happens to be the same. A default that takes its numbers from the sequence follows the new name in the comparison, as it does in the database.

"The same" means every property of the model: type, start, increment, bounds, cache, cycle. A sequence that also changes its increment in the same release is a drop and a create as before; that case is AC-15, with M7.35-AC-09.

Breaks: `tools/break-series/breaks/m7-39-a-renamed-sequence.json`, seven, all noticed. The page *Generated snippets* has the `todo`; a case of the round-trip test renames the sequence of the shop.

## Part four, AC-15: a new sequence starts behind the rows that are there

For a new sequence, `mig make` looks for the key that it is to feed (`fedBy` in `cli/src/make/changes.ts`): a column that has the sequence as its default, or a table after which it is named, `<table>_seq`, with a key of one column. Where that table is there already, a second part behind `create sequence` sets the sequence behind the highest key, with the statement that the tester proved against an application that takes numbers in blocks: `select setval('<sequence>', (select max(<key>) from <table>))`. A table without rows gives nothing, and `setval` leaves the sequence alone. Where the table is new too, nothing is written. Where the database has tables and none says that it takes its numbers there, the same part has a `todo` and two `?`.

- **A cost of the rule:** every new sequence that no table claims, in a project that has tables, stops the build with a `todo` until the author says which key it feeds or deletes the part. That is what the criterion says ("elsewhere a `todo` asks"); a case of the round-trip test that had such a sequence has one named after a table now.
- **Not built:** the change between an identity and a sequence in both directions, which is the third way to know the table; and the start far above for a project with `ha.enabled`, which waits for M7.35-AC-09 and the distance that a project can set. In such a project the part is written as here, and the older version goes on taking numbers from the old place until `finish`.
- **A limit seen on the way:** a sequence with a `maxvalue` below the highest key is refused by `setval`, which is right and reads like a failure of the part.

The page *Generated snippets* has the section and the `todo`. Breaks: `tools/break-series/breaks/m7-39-a-new-sequence-behind-the-rows.json`, nine, all noticed. AC-16, the proof that asks a sequence for its next number, and AC-17, the five kinds of the tester as cases, are open.

## Part three, AC-12: rows that every new database needs

`mig test` reads from the plan which parts insert rows with values of their own (`fixedInserts` in `cli/src/rows-of-a-new-database.ts`: a statement `insert into <table> (…) values (…)`, not an insert from a query), and asks the database that it builds from `schema/` whether each of those tables has a row. Where it has none, the command warns with the snippet, the part, the table, the way out and the place of the page. It is a warning on the error stream; the proof passes as before. On the bookshop without its file of reference rows: one warning, for `order_status`.

- **Not built: "or others".** The criterion also names a table that has rows in both places and other rows in one of them. The migrated database of a proof holds the rows of the baseline and the test rows beside those of the part, so a comparison of the two tables says nothing without knowing which rows the part made. Where the table has a row at all in a new database, nothing is said. The pages say so.
- **The pages** *New and existing databases* and *Configuration* no longer say that `reference-tables` compares the rows: they say that it is not built, and show the warning. The example of the setting in `migace.yaml` went from the first page.

Breaks: `tools/break-series/breaks/m7-39-rows-of-a-new-database.json`, five, all noticed.

## Where M7.39 stands

Built: AC-01 to AC-06, AC-08 to AC-15, AC-18, AC-19, each with the limits that its section names. Open: AC-07 (the question of `mig make` for a time with and without a zone), and AC-16 and AC-17, which wait for question 188.

## Part three, AC-10: a check of the phase `finish` that rows of the older version break

Between the phases a walk now writes, as the older version, a row that the older release allows and a check of the phase `finish` refuses. Then the phase `finish` of the proof stops where that of an installation would, and the walk says the way.

- **Which checks** (`laterChecks` in `cli/src/checks-of-the-phase-finish.ts`): those of `schema/` that the database does not have behind the phase `start`, by name and by their words, on one column that the older release has.
- **Which values** (`valuesRefusedLater` in `migql/generators/postgresql/check-values.ts`, beside the reader of checks that gives test rows their values): for lists of values, each value of the older list that the later check does not take, `GOLD` where the list got `PREMIUM`; for a range of whole numbers where the older release has no list, the number next to each bound that the older checks allow.
- **The row** is written with the columns that the release knows, as the values of M7.35-AC-01 are (`writeAsTheOlderVersion`); a value that the database does not take is left out.
- **The message:** where the phase `finish` stops at a statement that names such a check, three lines follow the failure: which rows the proof wrote, that the release allows them and the check refuses them, and "Convert them once more in the phase finish, in a part before the one that adds the check."
- **Where no value can be made,** the older release has no list and the later check is a list, or it is about a length, the walk says a note at the check and tries nothing.

On the bookshop with rolling upgrades from 1.2.1 and a check `stock >= 0` in the phase `finish`: the walk fails with `stock = -1`; with `update book set stock = 0 where stock < 0` in the phase `finish` before the check, it is proven.

**Not built:** the same for a unique constraint and a foreign key that come in the phase `finish`, "as far as a value can be made". For a unique constraint the value is one that a row of before has; for a foreign key, one that no row of the other table has. Both are small beside this, and need the same rows.

Breaks: `tools/break-series/breaks/m7-39-a-check-of-the-phase-finish.json`, eleven, all noticed.

**A scenario that the proof finds now.** `check-stock` of `tests/mistakes/` is this very case: a check of the stock in the phase `finish`, and an installation with the stock -1. Every scenario had to be one that the proof of its release did not show, and this one is shown since AC-10. A scenario can say so with the key `found-by-the-proof` and a piece of what `mig test` says; its proof must then fail with those words. The scenario stays, with its repair and its plays on a server, because installations got such a release from a version whose proof did not find it.

## Part two, AC-07: the question that matters for a time and its zone

- **`mig make`:** where a column changes between `timestamp` and `timestamptz`, in either direction, it asks in which time zone the times were written (`Questions.timeZone`, asked in a terminal), and the part converts with that zone: `alter table … alter column … type … using <column> at time zone '<zone>'`. Without an answer the statement has `'?'` and the part a `todo`. The part is native SQL, because MigQL has no `at time zone`. The conversion of PostgreSQL alone is never written for such a column, also where the change counts as a wider type.
- **`mig compile`** warns at a part of MigQL that gives a column one of the two types and says no conversion: the build does not know the type of before, so the warning says "where the column changes between a time without a zone and a time with one", names the zone of a run, and shows the native form. Native SQL gets no warning.
- **Not built:** the warning at a part "that takes the date or the time of day of a `timestamptz` without a zone". The build has no types of the columns that an expression names; the names of the editor (M8.2) have them. It would be a check of the editor.
- The pages *Data parts* ("Times and their zone") and *Generated snippets* have it; `tools/website/a-time-and-its-zone.test.ts` holds them.

**Two things that the round trip showed.** Its helper took the folder off a message by cutting at the last slash, and the text of this `todo` names `Europe/Berlin`; the helper cuts the path at the start now. And a test of AC-10 read checks with PostgreSQL's parser without loading it, which passed or failed by the order of the files: it loads the parser.

Breaks: `tools/break-series/breaks/m7-39-a-time-and-its-zone.json`, seven, all noticed.

With this, M7.39 is built but for AC-16 and AC-17, which wait for question 188, and for the limits that each section names.
