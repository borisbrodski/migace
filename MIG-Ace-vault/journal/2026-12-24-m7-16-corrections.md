---
type: journal
date: 2026-12-24
milestones: [M7.16]
---

# M7.16 Corrections after the review of M7.12 to M8.2

[M7.16](../specs/m7-16-corrections.md) is done. The workflow of its last commit, `48d7105`, is green in every job on Linux, Windows and macOS.

## AC-03: a phase `finish` says what it did

A run of the phase `finish` that marks the database as finished ends with one more line:

```text
The database is marked as finished at this release, s1:5442…. Instances of an older release cannot start from now on.
```

- **After every phase `finish` that sets the mark,** also after one whose parts ran, not only after one without a part: the mark is the same, and so is what it means.
- **A `finish` without a part** says "No part of the phase finish had to run." in place of "Nothing to do.".
- **Not after a second `finish`** on a database that is finished already: that run marks nothing, and "Nothing to do." is true.
- **Not after a run without phases:** there the application is stopped, and no older instance is locked out.
- **The script names the fingerprint,** not the name of the release: it does not know the name (question 118 d).

Only the script of a project with `ha.enabled` changed. The script of the bookshop is byte for byte what it was.

## AC-02: the generated column is not lost without a word, and no line was built

The criterion asks for a line in the log when a part drops a column on which a generated column is built, because question 133 said that PostgreSQL drops the generated column with it "without a word".

**That was PostgreSQL 14,** the one on the computer of the session, which MIG-Ace does not support. Since PostgreSQL 15 the database refuses such a drop: the generation expression is a normal dependency of the column since then, where it was an automatic one before (the change "Fix bogus dependency handling for GENERATED expressions" of March 2022, which went into version 15 only). Tried on PostgreSQL 18.7, which is the PGlite of the tests:

```text
20260302-0900-a, part change: cannot drop column net of table orders because other objects depend on it
detail: column gross of table orders depends on column net of table orders
```

So on every supported version a generated column is in the same group as a rule, a policy and a trigger with `when`: PostgreSQL refuses the part and names what uses the column. Nothing is lost.

Built: two tests that hold this (`migql/test/script/objects.test.ts`): the part fails and the failure names the generated column; a snippet that drops the generated column first, by its name, and then the column, runs. No line for the log: it could be written on no supported version, and code that no test can reach is not written.

**For the review:** the sentence of question 133 about generated columns is corrected there. If a line is still wanted, for a database older than 15, it needs a decision to support such a database.

**The mistake of the session:** a behaviour of PostgreSQL was written into a question from a try on a version that the project does not support. The server on this computer is 14; what is tried there says nothing about 15 and newer. The PGlite of the tests is 18.7 and is the better place for such a try.

## AC-04: the start check logs its message as one line

`MigAceCheck.verify()` writes the message of a failure to the logger of the platform (`System.Logger`, the name `org.openbrod.migace.MigAceCheck`) at the level of an error, then throws.

- **One line:** line breaks in what a database said become spaces in the line of the log. The exception keeps the message as it was.
- **The program of the runner** (`--check`, `--wait`) prints the message itself and asks again while it waits. It uses the check without the line, or every round of waiting would log an error.
- **The Spring sample** is not changed. Its test now looks for the line: `ERROR … MigAceCheck : The schema of the connection is not at the state of this application: …`. Spring Boot passes the logger of the platform on to its own log. Run here with the staged artifacts: the line is there.
- **The plain Java sample is changed.** Its `main` caught the exception and printed the message. With the line of the check that was the message twice. Now it only ends with the code 1, and its standard error is what the platform prints for a line of the log: a line with the time and the class, then `SEVERE: The schema of the connection is empty: …`. Found by running the samples on this computer; the fast stage does not build them.

## AC-07: the test of two runners says what it needs

`programArguments` of `migql/test/server/java-program.ts` checks that the JAR of the runner and its driver are built, and says in one line how to build them. A test of the fast stage holds the message, with a build folder of its own.

## AC-06: a narrower type in a `start` part

With `ha.enabled`, the editor warns about a part of the phase `start` that gives a column a narrower type, with both types in the message, the sentence that `mig test` decides, and the quick fix that adds `phase: finish`.

- **What "narrower" is,** in `migql/src/validation/narrower-type.ts`: a whole number with fewer bytes; a text with a smaller length, or with a length where it had none; a number with fewer digits before or behind the point, or with a limit where it had none. Every other change of a type is not judged: another kind of type, a type that the editor does not know, a type in quotes. The proof decides those.
- **The type that the column has** comes from the names of the part ([M8.2](../specs/m8-2-names-from-the-state-of-a-part.md)), as PostgreSQL writes it: `character varying(200)`. Without names, for a snippet that waits or is not checked, nothing is said.
- **The statement only.** MigQL has no action that changes a type.
- **When the names arrive, the check is made again without a key.** No code was needed for that: every check of the workspace checks every snippet again, because the snippets of a project know each other (`isAffected` of the index says yes for every file). Two tests hold it, one of them with types that change while the text does not.

