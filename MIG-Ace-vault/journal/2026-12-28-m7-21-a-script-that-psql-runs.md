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

## The workflow

- Part one: run 52209687496 of `084fb04` is green on Linux, Windows and macOS, with every job. The tests on a server, psql among them, ran there on PostgreSQL 15 to 18.
- Before the push of part four, on the computer of the session: the fast stage, the slow stage, all of `migql/test/server` and the 62 scenarios on a server (a dry run on PostgreSQL 14), and `./gradlew check` of the Java runner with part one. The run of the workflow for part four is named here when it is green.

## Not done

Parts two, three and five.
