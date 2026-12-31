---
type: journal
date: 2026-12-31
---

# M7.28, part one: what breaks an upgrade

By the coder. Spec: [M7.28](../specs/m7-28-the-second-test-round.md). **Built: AC-01, AC-02 and AC-03.** AC-02 is built as one wait and not as tries, for a reason that the review should look at; it is under its heading below.

## AC-01 A repaired part of several steps

### What a run does now

A step of a part counted as done when the ledger had it done, whatever text it had. So the repair of a part that had stopped at its second step ran its own second step on what the first step of the old text had left.

Now, in `migace_begin` of `databases/postgresql/src/script.ts`:

- **A part whose last step is done is done,** in any text. That is as before: an edit reaches no installation where the part ran to its end.
- **A part that stopped before its end, and whose tries had another checksum than the script has, starts again at its first step.** A step counts as done only when the text of the script did it: a done row of that step behind the last try of another text. The run says so in one line, `<snippet>, part <part>: starts again at its first step: it stopped before its end in another version than this script has (ran v1:…, now v1:…)`, and the log has the event `starts again`.
- **The last text that ran is the one that counts.** A text that the part had first and that is taken up again, after another text ran a step, starts again too.
- **A part whose tries had the same checksum goes on where it stopped,** as before.
- **A part that failed at its first step left nothing.** It runs with the text of the script and nothing is said.
- **A part with `batch`** whose text changed starts at the first row: the portions of the other text are forgotten. Portions that the text of the script made itself are kept, and the next run goes on behind them.
- **An install is not touched by this.** There a step is a statement of a file of `schema/`, each with a checksum of its own, and an install goes on at the statement that failed. Two tests of the install found that.

### What is undone, and how

A step of a construct can say what takes it away again: `undo` of a step (`Step` in `migql/generators/postgresql/statements.ts`, `PlanStep.undo` in `core/`). The first step of a part carries the undo of every step of the part. When the part starts again, the run undoes the steps that the other text had done, the last one first, each by what the step of that number says in the script of today. Then the first step runs.

- **Why the last one first:** a constraint goes before the index that it took, and a trigger before its function. The first design cleared each step when it was reached, the first one first; a unique constraint that held its index stopped it.
- **Why only the steps that the other text had done:** what stands under the name of a later step was not made by this part. A test has a check constraint under the name that the unique constraint of the part wants: it stays, and the part fails there as before.
- **By the names of today.** The script does not know the text of before. A repair that keeps the names of its things is undone exactly. A thing that the text of before made under another name stays, and the proof names it.
- **An undo that the database refuses** is a failure of the part, recorded as one, with the words "what the text of before left cannot be taken away: …". The next run tries again.
- The expected files of the constructs show the undo of a step in lines `-- undo: …`.

| Construct | Step | Undo |
|---|---|---|
| `constraint-add-foreign-key`, `constraint-add-check` | add the constraint, not valid | drop the constraint if it is there |
| `column-set-not-null` | add the check that stands for the rule | drop that check |
| An index built while the application writes | create the index | drop the index if it is there, as after a try that did not end |
| A unique constraint in a `start` part | the constraint takes its index | drop the constraint |
| `add column … unique` in a `start` part | add the column | drop the column: it is new, and no version of the application wrote to it before the part ended |
| A primary key in a `start` part | the check that stands for it; the key that takes its index | drop the check; drop the key |
| `column-rename` in two phases | the new column; the function of the trigger; the trigger; each unique constraint of the new column | drop the column, with all that was built on it; drop the function; drop the trigger; drop the constraint |
| `column-rename` with `new-column`, without rolling upgrades | the rename | the column gets its old name again, where the rename was made and the old name is free |

**What has no undo:** a validation, `set not null`, the drop of the check of `column-set-not-null`, `drop not null` and `drop column` of a drop in two phases, the copy of a rename, and every part of one statement. A native part is one statement: nothing of it is left when it fails. The spec speaks of "a native part of several statements"; MigQL has none (question 43 is open), so nothing was built for it.

