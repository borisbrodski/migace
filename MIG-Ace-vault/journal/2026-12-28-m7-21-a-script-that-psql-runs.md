---
type: journal
date: 2026-12-28
milestones: [M7.21]
---

# M7.21: a script that psql runs. Part one, the format

The [spec](../specs/m7-21-a-script-that-psql-runs.md) has five parts, and each is a state that the workflow passes. This note has part one: the script format 3. The other parts follow below as they are built.

## What psql does, tried before anything was built

PostgreSQL 14.25 on the computer of the session, `psql -X -f`, each case a file of a few lines.

| Tried | What psql did |
|---|---|
| `\gset` behind a query without a row, with `ON_ERROR_STOP` | `error: no rows returned for \gset`, and it stops with the code 3 |
| `\if :name` on a variable that a column without a value left unset | `error: unrecognized value ":name" for "\if expression": Boolean expected`, and it **goes on** as if the word were false, with the code 0 |
| A column named `?column?` before `\gset` | `error: invalid variable name`, and it stops |
| A text in single quotes with the lines `\if x` and `;` in it | One statement: the lines are text |
| `select a[1:port], a[1:PORT]` on a table with a column `port` | The second slice is empty: psql put its own variable `PORT`, the number of the port of the server, in the place of `:PORT` |
| `E'it\'s; one'`, a text in dollar quotes with `;`, a comment inside a comment with `;`, `a$b$c` as a name | One statement each |
| `create function … begin atomic select 1; select 2; end;` | One statement: psql 14 counts `begin` and `end` of such a body |
| `create rule … do also (insert …; insert …)` | One statement: psql counts parentheses |
| A database with `standard_conforming_strings = off`, then `set_config('standard_conforming_strings', 'on', false)`, then `select 'C:\'` | One statement: psql follows the value that the server reports |

Two things follow. A runner cannot find the end of a statement as psql does without the whole of psql's reading of SQL, which depends on the version of psql and on a setting of the server. And psql changes a statement in one place where nobody looks: `:NAME`.

## The format 3

**A runner reads lines, and the script is written so that psql comes to the same statements.** That is the choice of this part, and everything else follows from it.

- A statement ends with a line that holds `;` alone. A query whose answer is kept ends with a line that holds `\gset` alone. A runner needs to know nothing of SQL to find them.
- Between two statements a line is empty, a line of psql (`\if`, `\elif`, `\else`, `\endif`, `\set`), a line of information (`-- @migace …`), or the first line of a statement.
- A guard is a query with the column `migace_guard`, `\gset`, `\if :migace_guard`, the statement, `\endif`.
- The first lines are `\set ON_ERROR_STOP on` and `\set AUTOCOMMIT on`.
- The script writer makes sure that psql and a runner agree, with two functions in `databases/postgresql/src/psql-text.ts`:
  - `psqlProblem` reads every statement of a script as psql would and refuses the script (`ScriptError`, with the label of the statement) when psql would not take it for exactly one statement: a `;` outside a text and outside parentheses, a backslash outside a text, `:NAME` for a variable of psql or of the script, a text or comment that is not closed, a line that holds `;` alone or starts with a backslash, an empty statement. It is strict where psql is clever: a body with `begin atomic` at the top of the script would be refused. No such statement stands there, see the next point.
  - `psqlLiteral` writes a text of a snippet as a literal. A text with a line that a runner would take for a line of the script is written with escapes, on one line: `E'first\n\\if x\n;\nlast'`. It says the same in every database, and a test sends such a text through the reference runner, through psql and into a row, and reads it back.
- All text of a snippet stands in the script inside a literal that a function of the script runs, with one exception: a statement that the database refuses inside a function, which is `create index concurrently`. Only for that one can `psqlProblem` refuse something an author wrote.

The contract `clients/contract/README.md` is written again for it, and its 83 cases (61 before) describe it: 48 were converted by a script, 13 written again by hand because they were about marker lines, 22 are new.

### Choices of the session in the format

1. **`-- @migace finally` and `-- @migace stored-fingerprint <query>` are lines that only a runner acts on.** The spec lists the lines that stay comments: the format, the fingerprint, labels, the query of the stored fingerprint. `finally` is not in that list. psql has nothing like it: with `ON_ERROR_STOP` it ends at the first error. So the line stays a comment for psql, and the statements behind it run in psql only at the end of a run that went well, where they give an open session back as it was.
2. **The statements that take the mark of `finish` back stand in `\if :migace_veto`, and the line before is `\set migace_veto false`.** psql never sends them. A runner with a caller asks its caller when it comes to that `\if`. The `\if` of the guard is around it, so a runner without a caller now sends the query of the guard, where the format 2 sent neither; that query only reads.
3. **One format number, 3, for a script with phases and for one without.** The number 2 existed to keep a runner of the format 1 from sending the statement that takes back. Now psql itself is kept from it by the variable.
4. **A runner no longer reads the formats 1 and 2.** Nothing was released with them. A script of an older build and a runner of this one do not go together; the message says both numbers.
5. **The attribute `outside-transaction` is gone.** No runner did anything with it.
6. **A runner is stricter than psql in one place.** An `\if` on a variable without a value, or on a word that is neither true nor false, is an error of the run. psql prints an error there and goes on as if the word were false. The script never lets it happen: its guards are functions that return true or false.

## What a run with psql leaves behind (M7.21-AC-03)

The script cannot be made safe without `ON_ERROR_STOP`: a statement outside a transaction that fails would be followed by the statement that records its part as done. So the first lines of the script set it, and `AUTOCOMMIT` with it, because the script needs every statement to be a transaction of its own and a file `~/.psqlrc` can say otherwise.