## AC-01: a changed view is replaced without `cascade`

`migace_replace_view` dropped the view with `cascade` and created the views built on it again from the definitions that it had read before. A function or a procedure with a body in SQL that read the view went with the cascade: one of `schema/` came back without its permissions, one of an administrator was lost without a word (question 134).

Built: the way of [M7.15](../specs/m7-15-corrections.md)-AC-01, in one function of the script for both cases, `migace_take_away`.

- **What is built on the view goes first,** without `cascade`: the views and the functions and procedures whose body PostgreSQL knows, and what is built on those. `migace_using` lists them, for a whole relation where it listed for a column.
- **Those of `schema/` come back by their own statements,** which stand behind the statement of the view, because an author must define a view before what uses it. The object table keeps their permissions until then.
- **What is not in `schema/` does not come back.** The run names it, and its definition is in the log, under the part `view <name>` of the snippet `objects`.
- **A materialized view built on the view stops the run,** as before.

What changed for somebody who reads the output of a run:

| Before | Now |
|---|---|
| `view v_b: replaced, with the view v_a it is built on` | `view v_a: the views v_b go for a time. Those of schema/ are created again at the end of the run.` and later `view v_b: created` |
| A view of an administrator that is built on a changed view was created again | It does not come back; the run says so, and the log has its definition |
| The numbers at the end counted such a view as replaced | It counts as created |

The second line is a change of behaviour that the criterion asks for: "the definition of an object that does not come back, such as one of an administrator, is written into the log". Before, the run created such a view again from its old definition, which fails when the changed view no longer has a column that it reads, and then the whole run failed.

**The script of every project changes,** so the fingerprint does. The expected script of the bookshop, its committed fingerprint and the fingerprints in its four release files are written again (`GENERATOR_TEST=generate`). For the release notes: a database that was migrated with the script of the version before gets one run that has nothing to do and records the new fingerprint.

The test of the server stage (`objects-on-server.test.ts`) was dry-run on PostgreSQL 14 here, with a configuration without the version check; the workflow runs it on 18.

## AC-08: the fast stage, measured, and what left it

The review found the fast stage at about 17 minutes on two cores, where it was under 5 on 19 December.

**The workflow did not measure the fast stage.** It runs both stages of the packages in one run with coverage, so there was no number for "npm test" on its computer. What its logs have is the time of every test file in that run, on Linux:

| Package | 19 December (`383764e`) | 24 December (`fe1a407`) |
|---|---|---|
| `core` | under 1 s, 5 files, 74 tests | 1 s, 8 files, 124 tests |
| `migql` | 168 s, 70 files, 2,280 tests | 353 s, 90 files, 2,608 tests |
| `databases/postgresql` | 75 s, 10 files, 273 tests | 182 s, 13 files, 341 tests |
| `cli`, fast files | 298 s, 22 files, 525 tests | 1,194 s, 37 files, 913 tests |
| `cli`, slow files | 542 s, 7 files | 912 s, 10 files |
| The whole run with coverage | 385 s | 932 s |

These are sums of the times of the files, measured with coverage, which is slower than a plain run; several files run at the same time, about 2.8 on that computer. So the fast stage of the packages went from about 3 minutes to about 10 there, and four fifths of the growth is the command package.

**Where the time of the command package was** (seconds of one file in that run): `ha-proof` 245, `test-command` 154, `ls-names` 152, `ls-names-server` 133, `archive-command` 110, `released` 90, `make-command` 85. Six of these run whole commands on a project many times, each with databases of its own; `ls-names-server` starts a language server with a database for every test and waits for pauses.

**Moved to the slow stage,** by the rule of the criterion, a whole command with its database or seconds for each test:

- `cli/test/`: `ha-proof`, `test-command`, `archive-command`, `released`, `make-command`, `baseline-command`, `ls-names-server`, each now `*.slow.test.ts`: 207 tests.
- `tests/acceptance/switching`: it follows the whole manual of switching rolling upgrades on a project, 81 s. The scenarios with the built command have a slow stage now, `npm run test:acceptance:slow`, which is part of `npm run test:slow` and a step of the workflow.

No test is removed: a test of the tools holds the list of what went, and that every scenario is in exactly one stage. The 136 commands of the deliberate breaks that name one of these files name the new file, with a configuration that runs both stages (`cli/vitest.both.config.ts`), because one command often names fast and slow files together.