**One choice to look at: the new column of a rename is dropped.** A rename in two phases takes a column of the new name that is there already, when it is empty: the author may have added it by hand, with a check that MigQL cannot write. When such a rename starts again, the column goes and comes back as the rename builds it, without what the author had given it. The values are safe: they are those of the old column, which every version that can run has written to. The other way would be to keep the column and empty it, which is a write of the whole table. The proof plays the broken installation at every step, so an author sees it before a release.

### The proof

`proveBrokenInstallations` of `cli/src/release-proof.ts` played an installation on which the repaired part had failed at its first statement. For a part of several steps it now plays one installation for each step: the steps before it run with the text of the release, and the statement of this one is another, which fails. The report names the step: `broken at <snippet>, part <part>, step 2 of 2: …`.

- **The story of the tester with the script of before the change,** a repair that names another table: the upgrade of the installation that is broken at the second step would have failed at the validation, as on a real server.
- **A repair that gives the constraint another name:** that upgrade fails at the comparison, with `unexpected  check constraint orders.ck_orders_total`. A test holds it.
- Three scenarios of `tests/mistakes/` have a part of several steps at which the mistake happens. Their proofs make one upgrade for each step now, and all pass.

### The scenario and the page

`tests/mistakes/scenarios/foreign-key-wrong-table/`: a book knows its newest review, and the foreign key names the table of the books. A book with a review stops the validation. The repair edits the part. On a real PostgreSQL the broken installation is freed by one run of the repair and ends as an installed one; the transcript has the line of the new start.

- **The lucky installation needs more than the edit.** A shop without reviews validated the wrong foreign key. An edit does not reach it. The repair of the scenario has one more part, native, that makes the foreign key again where it names the wrong table. That is what a team has to do, and the page says so.
- The page "A release shipped a mistake" has the section "A part of several steps": when a part starts again, what a repair has to look like (keep the names), the lucky installation, and the table of what is undone. Two of its blocks are held against the scenario: the lines of the run, and the lines of the proof.
- The sentence of the page, "one run of the script goes on at the part that failed, with the corrected text", is true now for a part of several steps.

### Tests and breaks

- `migql/test/script/behaviour.test.ts`: twelve, the group "A part of several steps that was repaired after it stopped half-way". `data-parts.test.ts`: two for `batch`. `rename-in-phases.test.ts`: two. `test/generator/postgresql.test.ts` and `test/plan/ha-columns.test.ts` hold the undo of each construct.
- `cli/test/broken-proof.slow.test.ts`: two.
- Deliberate breaks: `m7-28-a-repaired-part-of-several-steps.json`, thirty. Nine entries of older files had lost their text and are repaired.

## AC-02 An index that waits for a transaction of another table

The criterion asks that a statement outside a transaction which ends by the limit of a lock "is tried again like every other step". **It is built as one wait, not as tries, and that is a reading of the criterion for the review to look at.**