| What happens | With a runner | With `psql -f` |
|---|---|---|
| A part fails inside the function of the script that runs it | The script records the try, the run and the key `run` as failed, goes through the rest without running it, and its last statement of the run raises the error | The same, row for row: a test compares the tries, the runs, the snippets, the objects, the meta table and the log of the two |
| The statements after `finally` | Sent in any case | Not sent after an error. psql ends, its session ends, and with it the lock of the run, the settings of the session and the temporary functions. Nothing is left to put back |
| A statement outside a transaction fails (`create index concurrently` on rows that are not unique) | The first statement after `finally` records the run as failed, with the part | Nothing is recorded: the run stays `running`, the try `started`. The next run finds the lock free, says `The run before this one ended without a word`, records that run as `interrupted`, takes the invalid index away and builds it again. No installation is broken by it (M7.19) |
| `\i` in a session that stays open, and an error | — | `\i` stops, and the session keeps the lock of the run, the changed search path and limits, and the settings of the run until it ends. The page for hosts says: leave it with `\q` |
| A run that ends well | The session is as before | The same; in a session with `\i`, the settings `migace.*` that the administrator set are empty again |

## The parameters (M7.21-AC-04)

A database cannot list the settings of a session that start with `migace.`: tried with `pg_settings` and `pg_show_all_settings()` on PostgreSQL 14, both show none. So the list `migace.parameters` stays, and an administrator with psql gives it as a runner does: `PGOPTIONS="-c migace.parameters=install -c migace.install=yes"`, or `set` before `\i`.

The script now holds the list against the settings, in both directions, before it changes anything:

- a name of the list that the script does not know (as before);
- a parameter that has a value and that the list does not name: `The setting migace.phase has a value, and migace.parameters does not name it. …`;
- a name of the list whose setting has no value: its setting may be mistyped.

Why not simply take every setting that has a value: `-c migace.phsae=start` would be read as no phase at all, and a run of every phase would drop what the version of the application that still runs needs. With the list, a slip in either place stops the run.

Two things changed for a runner by this:

- A phase that an earlier run left in the session was ignored (M7.8). It is an error now. It cannot happen in a run that ended, because the last statements of the script empty every setting.
- Found by the new rule: the script of a project without phases left a parameter that it did not know in the session, because it emptied only the settings it knew. Its last statements now empty every name of the list first.

## What a runner still does that psql cannot (M7.21-AC-06)