**On this computer** (20 cores, eight test processes): the fast stage took about 5.5 minutes before (the command package alone 129 to 136 s) and 180 s after: `core` 1, `migql` 43, `databases/postgresql` 27, `cli` 65, the tools 6, the extension 1, the scenarios 38.

**Measured from now on.** `node tools/fast-stage.mjs` runs the parts of `npm test` one after the other and writes their seconds to `build/fast-stage.json`. The workflow runs it on Linux before the tests of the tools, and a test there fails when a part is over its limit or the whole stage over 300 seconds (`tools/stages/fast-stage.mjs`). The numbers of the first such run are below.

**The first measurement on the Linux computer of the workflow** (four processors, commit `f2e4615`, the seven files moved):

| Part | Seconds |
|---|---|
| `core` | 1.0 |
| `migql` | 88.1 |
| `databases/postgresql` | 49.8 |
| `cli` | 84.6 |
| The tools | 5.6 |
| The extension | 0.5 |
| The scenarios | 48.1 |
| The whole fast stage | 277.7 |

Under five minutes, but with 22 seconds of room, which the difference between two runs on a shared computer can eat. So two more files left the fast stage, by the same rule: `cli/test/ls-names` and `cli/test/ls-names-ha`, whose tests build a database with the state of a project each and take 3 to 5 seconds each there. On this computer that took the command package from 65 to 30 seconds and the whole stage from 180 to 144.

**The second measurement** (commit `e7fb52d`, the two more files moved) was on a slower computer of the same kind, and it failed the first limits:

| Part | First run | Second run | |
|---|---|---|---|
| `core` | 1.0 | 1.4 | |
| `migql` | 88.1 | 123.4 | the same tests: 1.40 times as long |
| `databases/postgresql` | 49.8 | 67.4 | the same tests: 1.35 times |
| `cli` | 84.6 | 58.3 | two files fewer |
| The tools | 5.6 | 6.8 | |
| The extension | 0.5 | 0.7 | |
| The scenarios | 48.1 | 63.6 | the same tests: 1.32 times |
| The whole fast stage | 277.7 | 321.6 | |

The run with coverage before it took 732 s in the first run and 996 s in the second, 1.36 times as long. So the second computer was a third slower, and on the first one the stage of today would take about 235 seconds. **Under five minutes on a computer of usual speed: yes. Under five minutes on every computer of the workflow: no**, and no move of tests makes that sure, because the next slow computer can be slower still.

**The mistake of the session:** a limit in seconds for a shared computer, set one measurement after the question 140 had shown the same thing for the start of the extension on macOS. One measurement of a time on such a computer is not its time.

**The limits** (`LIMITS` and `TOTAL` in `tools/stages/fast-stage.mjs`), in seconds on that computer. Each is the slower of the two measurements and about a sixth more, so that a slow computer passes and a part that grows by a fifth on a usual one does not go unseen for long:

| Part | Fails above | Measured |
|---|---|---|
| The whole stage | 370 | 278 and 322; the aim is 300 on a computer of usual speed, where it takes about 235 |
| `migql` | 145 | 88 and 123 |
| `databases/postgresql` | 80 | 50 and 67 |
| `cli` | 70 | 58, after the two files left |
| The scenarios | 75 | 48 and 64 |
| `core`, the tools, the extension | 10, 10, 5 | 1.4, 6.8 and 0.7 |

**A third measurement** (commit `48d7105`, the same tests as the second): 195.3 s as a whole, with `migql` 72.6, `databases/postgresql` 41.1, `cli` 35.5 and the scenarios 40.2, on a computer whose run with coverage took 617 s. So three computers of the same kind gave 617, 732 and 996 seconds for the same work, and the fast stage of today takes 195 to 322 seconds on them.

A better way, not built: the tool could first time a fixed piece of work on the computer and judge the stage by that, so that the limit is five minutes of a computer of usual speed, whatever the speed of the one that runs. Question 149.

**What this costs.** The tests of the names of an editor, of the proof with rolling upgrades and of four commands are no longer in every cycle of test-driven work. Who works on one of them runs its file by name, with `--config vitest.slow.config.ts`; the slow stage runs before every push, and the workflow runs both stages with coverage as before.

## AC-05: the pod that was listed as `Error`