- **Why not tries.** A step inside a transaction is tried again by a loop of the function of the script. A statement outside a transaction cannot stand in a function: PostgreSQL refuses `create index concurrently` there. It is a statement of the script itself, and a script that `psql` runs has no loop. And a new try would build the whole index again, to wait at the same place.
- **One wait with the patience of all the tries.** Before such a statement the script sets `lock_timeout` to no limit, which is the default of `lock_attempts`, or to the tries times the limit of one wait, with the pauses between them (`migace_outside_begin`). Behind it the limit of the run holds again. The lock of such a build lets the application read and write, and its wait for old transactions blocks nobody, so the reason for short waits does not hold here.
- **The line before the wait, not every minute.** A session that waits in one statement says nothing, and the run has one session. Before the statement the run says which sessions of the database have a transaction open, with process, user, application and since when (`backend_xmin` and `backend_xid` of `pg_stat_activity`, as far as the user may read them), and the log keeps it under `waits for`. When the wait gave up, the try names those that are open then.
- **The outcome.** A statement that fails outside a transaction fails where the script can record nothing: the database gives its error to the runner alone. So the runner tells the script, before the lines behind `-- @migace finally`: `select set_config('migace.error_code', …), set_config('migace.error_message', …)`. That is a new rule of the client contract, with two cases of its own, and both runners follow it. The last statements of the script then give the try its code and its message, take away what the statement left, and tell a wait that reached its limit (the error 55P03: outcome `gave up at a lock`, state `no lock: <part>`) from a failure. A run that gave up there breaks no installation, as for a step inside a transaction.
- **What the statement left, twice.** The last statements of the script take the invalid index away at once, with the limit of one wait. Where they cannot, because another session holds the table, the index stays, and the next try takes it away first: a statement outside a transaction clears what a try before it left, one that did not end and one that failed. A test on a server found the gap: a writer on the table, a give-up, and a next run that met the index.
- **`psql`** ends at the first error and sends nothing more. There the run stays "ended without a word", and the next run takes the invalid index away before it builds it again, as before. The wait itself is the same with `psql`.
- The format of the script is the same: a runner of before sends no such word, and the script then does what it did.
- **A failure that is none of a lock** (the third point of the criterion) is recorded the same way: a unique index over two equal values has the try `failed` with the code 23505 and the message of PostgreSQL, and no invalid index is left.

Tests: three on the script with a session that is led by hand (`migql/test/script/behaviour.test.ts`), two on a real server with a reader on another table (`migql/test/server/indexes-while-writing.test.ts`): the build waits three seconds with a limit of one second and is built; with two tries of a second it gives up, the run is not failed, the try names the reader, and the next run builds the index. The page of running migrations has the section "An index that is built while the application writes".

## AC-03 What is left beside the parts

A runner that was stopped behind its last part had left the triggers of `schema/` and the fingerprint undone, and `status` said "Nothing is left to run".

- **The dry run of the script** ends with "nothing is left to run" only on a database that holds the fingerprint of the script; in a script with phases, on one that is finished at it. Where no part would run and an object of `schema/` would change, its last line says so, and where only the fingerprint would be stored, it says that.
- **`status`** reads the lines of the dry run about the objects too, and the meta table tells it whether the database holds the fingerprint. It names the objects that would change, behind the parts that are left or in place of them, and its JSON has `objects` and `fingerprint-to-store`.
- **A new build whose parts are all done has work left:** the fingerprint. That is true of every build that changed a description only. `status` said "Nothing is left to run" there too.
- Tests: the play of the tester on the script (a run whose session ends behind its last part), the two cases of the criterion in `MainCommandsTest`, and the dry run of a script with phases.

Deliberate breaks of AC-02 and AC-03: `m7-28-a-wait-outside-a-transaction-and-what-is-left.json`, thirty-six. One was not noticed at first: a session without a transaction that is named among those the build waits for. The test on a server has such a session now. Four more entries of older lists had lost their text and are repaired.

## Two tests of before that described the old behaviour

Found by the whole server stage, not by the small set: `hard-cases.test.ts` held that an index build obeys the limit of one wait while it waits for an older transaction (M4.4-AC-18). It holds now that the build obeys that limit with one try, gives up there, and is not a failed run; without a limit of tries it would wait. And the test of a session that is used again expects the failed try, with its code, where it expected a try that had not ended.

## Run here before the push

The lint; the fast stage (4,260 tests of the packages, 438 of the tools, 14 of the editor, 22 acceptance tests); the slow stage (669 of the command package, 9 acceptance tests, 42 of the scenarios); `./gradlew check` of the Java runner; and, after the last change of the script, all 378 tests of the script, the whole server stage as a dry run on PostgreSQL 14 (147 tests of the language package) and the 68 tests of the scenarios on a server.

## The workflow

Run 52895440280 of `c0b5d4a`, the commit of part one, is green on Linux, Windows and macOS. Run 52961804762 of `d8131a7`, which has the last commit of the milestone (`a5770e2`, AC-07), is green on the three systems too: the milestone is done. Question 174, whether the bookshop keeps both functions, stays open and changes no criterion.