Nothing is lost for a runner: the label of a failed statement, the notices of a long statement while it runs, and the first check with the fingerprint file are tested as before. With psql an administrator has the notices and the error with the number of the line of the script, and not: the first check (psql sends the whole script, which finds nothing to do), the question to a cluster before `finish` goes on, `status`, `check`, and the record of a failed statement outside a transaction. The page [Running the script with psql](https://migace.openbrod.org/docs/host/with-psql/) has the table, and seven of its blocks are what a run of psql printed: `migql/test/server/psql.test.ts` plays them and writes `build/psql-report/transcript.txt`.

psql prints the answer of every statement, and the script has hundreds of `select`. The page gives the command with `-q -o /dev/null`, and then psql prints the notices and nothing else. The other way would be a seventh line of psql in the script, `\o`, which a runner would have to read too. Question 166.

## The fingerprint (M7.21-AC-08)

Every fingerprint changed, because the text of every script changed. The committed value of the bookshop in `tools/fingerprint/`: `s1:dc09f909…` before, `s1:c5e4029f…` with part one. The release files of the bookshop are written again as M7.11 says.

## What was built

- `databases/postgresql/src/script.ts`: `SCRIPT_FORMAT` is 3; `sectionLines` writes the statements, the guards and the lines of the veto; every statement is checked with `psqlProblem`; `literal` is `psqlLiteral`; the rule of the parameters; the end of the script empties the names of the list.
- `databases/postgresql/src/psql-text.ts`, new.
- `databases/postgresql/src/runner.ts`: `readScript` reads lines into a list of things to act on, and `runScript` acts on them with the variables and the branches of psql; `statementsOfScript` gives a test the statements of a script.
- `clients/java`: `Script` and `MigAce` the same in Java, with no dependency as before.
- The fixture of the script of M4.4 in `migql/test/script/fixtures/` has its statements of then inside the lines of today.
- Tests: the cases of the contract for both runners; `databases/postgresql/test/psql-text.test.ts` and `runner.test.ts`; in `migql/test/script/` the texts with lines of the script, the refusals, the parameters; on a server `migql/test/server/psql.test.ts`, eleven tests: psql against the reference runner and against the Java runner on the bookshop from its baseline 1.0.0, an install with and without the permission, a second run, `set` before `\i`, the phases, a failed part, a failed statement outside a transaction, and the page.

## Found while building

- The tests of the scripts cut a script by its marker lines in nine places. They now ask the reader of the runner for the statements (`mainAndLast`, `upTo`, `storedFingerprintQuery` in `migql/test/script/support.ts`).
- Twelve entries of the files of deliberate breaks named code that is gone. Seven are written for the new code, five are gone with what they broke.
- psql before 15 takes comment lines out of a statement before it sends it, psql from 15 on sends them. A runner sends them. The database does the same with both.

## The criteria of part one

| Criterion | State |
|---|---|
| M7.21-AC-01 | Built. The bookshop has one baseline, 1.0.0; the test compares from it, into an empty database with the permission, and a second run. Dry run on PostgreSQL 14 here; the workflow has 15 to 18 |
| M7.21-AC-02 | Built |
| M7.21-AC-03 | Built, and written down above |
| M7.21-AC-04 | Built, with the page and its test |
| M7.21-AC-05 | Built for the Java runner, the start check that migrates, and the commands of `mig`, which all read a script with one of the two readers. The Gradle plugin reads no script: it packs the file |
| M7.21-AC-06 | Built |
| M7.21-AC-07 | Built: the veto as above; the status query is unchanged until part five |
| M7.21-AC-08 | Built |

## The tests of part one, proven by deliberate breaks

In a copy, with `node tools/break-series.mjs`: `tools/break-series/breaks/m7-21-format.json` has 58 breaks of the reference runner, of the reading of a statement as psql reads it, and of the writer of the script; `m7-21-java.json` has 34 of the Java runner. All 92 are noticed. The first run left seven unnoticed, and each said something:

- **A line that starts with `;` and goes on** ended a statement in neither test. The case 83 of the contract has such lines in a text now.
- **The format 2 was refused for the wrong reason** in the Java test: with the format accepted, its marker lines were refused, and the case only asked for a `2` in the message. The cases 19 and 53 ask for the words of the format now.
- **A true answer as `t` or as `true`** makes no difference that a runner can show, because an `\if` reads both. The code that made `t` of it is gone, and the contract says that a runner may keep what its driver hands over.
- **Two conditions of `psqlProblem` could never be false**: a letter `e` and a dollar inside a name never come to them, because a name is read as a whole. They are gone; the break that is left reads a name letter by letter, and is noticed.

Seven older breaks that named the marker lines are written for the new code in `m7-4`, `m7-6` and `m7-8`, and the list of breaks of the script itself has three more, for the rule of the parameters.

## What ran before the push of part one

On the computer of the session, with PostgreSQL 14 for the tests on a server (a dry run: the workflow has 15 to 18): the fast stage, the slow stage (631 tests of the commands, 9 and 35 of the scenarios), all of `migql/test/server` (now 14 files) and the 57 scenarios of a release with a mistake on a server, `./gradlew check` of the Java runner. Not run here: the tests of the package, of the samples, of the Gradle plugin and in VS Code; the workflow runs them.

# Part four: a database that reads a backslash the old way

Built before the parts two, three and five, because it is small and touches the first and the last statements of the script, which every other part builds on.

## Checked first (M7.21-AC-22)

`standard_conforming_strings = off` is taken by PGlite, in which the proof and the editor run, and by PostgreSQL 14 on the computer of the session. The workflow has 15 to 18; the tests on a server run there and say it for each. Nothing was found that refuses it.

With `off` and the script of before, a run failed as question 152 said: the first text of the script with a backslash, a pattern, was read as an escape, and the fingerprint of the run came out empty.

## What was built

- **The session of a run (AC-21).** The second statement of the script keeps what the session had, the third sets `standard_conforming_strings` to `on`. Both stand before the first text with a backslash. The value goes back as one of the last statements, behind the last text with a backslash and before the settings of the run are emptied. psql follows the value that the server reports, so it reads every later statement the standard way too. A test on a server sets a database to `off` with `alter database`, runs the bookshop's script with the reference runner, with psql and with the Java runner, and gets the database and the ledger of a database that reads the standard way; a second session of that database reads the old way before, while a part of the run sleeps, and after.
- **The setting of the project (AC-22).** `postgresql.native-sql.standard-conforming-strings` in `migace.yaml`, `on` by default; `off`, `false`, `on` and `true` are taken. With `off`, a step of a native part has `strings: 'off'` in the plan, and three places read it: the step function of the script, the database of an editor (`part-states.ts`), and through the script the proof of `mig test`. In the script the old reading is switched on for the transaction right before the statement of the part and off right behind it, inside the block that a failure takes back; PostgreSQL's warning for every such backslash is off for that statement, because the build has warned already. A condition of MigQL at a native part is read the standard way: a test has one whose text would not be found the old way.
- **The warning (AC-23).** With `off`, the build and with it the editor name every ordinary text of native SQL that has a backslash, with the way out, a text with `E`. PostgreSQL's own scanner, which the package has, finds the texts (`ordinaryTextsWithBackslash`): a text with `E`, with `U&` and in dollar quotes is none. With `on` nothing is said.
- **The notice of a run (AC-24).** One notice before the first part, where the value of the session at its start differs from the value of the project, in both directions.
- **The pages and the scenario (AC-25).** `native-sql.md` has "A backslash in a text", the first page of the host has "A database that reads a backslash the old way", and `configuration.md` has the setting. The scenario `backslash` of `tests/mistakes/` is a pattern with two backslashes that only the old reading makes one: the part that was to trim the titles of the books found none, and the check behind it fails on an installation with a title that ends with a blank. The repair retires the part and has the pattern in a text with `E`. It plays in the proof and on a server, in all five installations.

## Choices of the session

1. **A run says the notice of AC-24 whenever the two values differ,** also when its script has no native part. The plan does not know which steps are native unless the project reads the old way, and the sentence is true either way. A host sees it once in every run that does something; a start of an application on a database that is up to date sends no statement and says nothing.
2. **The reader of the build knows the standard way alone.** PostgreSQL's parser in the package cannot be told to read the old way. For a project with `off` that means: a text that only the old way can read, such as `'it\'s'`, stops `mig compile` with the message of PostgreSQL, and the message says to write it with `E`. The page says so. The other texts, where both ways find the same end of the text, compile and are read the old way by the database.
3. **A new parameter of the step function with a default.** Only the steps that need it pass it, so the script of a project with the standard reading has the same calls as before.
4. **A new kind of mistake, `backslash`,** beside the ten of M7.18, so that the list of scenarios still has every kind.

## The fingerprint

`s1:c5e4029f…` with part one, `s1:e30bac22…` with part four: the script of every project has the three statements for the session and the notice.

## The tests of part four, proven by deliberate breaks

`tools/break-series/breaks/m7-21-strings.json`, 30 breaks, in a copy: all are noticed. The first run had 32 and left two unnoticed, both of the same kind: the setting was given to the compile of a project in three places, each written out, and only one of them had a test. The three places now ask one function, `compileOptionsOf` in `cli/src/project.ts`, which the test of `mig compile` covers; a setting that is added there reaches the plan of a release for the proof and the parts of a snippet for an editor with it.

## The criteria of part four

| Criterion | State |
|---|---|
| M7.21-AC-21 | Built |
| M7.21-AC-22 | Built; PostgreSQL 15 to 18 are checked by the workflow |
| M7.21-AC-23 | Built. In the editor the warning comes with the other findings of the build of the project; no test of its own drives an editor for it |
| M7.21-AC-24 | Built |
| M7.21-AC-25 | Built |

# Part five: a dry run of the script takes the place of the status query

## What exists

The run parameter `dry_run` (`yes`, `no`). With `yes` the script walks through every statement of itself as in a run, and its functions take another way at five places:

- **The start.** Its first notice says that it is a dry run. It takes the lock of the run in the shared form with one try and never waits; while a run goes on it ends with an error that says so. It reads the ledger and makes none, changes none, and writes no row for a run. Because it has no run in the ledger, every function that asks for the run of the session knows by that alone that nothing is to be written.
- **The read-only session (AC-27).** Right behind the statement that makes the last function, one statement sets `default_transaction_read_only` to `on` for the session of a dry run, and the statements after `finally` give the value of before back, before the functions are dropped. Between the two PostgreSQL refuses every write of the session.
- **A step.** `migace_begin` decides as in a run whether the step is done, and then calls `migace_would_run` in place of starting a try: one line for a part in a phase. The statement of the step finds no try and does nothing, also the one that stands in the script as it is, behind its guard.
- **The objects of `schema/`.** One line for each that would be created, replaced or dropped, and the line of the numbers.
- **The end.** One line that starts with `Dry run` and ends with `Nothing was changed.`

The four functions that write the ledger (`migace_log`, `migace_record`, `migace_running`, `migace_end_try`) return at once in a dry run. That is the first of two walls; the read-only session is the second, and it is the one that does not depend on the script being right.

## What a dry run says, and what it cannot know (AC-28)

| A part | The line |
|---|---|
| done in the ledger, also under a former name | `already done` |
| retired | `retired, never runs: <reason>` |
| to run | `would run` |
| its last try failed, or never ended | `would run again: it failed at its last try`, `would run again: its last try did not end` |
| has a condition, and no part before it would run | The condition is asked as the database is now. Not true: `would be left out as the database is now, because this is not true: <condition>` |
| has a condition, and a part before it would run | `would be tried: a part before it has not run, so its condition is asked when it runs` |

- In a script with phases every line ends with the phase, and a part with steps in both phases has a line for each: the drop of a mandatory column in a `start` part lifts the rule at `start` and drops at `finish`. The status query gave such a part one phase, that of the part, and called it `to run` until its last step was done; after `start` it stood under the wrong phase.
- `verify-before` is not asked in a dry run, and no statement is tried: a part that `would run` can still fail on a row.
- Where a run would stop before its first part, the dry run stops with the same error: a phase that is refused, an empty schema without the permission to install, a ledger of a newer version, a part of the ledger that the script cannot place.
- Two cases end a dry run with a notice and without an error, because a run would go on there: an empty schema with the permission to install (the notice says how many statements of `schema/` and how many objects it would run, and that every snippet would be recorded as included), and a ledger of an older format (a run would bring the ledger to the format of the script first; what it would do then, the dry run does not say from a ledger that it may not change).

## The runner, and the third file (AC-29)

- `migace-runner status` reads the state of the database as before, with the question of the start check, and then sends the script as a dry run without a phase on the same connection. It reads the lines of the parts (`Status.partsOf`) and prints what it printed before: the parts that are left, by phase. Its answer as JSON has the same keys; a part can have the state `left out` now, and `stops` holds the words with which a run would stop.
- `--dry-run` of `start`, `finish` and `migrate` sends the script as a dry run of that phase and prints what it says, where it printed one line and sent nothing before. Its first line says `would change` in place of `will change`. Nobody is asked.
- The file `<script>.status.sql` is gone: `statusQuery` in `script.ts`, the line of `mig compile` that wrote it, its place in the archive of the Gradle plugin and in the README of the download, and the section of the client contract. The contract has the section "A dry run" in its place. The fingerprint file is what it was.
- With psql an administrator gives the setting `migace.dry_run`; the page [Running the script with psql](https://migace.openbrod.org/docs/host/with-psql/) shows it in a block that a test plays.

## A user that may only read, and a replica (AC-30)

Tried on PostgreSQL 14, in `migql/test/server/dry-run-on-server.test.ts`:

| The user | What it sees |
|---|---|
| has `usage` on the schema and `select` on its tables, and the right for temporary objects that every user has unless it was taken away | The dry run, line for line as the owner of the schema sees it. A run of the script with this user fails at its first write with `permission denied` |
| the same, in a database where `temporary` was revoked from `public` | The first line of the dry run, and then: `A dry run cannot be made with the user <user>: it has no right for temporary objects in the database <database>, and a dry run makes temporary functions for its session, as every run does. The owner of the database gives the right with: grant temporary on database <database> to <user>` |
| may not read the ledger | The error of PostgreSQL for the meta table. Not tried in a test |

On a replica that only reads, the script asks `pg_is_in_recovery()` and ends with `A dry run cannot be made on this server: it is a replica that only reads, …`. No test has a replica, so this sentence is read from the code and not seen in a run.

## The session of a dry run, proven by a mistake (AC-27)

`tools/break-series/breaks/m7-21-dry-run-refused.json` puts four mistakes into a copy, each one a place where the script would write in a dry run: a step that starts its try and runs, a retired part that is recorded, a view that is replaced, the mark of the phase `finish`. Its command fails exactly when the output of the tests has the words `in a read-only transaction`, so a break that the series calls noticed is one where PostgreSQL refused the write. The result is below.

**The result:** all four are noticed, which here means refused by PostgreSQL. A step that would have run, a row for a retired part, a view that would have been replaced and the mark of the phase `finish` each ended with `cannot execute … in a read-only transaction`, and the database was as before.

## The tests of part five, proven by deliberate breaks

In a copy: `m7-21-dry-run.json` (33 breaks of the script), `m7-21-dry-run-server.json` (3, with the tests on a server), `m7-21-dry-run-java.json` (10, of `status` and `--dry-run` of the runner), and the four mistakes above: 50 breaks, all noticed. The first run left two unnoticed. One made a real run of a script with phases say the phase behind `already done`, and no test asked a real run for its exact lines there; one does now. The other was no break: the pattern of the lines of a dry run is anchored at both ends, so asking whether it is found is asking whether it matches.

## Choices of the session

1. **A dry run that meets a run ends with an error,** not with a notice: it could not do what it was asked for. `status` of the runner has said before, from the lock, that a run is going on.
2. **`status` sends the dry run without a phase** and sorts the lines by the phase they name. So it does not ask whether a phase would be refused; `start --dry-run` does.
3. **The lines of a dry run are the interface between the script and `status`.** They are described in the contract. A change of their words is a change of the contract.

## The fingerprint

`s1:e30bac22…` with part four, `s1:caddf44b…` with part five.

## The criteria of part five

| Criterion | State |
|---|---|
| M7.21-AC-26 | Built |
| M7.21-AC-27 | Built |
| M7.21-AC-28 | Built. The tests of the status query are those of the dry run now, with its lines; the tests of `status` of the runner pass with lines of a dry run in place of rows of the query |
| M7.21-AC-29 | Built. The download and the Gradle plugin are checked by the workflow; here only the Java runner and the commands of `mig` ran |
| M7.21-AC-30 | Built; the replica is not tried |

# Part three: the last indexes that blocked writes

For a part of the phase `start` in a project with `ha.enabled`; a part of the phase `finish` and a project without rolling upgrades get what the author wrote, as before.

## What was built

- **`unique` in `add column` (AC-17).** Three steps: the column without the word, `create unique index concurrently`, and `alter table … add constraint … unique using index …`. The constraint has the name that `schema/` gives a unique constraint on that one column, and else the name that PostgreSQL would choose (`<table>_<column>_key`). The index is a step outside a transaction with a statement that clears an invalid index away, as every such index of MIG-Ace has: a run that died in the build drops what is left and builds again.
- **A primary key that a part adds (AC-18),** five steps: a check constraint of MIG-Ace that no value of the columns of the key is missing, added `not valid`; its validation, which lets writes go on; the unique index, built while the table is written; `add constraint … primary key using index …`; and the drop of the check constraint. The check constraint is named `<prefix>pk_<table>` and exists only on the way.
- **Native SQL (AC-19).** A statement in the SQL of the database is sent as written. In an editor, a `start` part of such a project gets a warning at the statement when it builds an index and holds writes up meanwhile: `create index` without `concurrently`, and `alter table … add` of a unique constraint or a primary key that takes no index. The words of the statement are read without a parser: comments and texts go first (`index-that-holds-writes-up.ts`).
- The editor and `mig compile` say for the two new forms what the script holds in place of what the part says, with the words that the website page has.

## Measured (AC-18, AC-20)

PostgreSQL 14 on the computer of the session, a table of a million rows, the older version of the application writing one row after the other all the time. `migql/test/server/indexes-while-writing.test.ts` has the three cases and prints these lines.

| The part | Its steps | The longest wait of a write for a lock |
|---|---|---|
| `add column code text unique` | the column 1 ms; the unique index 186 ms; the constraint that takes it under 1 ms | 0 ms |
| `add constraint pk_shop_book primary key (id)`, where `id` is not mandatory yet | the check constraint 2 ms; its validation 37 ms; the unique index 327 ms; **the key that takes the index under 1 ms**; the drop of the check constraint under 1 ms | 0 ms |
| a native `create index` on `lower(note)`, without `concurrently` | one statement | 306 ms: the whole build |

The number that AC-18 asks for is the fourth step of the second row: with the mandatory rule proven by the check constraint, the statement that makes the key keeps writes waiting for less than a millisecond. The review measured 34 ms for the same statement without the check constraint, growing with the table, and 0.4 ms with it, on PostgreSQL 16.

## Choices of the session

1. **The check constraint of a primary key is always made,** also where every column of the key is mandatory already. The build does not know the database, and for a mandatory column the two statements cost a short look at the table.
2. **`add column … primary key`** in one statement is left as written. A new column that is the key of a table with rows needs a value for every row first, which is more than a form of the same statement.
3. **The warning of AC-19 reads words, not SQL.** A statement that hides its first words, such as one inside a `do` block, gets no warning.

## The tests of part three, proven by deliberate breaks

`tools/break-series/breaks/m7-21-indexes.json`, 29 breaks, in a copy: all are noticed. The first run had 30 and left three unnoticed, all in the reading of native SQL. A guard that the statement starts with `alter table` could never decide anything, because every word that is looked for comes behind `add`: it is gone, and with it a text in a comment was found, which the tests then caught. And no test had a text in quotes with one of the words in a place where it counts; two do now.

A series works in a copy without the website, so the test that holds the words of the notes against the page is not in its command.

## The criteria of part three

| Criterion | State |
|---|---|
| M7.21-AC-17 | Built |
| M7.21-AC-18 | Built, with the number above |
| M7.21-AC-19 | Built |
| M7.21-AC-20 | Built: three cases, one for each of the criteria above |

# Part two: the form of a rename that says what the new column has (proposal, M7.21-AC-09)

Not built yet. The spec asks for the form in the journal before it is built; this is it, with the reasons, so that the owner and the review can say no before code exists.

## What exists to stay close to

- `column-rename: { table: customer, from: mail, to: email }`: an action with three names.
- The parameters of an action are flat: a name, a list of names, a type, an expression, `true` or `false`. A check constraint, an index with its columns and a unique constraint with its name are each more than one value, and a column can have several of each. They do not fit into flat parameters without a new kind of value for each.
- MigQL already has the words for all of it, as statements: `alter table … add column <name> <type> not null default … check (…)`, `create [unique] index <name> on <table> (<columns>)`, `alter table … add constraint <name> unique (…)` and `… check (…)`.

## The proposal: a list of statements under the rename

```yaml
parts:
  - rename-mail:
      column-rename: { table: customer, from: mail, to: email }
      new-column:
        - alter table customer add column email varchar(255) not null default ''
        - alter table customer add constraint ck_customer_email check (email like '%@%')
        - create index ix_customer_email on customer (email)
        - alter table customer add constraint uq_customer_email unique (email)
```

The bookshop's `customer.mail` has a type and nothing else, so its released rename gets one line: `- alter table customer add column email varchar(255)`.

- **`new-column`** (the name is provisional) is a list of statements of MigQL, each written as under `do`. The first is the `add column` of the new column of the rename; every other one is an index or a constraint of that table that names the new column. Anything else in the list is an error of the checks.
- **It reads as what it is:** what an author would write if the column were new. Nothing new is to be learned, the editor completes and checks each line as it does under `do`, and the generator has the code for every line already: a unique constraint becomes an index built without blocking writes and a constraint that takes it, as in every `start` part.
- **An index that computes something, or has a condition,** is not a statement of MigQL today: `create index` names columns only. Such a line is written in the SQL of the database, as a part can be: `- postgresql: create index ix_customer_email_lower on customer (lower(email)) where email is not null`. The build reads its name with PostgreSQL's parser and builds it without blocking writes. Whether MigQL's own `create index` gets an expression and a condition is a question apart, and M7.21 does not need it.
- **Without `new-column`** the rename is the plain one, as before (AC-12).
- **The foreign keys** of the old column are not in the description: the spec lists type, mandatory rule, default, check constraints, indexes and unique constraints. The script copies them from the catalog of the database, as it does today, which reads nothing of `schema/`.
- **What differs from the old column is a change on the way** (AC-14): the type of the `add column` line is held against the type of the old column when the part runs, and another type stops the part with a text that says so.

## What the other ways would cost

- **More flat parameters** (`type`, `not-null`, `default`, as `column-ensure` has them): fine for these three, and no way to write a check constraint with its name, or two indexes.
- **Maps under the action** (`indexes: { ix_customer_email: … }`): a new kind of value in the grammar for each of the three, with words of its own that no statement has, and a second place where an index is written another way than under `do`.

## What follows for the rest of part two

`mig make` writes the list from the model of the old column (AC-10); the script builds what the list says and `column-indexes.ts` goes (AC-11); a rename without the list in a project with rolling upgrades is an error for a new snippet when the column has an index or a constraint, with a quick fix that writes the list (AC-12); the refusal of a check constraint and of a computed index goes (AC-13).

# Part two: built

The form is the one proposed above. Nobody had answered the proposal when the building started; the owner's word was to implement the specs, and the review can still say no to the name `new-column`, which stands in one place of the grammar.

## The form, as built (AC-09)

- `new-column:` is a key of a part, beside `column-rename`. Its value is a list. An item is a statement of MigQL, written as under `do`, or the SQL of one database under its name: `- postgresql: create index …`.
- The first item is `alter table <table> add column <to> <type>`, with `not null`, `default`, `check (…)` and `unique` where the column has them. Every other item is `create [unique] index`, `alter table … add constraint … unique (…)` or `alter table … add constraint <name> check (…)` of the same table that names the new column. The checks of MigQL say so at the item (`migql/src/validation/new-column.ts`).
- A foreign key and a primary key in the list are errors with their reason. A check constraint of the list needs a name: the names between the two phases follow from it.
- SQL of the database is one `create index` on the table, or one `alter table … add constraint <name> check (…)`. The second came with `mig make`: PostgreSQL stores the check of a `varchar` column with casts that MigQL does not read.
- An item that YAML would read another way stands in a literal block, `- |`, and the editor has the quick fix for it. For the lexer a list of statements was new: a context of the envelope has `statementItems` now.
- The checksum of a part counts the tokens of the list, as it counts everything of a part that says what the part changes.

## What the script builds (AC-11, AC-13, AC-14)

In two phases, `renameColumnInPhases` in `migql/generators/postgresql/rename-in-phases.ts`:

1. The first step stops for a column of the primary key, a referenced column, an identity and a generated column, as before. With a description it stops too when the type of the description is not the type of the old column. PostgreSQL says how it writes a type only for a column that exists, so the step makes a type of the session with one column of the described type, asks, and drops it. Then the new column, with the collation and the comment of the old one.
2. The function and the trigger.
3. With a description that has an index or a constraint: one step that notes which of those names the table has now, in the comment of the function of the trigger. See "A later release that drops the index" below.
4. Each index and constraint of the list, in the order of the list, under a name of MIG-Ace (`<prefix>n_…`): an index with `create index concurrently`, a unique constraint from such an index, a check constraint as `not valid`.
5. The foreign keys of the old column from the catalog, the copy, the validation of the foreign keys and of the check constraints.
6. The mandatory rule in four statements, where the description has `not null`.
7. `finish`: the trigger and its function go, the default of the description is set, the old column goes, and everything gets its name.

Without a description the column is built alone: type, mandatory rule and default from the catalog, as before, and no index and no constraint. The refusal of a column with a check constraint or a computed index is gone, and nothing is read from `schema/`.

`column-indexes.ts` is gone. Its three parts that are still needed live on their own: `chosen-name.ts` (the name that PostgreSQL chooses), `new-column.ts` (the description as the generator reads it, with the reading of an index in SQL), and `unique-of-schema.ts`, twenty lines that find the name which `schema/` gives the unique constraint of one column, because M7.21-AC-17 says that `unique` in `add column` gets that name.

## Choices of the session

1. **A rename with a description means the same without rolling upgrades.** The plain form is the one statement and a second one, which stops at another type, drops the check constraints, unique constraints and indexes of the column that the description does not name, makes those that it names and the column lacks, and sets the default and the mandatory rule (`renameColumnAsDescribed`). Otherwise the plan that brings a database of the proof to a release (question 151 d, "stays as built": the plain rename) would leave another database than the two phases, wherever the description says something else than the old column has.
2. **A default that the description does not give is the default of the old column.** A default from a sequence cannot be written in MigQL, and a serial column would lose its numbers. So "no default any more" is a part of its own, behind the rename.
3. **The collation and the comment come from the old column,** and so do the foreign keys, as the proposal said.
4. **The rule "a part is done when its last step is done" stays, and holds in every script now,** not only in one with phases. The spec lets it go "where it existed for this reason only". It has a second reason: a part that was edited after it ran has other steps than it had. A released rename that gets its description later is exactly that, in both kinds of project: without the rule, a database that ran the plain rename would run the new second statement, long after, and it would drop every index that a later part gave the column. The test "is done for good as a plain rename too" plays it.
5. **What the author wrote into the description is held to the rules of a part:** an index or a check of the list may call the functions that come with PostgreSQL, and nothing of `schema/`. The other steps of a rename are code of MIG-Ace and are not judged.
6. **A unique index in SQL that is `nulls not distinct` is built plain,** with a warning of the build, as before (M7.17-AC-12): a column that is still empty cannot have it. `deferrable` cannot be written in the list.

## A later release that drops the index (AC-15, question 151 e)

Found while the scenario was written. A release renames a column with an index `ix`, a later release drops `ix`, and a database jumps over both in two phases. In the phase `start` the old column still has `ix`, the new one has its own under a name of MIG-Ace, and the later part drops `ix`: the one of the old column. In the phase `finish` the name was free, so the rename gave its index the name `ix`, and the database had an index that `schema/` no longer has.

Now the phase `start` notes which names of the description the table has when the rename begins. The function of the trigger lives exactly from there to the phase `finish`, so its comment keeps the list, and no table of the ledger is needed. In the phase `finish`, a noted name that the table has no more was dropped by a later part: the rename drops its own one and does not give the name back. An index of the description that the old column never had is not noted, and is kept. `migql/test/script/rename-in-phases.test.ts` plays the jump in one go, in two phases, and with the later parts in the phase `finish`, for an index and a unique constraint.

The other direction is as it was: what a later part made under a name of the description is kept, and the one of the rename goes.

## mig make (AC-10)

`mig make` writes the list when it writes a rename, in every project: the column, then every index, unique constraint and check constraint that names it, each as a statement of MigQL where MigQL reads it and in the SQL of the database otherwise. The round trips of `cli/test/make/round-trip.slow.test.ts` have two new cases, and every case with a renamed column is played a second time compiled for rolling upgrades, where the rename builds the column again from the list.

**The names are those that the things of the old column have.** The spec says "a name for each that follows the rule of names of the project". The project has no such rule that MIG-Ace knows, so this is [question 167](../questions/open-questions.md). With the names of the old column the plain rename and the rename in two phases leave the same database, and a name that `schema/` has changed is a part of its own behind the rename, `rename index` or `rename constraint`, as `mig make` wrote it before. Such a part, and a part that drops an index of the list, waits for the rename: before it, the rename would find the thing gone and build it again.

Not described: a column whose type MigQL does not read. Its rename is written without a list, as before.

## A rename without a description (AC-12)

- **The plan marks it:** `PlanPart.renameWithoutDescription`, for a rename in two phases in a snippet that the HA baseline does not have.
- **`mig test`:** a walk looks at the table before such a part. With an index or a constraint on the column the walk fails with the step `start: a rename does not describe its new column`, the names of what would be lost, and the list that the part lacks, ready to copy.
- **The editor:** the run of the parts in the database of the language server returns the table before such a part (`models` of `statesOfParts`), and the same check gives an error at the action, with the list as data. The quick fix "Write what the new column has" writes it behind the action.
- `mig compile` builds no database and says nothing: it does not know the column. The spec says "an error of the build … when the model before the part shows"; the proof and the editor are the two places that have that model.
- One function makes the message and the list for both: `descriptionFor` in `cli/src/rename-description.ts`, with the code of `mig make`.

## The bookshop and the cases (AC-16)

No release of the bookshop has a rename: its one rename, of `customer.mail`, is in a snippet behind the newest release. It got its list, one line, and needs no `changed`. The list of checksums that never change (`migql/test/plan/checksums-v1.txt`) has the new checksum of that part, and the test beside it names the part as the one whose text changed. `RENAMED_COLUMN_CASES` are played on PostgreSQL with a rename that has its list, with `not null` where the case has a mandatory column.

## The fingerprint

Every script changes once more with part two: the rule of the last step stands in every script now, and the rename of the bookshop has its second statement. The committed values were written again.

## The tests of part two, proven by deliberate breaks

Three files, in copies: `m7-21-rename.json` (69 breaks: the lexer, the checks, the reading of the description, the rename in both forms, the plan, the quick fix), `m7-21-rename-make.json` (22: `mig make` and the shared check) and `m7-21-rename-proof.json` (8: the walk of the proof and the editor). 99 breaks, all noticed. The first run had 100 and left five unnoticed:

- A check constraint of the list that calls a function of `schema/` was only tried in MigQL, where the checks of MigQL refuse the function before the rule of the build is asked. The test has one in the SQL of the database now.
- A finding with an empty list got no test: the quick fix would have written `new-column:` without an item.
- `mig make` had no index on plain columns with a condition in its test, which MigQL cannot write, and no column whose type MigQL does not read.
- The walk of the proof kept the table before the part, and the table behind the first statements of the part says the same: the phase `start` leaves the old column as it is. The code looks at the one table that it reads anyway, and the break is gone.

The stale entries of older files were repaired or removed: 45 of `m7-17.json` whose code is gone with the reading of `schema/` and with the refusals, three of `m7-12-phases.json`, two of `m7-21-indexes.json`, one each of `m7-9-commands-and-walks.json` and `m8-2-names.json`, and two of the built-in list.

## The criteria of part two

| Criterion | State |
|---|---|
| M7.21-AC-09 | Built: proposed above, then built as proposed |
| M7.21-AC-10 | Built, with the names of the old column; question 167 |
| M7.21-AC-11 | Built. `column-indexes.ts` is gone; the rule of the last step stays, see the choices |
| M7.21-AC-12 | Built: `mig test` and the editor, with the quick fix |
| M7.21-AC-13 | Built |
| M7.21-AC-14 | Built. Another type stops the part; a default, an index, a check and the mandatory rule may differ |
| M7.21-AC-15 | Built: the proof names the index that is missing, and the jump over a rename and a later drop passes in one go and in two phases |
| M7.21-AC-16 | Built: the bookshop has no released rename; its one rename and the cases have the new form |

## The workflow

- Part one: run 52209687496 of `084fb04` is green on Linux, Windows and macOS, with every job. The tests on a server, psql among them, ran there on PostgreSQL 15 to 18.
- Before the push of part four, on the computer of the session: the fast stage, the slow stage, all of `migql/test/server` and the 62 scenarios on a server (a dry run on PostgreSQL 14), and `./gradlew check` of the Java runner with part one. - Part four: run 52215738596 of `d5da01d` is green on Linux, Windows and macOS in every job but one: the tests in VS Code on macOS failed at the limit of two seconds for the start of the extension, which is question 160 and no part of this change. That job was started again and passed: the run is green in every job with its second try. The tests on a server, with a database set to the old reading, passed on PostgreSQL 15 to 18.
- Before the push of part five, on the computer of the session: the fast stage, the slow stage, all of `migql/test/server` (14 files) and the 62 scenarios on a server (a dry run on PostgreSQL 14), `./gradlew check` of the Java runner, and the unit tests of the Gradle plugin. Not run here: the builds of the plugin with Gradle TestKit, the samples with the download of the runner, and the tests in VS Code; the workflow runs them.

- Part three and the repair for Windows: run 52232456034 of `d1b1bce` is green on the three systems with its third try; the two tries before failed in one job, the tests in VS Code on macOS, at the limit of two seconds for the start of the extension (question 160).
- Part two, with the repair of the scenario of the Gradle plugin, the last commit of the milestone: run 52243896417 of `f240177` is green on Linux, Windows and macOS, in every job.

## Not done

Nothing of the spec. The tests of the testing agent for M7.21 are not the coder's.

## A red run, repaired

Run 52222404630 of `4e93c92` (part five) was red on Windows in one test: the blocks of the page for psql that end with `CONTEXT: … line 6 at RAISE` were not found in what psql printed. Part five had made the number of that line a placeholder, and looked for it at the end of the line before the carriage return of Windows was cut off. The test cuts first now. The small set of `test:change` cannot see this: it runs no test on a server, and no Windows.
- Part two: the small set had no row for `migql/schema/`, for the expected effects of a construct and for `migql/src/api.ts`; the table of `tools/test-change/test-change.mjs` has the three rows now.

## A second red run, repaired

Run 52239185734 of `57ebe0a` (part two) was red in the builds with Gradle TestKit, and green in everything else that had finished: the tests in VS Code and the samples on the three systems, the package, and on Linux the coverage run, the tools, the acceptance tests, the Java runner and the tests on a server with PostgreSQL 15 to 18. The scenario of the Gradle plugin breaks the bookshop by giving its rename another target, `to: e_mail`, so that the proof fails. The rename has its list now, and the list still said `email`: the checks of MigQL refused the snippet, the build stopped at `migCompile`, and `migTest` never ran. The scenario changes both places now. Played by hand with the built `mig` on a copy of the bookshop: `mig compile` passes, and `mig test` ends with "Not proven", which is what the scenario asks for. The builds with TestKit run only in the workflow: they download Gradle, and this computer is short of disk.