The [journal of M7.14](2026-12-23-m7-14-ways-to-run-start.md#more-findings-of-the-runs) assumed that the Java process ends with a code other than 0 on the signal of Kubernetes. Looked into:

- **The process.** The Spring sample, started from its JAR on a database and stopped with the signal `TERM`: it ended with the code **143**, which is 128 and the number of the signal, 15. That is what every Java process does that takes the signal without more: the JVM runs its shutdown hooks and ends itself with that code. It is not killed by the signal, so there is a code and no signal in what the system reports.
- **The cluster.** It stops a container with `TERM` to its first process, after the `preStop` command of the pod, and lists a container that ended with another code than 0 with the reason `Error`. During a rollout the pod is removed right after, so the list shows `Error` only in the moment between the two; that is why it was seen once in a run and not in every run. The two other ways stop the same pods the same way; that they did not show it was chance.

So it was the sample, and the assumption was right.

**Changed:** the sample closes itself down and ends with 0. Spring Boot registers a hook of its own for the end of the process; the sample switches that off, and its own hook closes the application in the same way and then ends the process with the code 0. Only supported classes of Java are used; the other known way reads the signal with a class of `sun.misc`.

**Two tests hold it:** the test of the samples stops the application with `TERM` and reads the code, 143 before and 0 now, and that the pool of connections was closed in order (not on Windows, which has no such signal). The test on a cluster sends `TERM` to the first process of a container of a pod that stays, where the cluster keeps how the container ended: code 0, reason `Completed`.

**The guide** has a section for it, "A pod that is taken away" on the page of Kubernetes: an application has to end with 0 on the signal, why, and how the sample does it. MIG-Ace itself does not depend on it.

## Found on the way: two applications that start at the same time

The workflow of the commit that only moved tests failed on Linux in the server stage: "two applications that start at the same time: one runs the script, the other waits and finds the database up to date". One of the two ended with the message "A run of the migration script on the schema "public" has not ended."

**It is a race of the product, there since M9.2,** and not of this milestone; the run before, with the same code, was green on the three systems.

- Both applications find another fingerprint and send the script. The second one waits for the lock of the first.
- The first one ends its run, and makes the check that ends `migrateIfRequired()`.
- In that moment the script of the second one has got the lock and has started its run, which has nothing to do and ends a few milliseconds later. For those milliseconds the meta table says `run: running`.
- A check that reads the table just then says that a run has not ended, and the first application fails its start.

In a cluster that is a pod that fails once and is started again, so it heals itself, but it is a failed start with an alarming message for nothing.

**Built:** a start that migrates waits for such a run. When the check says that a run, or a phase `start`, has not ended, it is made again after 250 ms, for at most 60 seconds; then the start fails with what the check says. Any other reason fails at once, as before. Three tests of the Java runner hold it with a clock of their own. The test on a real server ran five times here without the failure; before, it failed once in the workflow in some dozens of runs, so that proves little, and the unit tests are the proof.

The time of 60 seconds is a choice of the session: question 148.

## To the look of the review in the afternoon

The [note of the review](2026-12-24-a-look-at-m7-16.md) asks two things.

- **The test of the editor that failed on Windows** in the run of `fe1a407`, "a question about a file is told, with the file", was a mistake of the test, and it is corrected, in the commit of M7.16-AC-01. The test compared the path of a file letter by letter with the path that the language server told. On Windows the library that reads the address of a file writes the letter of the drive small, `d:\projects\…`, where the test had `D:\projects\…`. The code compares nothing of the kind: every listener gets its file from the same function. The test now asks whether the two paths are the same file (`path.relative` is empty), which holds for both spellings. It did not pass by chance in the run after: that run has the correction.
- **The rule of the two stages** in `CLAUDE.md` now says that a cycle of test-driven work runs the group of tests of the code in hand, and the whole fast stage before a commit.

The note counts AC-02, AC-05 and AC-07 as not built. AC-02 and AC-07 are in the first commit of M7.16, AC-02 as two tests and no line of the log, for the reason above; AC-05 came after the look.

## Checks at the end

- Lint: clean.
- The fast stage on this computer: core 124, migql 2,624, postgresql 341, cli 657, tools 184, the extension 14, the scenarios 22; 144 s.
- The slow stage: cli 582, the scenario of switching 5.
- Coverage of both stages, before the tests moved: 4,328 tests, lines 99.17 %, statements 99.11 %.
- The Java runner: `./gradlew check`, 219 tests.
- The samples, with staged artifacts, on the PostgreSQL 14 of this computer: 13 pass.
- The cluster in Docker, the file of the rolling upgrade: 8 pass; the cluster was removed.
- The server stage: the two new tests as a dry run on PostgreSQL 14 here; the workflow runs the stage on 18.
- Deliberate breaks, `tools/break-series/breaks/m7-16.json`: 37, all noticed; one showed a weak check in the test of the message of `finish`, which is sharper now.
- The workflow of `48d7105`: every job green on the three systems.
