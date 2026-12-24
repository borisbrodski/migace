---
type: journal
date: 2026-12-24
milestones: [M8.2]
---

# M8.2 Names from the state of a part

The spec [M8.2](../specs/m8-2-names-from-the-state-of-a-part.md) is built. This note says what was measured, what follows from it, what is built where, and what was decided by the session and waits for the owner.

## What the state of a database costs

Measured first, because it decides the design. On this computer (Linux, 20 cores), PGlite 0.5.17 in one process, a schema of N tables with six columns, a foreign key, a check and an index each. Times in milliseconds.

| | 50 tables | 200 tables | 1,000 tables |
|---|---|---|---|
| The first database of the process | 1,396 | 1,307 | 1,283 |
| Every further database | 201 | 221 | 225 |
| Loading the schema | 63 | 258 | 1,244 |
| Reading the whole structure, as the proof does (`readModel`), first time and again | 37, 21 | 87, 62 | 354, 263 |
| One part: `alter table … add column` | 1 | 1 | 1 |
| Keeping the files of the database (`dumpDataDir`), plain | 63 | 81 | 159 |
| … their size | 40 MB | 45 MB | 83 MB |
| Restoring a database from the kept files | 221 | 299 | 599 |
| Keeping the files compressed, and restoring from them | 391, 282 | 456, 376 | 855, 732 |
| … their size | 4.6 MB | 5.3 MB | 8.7 MB |
| A part in a transaction, and back with a savepoint | 1 | 2 | 2 |
| Restoring, then ten parts | 199 | 270 | 549 |
| Building, then ten parts with the whole structure read after each | 478 | 1,024 | 4,166 |

## Choice 2: without savepoints, and fast enough

The spec avoids savepoints and proposes to keep the structure after each part and to replay from the kept state of the snippet. Read literally, with a restore of the files and the whole structure read after every part, an edit in a snippet of ten parts costs about a second at 200 tables on this computer, which misses M8.2-AC-09 on the computers of the workflow. Built instead, and still without a savepoint:

1. **The parts of the edited snippet run in one transaction that is never committed.** PostgreSQL takes the changes of the structure back with the transaction, so the database is at the state before the snippet again, at no cost. The next edit begins a new transaction and runs the parts again, a millisecond each. Files are restored only when the editor moves to another snippet.
2. **Before a part, only the names are read:** the tables and views with their columns and types, one question to the catalog (`readNames`). And only behind a part that can have changed them: an insert, an update or a delete leaves them.
3. **The run stops at the first part that fails or is not run.** That is what M8.2-AC-05 asks: the parts behind it are completed from the state before it, and are not checked. A savepoint would let the run go on behind a failed part; nothing asks for that.

So the answer to "is a replay without savepoints fast enough": yes. Question 128 (savepoints in the tool's own database) is not needed for the editor any more; it stays open for the writer of test rows.

## The names in an editor, measured

The names of a snippet with ten parts, worked out by `NamesOfAnEditor` in a process that has started a database before (milliseconds):

| | 50 tables | 200 tables | 1,000 tables |
|---|---|---|---|
| The state before the snippet is built: the baseline without rows and the ten snippets of the bookshop | about 1,000 | 1,250 | 3,100 to 3,300 |
| The names again, the state in memory: what an edit costs | 42 to 62 | 74 to 82 | 215 to 255 |
| A second start of the editor: the state from the disk | 470 to 500 | 500 to 550 | 1,080 to 1,110 |
| The file of the state | 4.7 MB | 5.4 MB | 9.0 MB |

In the first process of an editor the first database costs 1.3 seconds more.

From the key to the finding, in `mig ls` as an editor starts it, with a snippet of 200 lines and ten parts (the acceptance test `tests/acceptance/names-speed.test.ts`, M8.2-AC-09):

| | 50 tables | 200 tables | 1,000 tables |
|---|---|---|---|
| Checked names after the snippet was opened in a new language server | 2.2 s | 3.2 to 3.6 s | 5.4 to 5.8 s |
| Checked names after an edit | 0.31 to 0.36 s | 0.33 to 0.40 s | 0.74 to 0.80 s |

150 ms of every edit are the pause after a key. The rest at 1,000 tables is mostly not the database: the build of the project reads `schema/` again for the findings of `mig compile` (M8.1), and the names wait for it. Under the coverage run, with instrumented code and every test at once, the same edit took 0.94 to 1.16 seconds; that is why the measurement is an acceptance test, which runs the real command.

**Memory.** A process with one database of PGlite uses 550 to 650 MB, whatever the number of tables up to 1,000. It does not grow when databases are restored and closed again and again (20 times: 540 to 640 MB); two databases alive are 720 to 850 MB. The language server on the bookshop grown to 200 tables used 550 to 640 MB.

## What is built, and where

- **`core/src/schema/names.ts`**: `SchemaNames`, the tables and views of a schema with their columns and types; `closeNames`, the names that a slip of the hand turns into a wrong one (two letters that changed places are one slip) and those that begin with it.
- **`databases/postgresql/src/names.ts`**: `readNames`. **`part-states.ts`**: `openForNames` (the session of a run for names), `runParts` (the parts before a snippet, for good), `statesOfParts` (the parts of the edited snippet in a transaction that is taken back, with the names before each), `doneParts` (what the ledger of the baseline has as done). A database of PGlite gives its files (`keep`) and the provider makes a database of them (`restore`).
- **`migql/generators/postgresql/plan.ts`**: `partsOfSnippet` compiles every part of one snippet on its own, so that the editor goes on behind a part that is not finished.
- **`cli/src/names-timeline.ts`**: which parts have run when a snippet starts, and the parts of the edited snippet in the order of a run, with the phases of a rolling upgrade. **`schema-states.ts`**: one database in memory for a project, the files of the newest four states in `.migace/state/`, a folder that keeps itself out of git with a `.gitignore` of its own. **`ls-names.ts`**: `NamesOfAnEditor` joins them, and `showNames` lets the language server show the findings, feed the completion and tell the editor the state with the notification `migace/names`.
- **`migql/src/lsp/names-of-parts.ts`** and the completion provider: tables at the place of a table, columns of the table of the statement at the place of a column, the columns of every table around where a value stands, and the columns of the table before a dot.
- **`editors/vscode`**: the status bar says `names are not checked yet`, `names are not checked` or `names are off`, with the reason in the tooltip.

## Decisions of the session

1. **A missing name is what PostgreSQL says, not a check of the syntax tree.** The part runs; when PostgreSQL misses a table or a column (SQLSTATE 42P01, 42703), the error stands at that name in the text of the part, with the close names. So native SQL is checked like MigQL, a name can never be reported that PostgreSQL would take, and the finding is the one of `mig test` (M8.2-AC-10: eight broken snippets go through both and are reported at the same part; no snippet of the bookshop has a finding). The price: one error for each part, the first that PostgreSQL meets.
2. **The key of a state is made of the statements, not of the checksums** (M8.2-AC-02 says checksums): the version of the engine, the schema and the prefix, `ha.enabled`, the text of the baseline, and for every earlier part its statements, its condition and the columns it takes away. The statements change when the checksum changes, and also when another version of MIG-Ace generates other SQL for the same part or a setting changes, which the checksum does not see.
3. **The newest baseline is used:** the last one in the order of `mig test`. A snippet that this baseline has run, by a part in the ledger or because it came with the install, has no state before it; its names are not checked, and the status bar says why. An older baseline is not tried.
4. **What a run for names leaves out:** `expect-rows`, `verify-before` and `verify-after`, and the rows of the baseline, except those of the ledger. The database has no rows, so each of them would fail or mean nothing.
5. **A part with `when`** runs when its condition holds in the database of the editor. `ran` knows the parts of the run and of the ledger. A condition that asks for rows has no answer without rows: the part is not run, the run goes on, and a note at the part says that its names are not checked. See question 142.
6. **Before a step that drops a column or changes its type,** the views and the functions that use the column are dropped, as a run of the script does; they are then gone for the parts behind it, as in a run. A materialized view stays, and the step fails, as in a run.
7. **An index that is built or dropped concurrently** runs in its plain form, because it cannot run in a transaction.
8. **A note, not a hint.** M8.2-AC-05 speaks of one hint. The protocol's "hint" is three grey dots in VS Code and stands in no list. The findings are of the kind "information". See question 143.
9. **With rolling upgrades** the releases that the release of the snippet builds on run to their end; of its own release the snippets before it run their phase `start`. For a part of the phase `finish` the transaction also runs the phase `start` of the snippets behind the edited one and the phase `finish` of those before it. A snippet that is not released belongs to the next release. Tried on a project that the commands build (`cli/test/ls-names-ha.test.ts`) and on the bookshop with `ha.enabled`.
10. **The limits (M8.2-AC-08).** `editor.schema-state-seconds`, default 30: the state of 1,000 tables is built in about 5 seconds in a new language server, so 30 seconds leave room for a schema several times that size and for a slow computer, and stop a build that nobody would wait for. `editor.schema-state-memory`, default 2,048 MB: a language server with one project uses about 600 MB, with three projects about 1.2 GB; above 2 GB something else is wrong. The memory is that of the whole process. A build that runs when the time is up is not stopped; it ends in the background and its database is closed. Both names are provisional.
11. **One reader of a project at a time.** The findings of `mig compile` and the names read the same loaded project; a lock in `ProjectsOfAnEditor` keeps one from reading the project again under the hands of the other.

## Not built

- **Completion inside native SQL.** The text of a native part is one token for the grammar. Its names are checked, by decision 1; they are not completed.
- **Completion of constraints, indexes and sequences,** which the website shows: no criterion of M8.2 asks for them, and `readNames` reads tables and columns only.
- **The columns of a row of `testdata`.** The state after the snippet would be the right one for them.

## Mistakes of the session

- The first form of `doneParts` knew only the parts with a row in the ledger. A baseline that `mig baseline` makes has its snippets as "included", without such rows, so the first project with a baseline of its own could not build its state. Found by the test with rolling upgrades, which builds its project with the commands; the tests on the bookshop could not find it, because its baseline has no snippet.
- The measurement stood among the tests of the command package first and failed in the coverage run, where everything is slower. It is an acceptance test now.
- Several tests were written in the same step as their code and never seen failing: those of the kept database, of the limits, and of the completion. The series of breaks proves them.

## The series of breaks

`tools/break-series/breaks/m8-2-names.json` has 121 deliberate breaks of the code of M8.2, each run in a copy of the repository. The first run noticed 115 of 120. The five that it did not notice, and what came of them:

- **A name of three letters was close to none.** No test held that rule, and it was wrong: `nte` is one slip from `note`. The rule is now for names of two letters, where one change turns `id` into `ip`, and two breaks hold it from both sides.
- **The order of the snippets before the edited one:** the test gave them in the right order already. It gives them in another one now.
- **A name inside a longer name:** `cents` stands inside `total_cents`. A test asks for that now.
- **The close columns of a table that the part does not name:** a test asks for it now, with `price_cent`, which is close to a column of the books and to none of the orders.
- **Removing files that are no database** had no effect, because the state is built and its files take their place. The line is gone.

All 121 are noticed. The thread of the databases and what came with it added eleven; the file has 132.

## The database got a thread of its own

The first push of M8.2 was marked done after every check on this computer. The workflow then showed what none of them could: on macOS a key that was typed three seconds after a snippet was opened waited 2.8 seconds for its finding, where it takes 60 to 110 ms. The cause is M8.2. A database of PGlite works in the thread that asks it, and keeps that thread from everything else while it starts or runs a statement. Measured here, as the longest time in which the process did nothing else:

| | In the process |
|---|---|
| The first database | 1,200 ms |
| Every further database | 180 ms |
| A database restored from its files | 190 ms |
| 200 statements that create a table | 130 ms, as one piece |
| Ten parts in a transaction, with the names | 13 ms |

So "the server builds the state in the background" (M8.2-AC-01) did not hold: while the state was built, the language server answered nothing for more than a second, and for about three on a slow computer. Every check here ran on a fast one, and none typed while the state was built.

Built: the databases of the names live in a thread of their own (`workerDatabases` in `databases/postgresql/src/worker-databases.ts`, the thread is `databases/postgresql/worker/pglite-worker.mjs`). The thread's file is plain JavaScript that loads nothing of MIG-Ace, so it runs as it is from the sources, from the build and from the npm package, where it lies next to the bundled code as `out/pglite-worker.mjs`. A call costs a message there and back. Measured after it: while the state of a snippet of the bookshop is built, the slowest answer of the language server to a small question takes 170 to 400 ms, and that piece is the loading of the code of the findings, not the database. An acceptance test asks the server again and again while the state is built and takes the slowest answer; a deliberate break that puts the database back into the thread of the server fails it. The npm package has a test of its own that its language server knows the names.

Also found there: a snippet that is deleted kept its findings about names, so a new file of the same name showed the old error for a moment. The tests in VS Code met it, because several of them write the same file. The findings go with the file now. And the snippets of those tests update the column `total`, which the bookshop does not have; with M8.2 that is an error, rightly. They use `total_cents` now.

## Two defects of M8.1 that the workflow showed

M8.1 was marked done while the Windows build of its last push still ran. It failed, and so did the build after it. Found when the push of M8.2 was checked:

- **On Windows a text in place of a file was not found when the caller wrote the drive with a large letter.** The library gives the path of a document with a small letter for the drive, `c:\…`, and a caller that built its paths from a folder with `C:\…` keeps its texts under those. `loadProject` asked for the text under the name of the library. The tests are such callers, and three of them failed. The language server was not hit: it takes its folders from the addresses that the library gave it, so both sides wrote the small letter. Now a file is named to the caller as the caller wrote the folder (`asTheFolderIsWritten`); a test holds it with the path rules of Windows, on every system. A fallback for the text of an open document was written too and taken out again: a deliberate break showed that the server keeps a document under one form of its address already, and a test holds that now.
- **The acceptance tests of the language server compared addresses as texts,** `file:///C:/…` with `file:///c%3A/…`, and waited for ever on Windows. They compare the files now.
- **The time of a finding after a key in VS Code** was 588 ms once on macOS, where it is 60 to 110 ms otherwise; the limit is 500. The test types three times now and the middle time counts.

The lesson is in the rules of the session already: check the workflow after a push. A milestone is done when its last run is green, not before.

## Checks at the end

After the last change. Lint clean. The coverage run of both stages: 4,250 tests, lines 99.16 %, statements 99.09 %. Tools 175, acceptance 25, the unit tests of the extension 14, the tests of the npm package 20, the tests in VS Code 18. The series of breaks has 140, and all are noticed.

The coverage run starts a test process for every core, and many of the tests start a database of about 600 MB. On this computer, with 20 cores and 16 GB, one run was stopped for lack of memory; `npm run test:coverage -- --maxWorkers=7` ran through.

## The workflow of the push with the thread

Green on Linux, Windows and macOS, every job: the build with both stages, the samples, the tests in VS Code, the package alone. What it measured:

| | Linux | Windows | macOS |
|---|---|---|---|
| An edit on 200 tables gives checked names after (six edits, limit 1 s) | 0.59 to 0.91 s | 0.50 to 0.79 s | 0.48 to 0.70 s |
| The slowest answer of the language server while the state was built (limit 1 s) | 0.38 s | 0.37 s | 0.30 s |
| A finding after a key in VS Code, snippet of 200 lines (limit 0.5 s) | 0.05 to 0.06 s | 0.05 to 0.11 s | 0.17 to 0.26 s |
| The same before the database had its own thread | | 0.45 s | 2.8 and 4.2 s |

About 0.15 seconds of each edit are the pause after a key. That run held the second, with little room: 0.91 on the slowest edit.

## The second did not hold in the next two runs

The two pushes after it changed no code, a note of the journal and two pages of the website, and the same test failed on Windows in both: 0.78 to 1.22 seconds for an edit, where the run before had 0.50 to 0.79. So the sentence "M8.2-AC-09 holds in the workflow" was written one run too early. One green run of a measurement that has little room proves nothing.

A probe in the server, from the event of the key to the names that are shown, on this computer:

| | Before | After |
|---|---|---|
| The pause after a key | 150 ms | 150 ms |
| Reading the project | 31 to 45 ms | 28 to 31 ms |
| The ledger of the state, asked for every edit | 122 to 127 ms | asked once for a state |
| The run of the parts in the thread of the database | 58 to 70 ms, about 25 calls | 65 to 73 ms, one call |
| Showing the findings | 15 to 107 ms | 19 ms |
| All | about 440 ms | about 270 ms |

Three things cost the time, and none of them was the database:

1. **Every answer of the thread waited for the server.** The run asked the thread of the database for every statement, about 25 times for ten parts, and an answer is taken when the thread of the server is free. That thread was busy with the compile of the project for the findings of `mig compile`, which starts at the same moment. Now the whole run happens in the thread, with one call: the thread loads the code of the run, `part-states.js`, which the build and the npm package have as a file. From the sources, where no such file is, the run asks statement by statement as before; the result is the same.
2. **The ledger of the state was asked for every edit,** two more calls that waited in the same way. It does not change while a state is in memory. The text of the baseline was read from the disk and hashed for every edit too; it is read again only when the file changed.
3. **The names waited behind the compile, and showing them waited again.** With the state in memory the names take a moment. They are worked out and shown now before the compile of the project gets its turn. A state that has to be built or restored takes seconds, and the others go on meanwhile, as before.

The measurement waits half a second before each edit now, so that it starts from a server that has done with the edit before: the compile of the project runs behind the names now, and an author reads a finding before the next key.

## The workflow after it, and the start on macOS

The run of that push: an edit on 200 tables gave checked names after 0.36 to 0.66 seconds on the three systems, every one of the eighteen edits. The second has room now.

One job stayed red: the start of the extension on macOS, from the first snippet that is opened to a language server that answers. Its limit there is 4 seconds since question 140.

| Push | The start on macOS |
|---|---|
| The last three of M8.1 | 2.2, 1.4 s |
| M8.2, the database in the thread of the server | 1.6, 2.8 s |
| M8.2, the database in a thread of its own | 1.7 s |
| The two pushes behind it, and the same job run again | 5.5, 5.8, 4.3 s |

The runner and the version of VS Code were the same in the run of 1.7 seconds and in those above 4. So part of it is the computer. But the names add work exactly then: a snippet is open when the server starts, and the database starts while the editor asks its first questions. On two cores of this computer the first answer came after 0.5 to 0.9 seconds with the names and without them, and the slowest answer of the next seconds took 0.5 to 0.8 seconds with the names against 0.4 to 0.5 without.

Built: a snippet that is open when the names start waits 1.5 seconds for its first check, not the 0.15 seconds of a key. The first answers of the server come first; the names of a snippet take seconds at the first time anyway. What the next runs on macOS show is added to question 140.

## The start on macOS is the computer, not the names

The push with the pause at the start: every job green but that one, 5.0 seconds. So the pause did not help, and the list of the runs by their time of day says why:

| Push | What it changed | The job started (UTC) | The start on macOS |
|---|---|---|---|
| `e27e6e3` | the database in a thread of its own | 05:19 | 1.7 s |
| `a3a1ff1` | a note of the journal | 05:52 | 1.6 s |
| `3f2c145` | two pages of the website | 05:56 | 5.5 s |
| `227bb06` | the run in the thread, the names before the compile | 06:59 | 5.8 s, and 4.3 s when the job ran again |
| `a836816` | the pause at the start | 07:52 | 5.0 s |

Between 05:52 and 05:56 no line of code changed, the image of the runner and the version of VS Code were the same, and the start went from 1.6 to 5.5 seconds and stayed there. The other times of the same jobs did not move: a finding after a key 0.07 to 0.17 seconds, an edit with names 0.36 to 0.69 seconds, the builds green. The table of the section before, which set the names next to the slow starts, read a cause into two runs that happened to be the first slow ones.

The pause at the start stays all the same: it costs nothing that anybody waits for, and on two cores the names did slow the answers of the first seconds a little. The limit of this test is question 140, which has these numbers now. Until the owner decides, the job of VS Code on macOS is red whenever the runners are in this state, and nothing in the repository can change that.

## The state of M8.2

Every criterion is built and held by tests. In the last two runs of the workflow everything of M8.2 is green on the three systems: the tests of both stages, the acceptance tests with the two measurements, the samples, the package, the tests in VS Code with the names. An edit on 200 tables gives checked names after 0.31 to 0.76 seconds there, in 36 edits of two runs. The one red job is the start of the extension on macOS, which is M8.1-AC-13 and question 140.


## Afterwards: basic answers while the state is built

The owner asked on 24 December that the language server answers the basic requests while the state is built: syntax errors and the completion of keywords. Until then the acceptance test asked for hover only. Measured with a real `mig ls` on this computer, between "building" and "checked" of the first state of a process, in 51 to 61 rounds per run:

| Request | The slowest answer |
|---|---|
| A syntax error after an edit | 27 to 71 ms |
| Completion of keys and keywords | 10 to 22 ms |
| Hover | 1 to 3 ms |

So it held already, and no code changed. The acceptance test now types an unfinished statement in every round and asks for completion, with the limit of one second that the hover had. A test of the fast stage holds the names back and shows that the syntax error and the completion arrive all the same. Deliberate breaks that the tests notice: the database in the thread of the server, the names worked out under the lock of the workspace, a pause of 1.5 seconds in the validator and one of 0.6 seconds in the completion.

How the editor shows which of the two states holds was question 147; the owner answered it the same day, see [Answers after M7.5](../decisions/answers-after-m7-5.md).

## A gap of the break series: a built `mig` of the copy loaded the packages of the repository

Found with these breaks. The copy of the repository linked every `node_modules` as a whole. In the folder of the root, the packages of MIG-Ace itself are links to the folders of the repository (`node_modules/@openbrod/migace-core` leads to `core`). So a `mig` that was built in the copy loaded the other packages from the repository, and a break in `core/`, `migql/` or `databases/` was invisible to the acceptance tests and to the tests of the package.

No break of the files was touched by it: the tests of the fast and the slow stage read the sources of the other packages through an alias, and every break that an acceptance test has to notice is in `cli/`. But a break of that kind, written later, would have been "not noticed" for no reason, or worse, the run on the code as it is would have tested the wrong code.

Corrected: the packages are linked one by one. A link that leads to a folder of the repository becomes a link to the same folder of the copy; the packages of a scope and the commands (`.bin`) are folders of the copy, so that a link among them leads into the copy too. Two tests and seven breaks hold it, and a break in `databases/postgresql/src/names.ts` is noticed by the acceptance test of the language server with a `mig` built in the copy.
