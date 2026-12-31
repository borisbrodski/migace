---
type: journal
date: 2026-12-31
---

# M7.31 An older script and a newer database

By the coder. Spec: [M7.31](../specs/m7-31-an-older-script-and-a-newer-database.md). **Done: AC-01 to AC-06.** Run 52883789672 of `0c224df` is green on Linux, Windows and macOS, with every job; the tests on a cluster passed in Docker (k3s v1.34.1, 36 tests, among them "A rollback before finish" for each of the three ways). One case is not reached, and it is the second play of the tester as the tester played it: two builds that no release has and that differ in a view alone. Question 172.

## What a run asks first

One statement of the script, behind the lock of the run and before the statement that brings the ledger to the format of the script: `furtherSection` in `databases/postgresql/src/script.ts`. It reads the meta table and the ledger and changes nothing. A database has been further than the script when one of three things holds.

| Sign | What is asked | Whose rule |
|---|---|---|
| The database names this script as older | The key `releases` of the meta table has the fingerprint of the script, or its release | AC-01 |
| The ledger has a snippet that the script never had | A part with the state `done`, or a snippet with the state `included`, whose `uid` is not in the list that the script carries: its snippets and its archived ones | AC-01 |
| A later release has started a rolling upgrade from this release | The key `phase` is `started` or `finishing` at another fingerprint, and the release that the database is finished at is the one of this script | the coder's addition |

- **Two exceptions of the first sign.** A script whose fingerprint the database holds is not older, also when the database names that fingerprint among the releases before: a release without a change of the schema has the script of the release before it, and the list has both. And a script that itself names the fingerprint of the database among the releases before its own is the newer one: a release that takes a change of a view back has, byte for byte, the script of the release before the change, so the database knows that fingerprint as older and is wrong about it.
- **The third sign is not in the spec.** A release that changes only views, functions or triggers leaves no snippet in the ledger, and its phase `start` leaves the keys `release` and `releases` as they were, so that the instances of the release before go on. Without the third sign, a whole run of the release before on such a database ran, dropped the views that the phase `start` had created, and stored `finished` at its own fingerprint: the upgrade was taken back and the new pods failed their check. The tests showed that this happened before M7.31 too, also where the new release had a snippet. The same on a database that a later release is finishing.
- **What is not further.** A part of a snippet that the script does not know which was tried and never done: nothing of it is in the database. A ledger of a newer format: the statement behind this one refuses it with its own words, and the tables of such a ledger are not read.
- **Nothing is stored.** The refusal is before the row of the run: no row in the table of runs, none in the log, no key of the meta table. The tests compare every table of the ledger and every view before and after.

The run ends as every refused run does, at its last statement, and gives the session back. The error has the code `MA005`, by which a runner knows this refusal.

## What it says

```text
This database is at release 1.5.0 (s1:c9bd…), migrated on 2026-12-30. This script is release 1.4.0 (s1:02c7…), which is older. Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.
```

```text
This database is at release 1.4.1 (s1:…), migrated on 2026-12-30. This script is release 1.5.0 (s1:…). This database has run the snippet 20260303-0900-hotfix, which this script does not have. That happens when a later build than this one migrated the database, or when a release of another branch was installed that was not merged into this one. Start the version …
```

```text
This database is at release 1.4.0 (s1:…), migrated on 2026-12-30. An upgrade to a later release has started on it: s1:…. This script is release 1.4.0 (s1:…), the one that the upgrade started from, which is older. This run changed nothing: MIG-Ace has no way back to an older release. Until the phase finish of that upgrade has run, the version of the application that this script belongs to still works on this database: it checks the database and does not migrate it.
```

- **The second message says two causes, not one.** The spec has "a release of another branch". A snippet that the script does not know is also what a later build of the same line leaves, where the database does not name the script as older: a build between two releases, or a script that says nothing about itself. The message cannot tell the two apart, so it names both.
- **A script that says nothing about itself** is called "a build without a release", and one that no release has "a build after release 1.4.0", as the check says it.
- **The check and the script do not use the same sentence.** The check of M7.24 says "This build is release …, which is older. Start release 1.5.0 or a later one." The script says "This script is …" and adds that there is no way back and that nothing was changed. Both name both releases with their fingerprints and say which is older.

## The Java runner

- `MigrationFailedException.databaseHasBeenFurther()` is true for this refusal. Its message is the message of the script alone: the driver of PostgreSQL puts `ERROR:` before the message of the server, in the language of the server, and the place in the script behind it. The runner has no dependency on a driver, so it asks the exception for the message of the server by name (`getServerErrorMessage`), and takes the text of the driver where there is no such thing. Every other failure keeps the text of the driver, as the pages show it.
- **`migrateIfRequired()`, `migrateStart()` and the runner with `--packed`** make the check after this refusal (AC-03). Where it passes, they say one line and return: "The migration script of this build did not run, and the schema suits this build as it is. …" Where it does not pass, the refusal is thrown, with the failure of the check as a suppressed exception.
- **`status`** prints its first line, the database, and then the message, and nothing else; its JSON has `stops` with the message and `further: true`. **A dry run** ends with the same message and the exit code 1. Its first line "A dry run: …" is not printed by the runner then: the runner prints the lines of a dry run when it has ended, and one that fails prints its error. That was so before.

## What "ends well" is, for each way to run start (AC-04)

A rolling upgrade before its phase `finish`: the release before is meant to run. A pod of it that comes back must not be kept from starting by a refusal that is right.

| Way | What runs when a pod of the release before comes back | What it has to be |
|---|---|---|
| `init-container` | Its init container: the runner with `--phase start --packed` and the script of the release before | The script refuses, the check passes, the exit code is 0, and the pod starts. One line says what happened. |
| `job` | Nothing for a pod. On `helm upgrade` to the release before, Helm runs the Job of `start` of that release; `helm rollback` runs no Job at all | The Job ends with the exit code 0 the same way: otherwise Helm would stop the way back. |
| `manual` | Nothing runs. The init container of a pod waits with the check | The check passes at once, as it did before. A host who runs the script of the release before by hand gets the refusal and the exit code 1: nothing was to do, and a wrong file should not look like a run. |

After `finish` the check fails for the release before, so all of the above ends with the refusal: the init container and the Job fail with the message of the script, and the pod does not start. Before, they failed with the message of the phases ("The phase start of this script … runs on a database that is finished at a release which the script names as compatible"), which did not say that the script is the older one.

**Before M7.31 the init container of an old pod failed in a started upgrade:** the phase `start` of the release before was refused by the rule of the phases, with the exit code 1, and the pod did not come back. The tests on a cluster had no such case: they replaced an old pod only after a `start` that failed, where the runner sends nothing.

**An image of before this version has no guard.** The guard is in the script, and the check after it in the runner. A release that was built with an earlier MIG-Ace runs as it did. The first release that is built with this version is guarded against every later one.

## The check on a replica (AC-06)

The question to the catalog has a second column, `pg_is_in_recovery()`. So it is the first of the two statements of the check that asks, not the `select` on the meta table: a replica without a ledger is told the same, and the texts of the `select` stay what they were.

- A schema that is out of date on a replica gets one sentence before its message: "This server is a replica: it only reads, and it may be behind its primary. The migration script cannot run here. Wait until the replica has caught up, or look at the primary. What the replica holds now: …"
- A replica that holds the fingerprint of the build passes, with no word of it.
- **The lock of a run is not asked for on a replica.** It lives on the primary. A row that says `running` counts there as a run that is going on, where a primary would say that the run ended without a word. Not asked by the criterion.

**The temporary server of the tests has a replica now:** `server.replica()` makes a streaming replica with `pg_basebackup -R`, and `holdBack()` and `catchUp()` pause and resume its replay. The test of the criterion (`migql/test/server/check-on-a-replica.test.ts`) plays what the tester played.

## Tests

- **In memory:** 21 new tests in `migql/test/script/archive.test.ts`, which holds both stops before the first part now: a database that is too old, and one that has been further. A file of its own would have been one more test file of the fast stage that starts a database, and the limit is reached.
- **On a server:** `older-script-on-server.test.ts`, the two plays of the tester and a database of another line, each with the runner, with `psql` and with the library; the rolling upgrade before and after `finish`; `status` and a dry run. `check-on-a-replica.test.ts`. One test of the replica in the tests of the temporary server.
- **The scenarios of a mistake:** every installation of every scenario ends with a rollback of the application: the script of the release before the mistake on the database of the repair. It is refused, the schema is still that of the repair, and the check of the repair passes.
- **On a cluster:** the scenario "A rollback before finish" in `tests/cluster/ways.test.ts`, for each of the three ways: `helm upgrade` back to the release before, while a client reads and writes. The pods of that release become ready, the client sees no error, the database stays started at the new release with no run more, and the way forward works after it.
- **Java:** `StartMigrationTest`, `MigAceTest`, `MigAceCheckTest`, `MainCommandsTest`.
- **The sample:** the rolling upgrade of the Spring Boot sample on a real PostgreSQL (`tests/samples/rolling.test.ts`) starts an instance of the first release that migrates at its start, which is the third play of the tester: before `finish` it starts and says that its script did not run, and the phase `finish` of the second release runs after it, which it only does on a database that is still started; after `finish` it does not start, with the message of the script.
- **Two tests of before ran an older script on a newer database** and were corrected: the test of the notice about a backslash sent a script with one snippet to a database that had run two; and the test of two runs at the same time on a server sent a script with a second snippet alone to a schema that had run the first. The small set of tests saw the first, the tests on a server the second.
- **The page of the messages is held against the script as the build writes it:** `tools/website/messages.test.ts` reads the committed script of the bookshop too. The writer puts the refusal together from pieces of its own, and only the built script has the text as a run says it.
- Deliberate breaks: `m7-31-an-older-script.json`, thirty-three, all noticed. Three entries of older files had lost their text and are repaired.
- Run here before the push: the lint, the fast stage (4,708 tests), the slow stage (714), `./gradlew check` of the Java runner, the stage of the samples (23), and the whole server stage as a dry run on PostgreSQL 14: 148 tests of the language package, 8 of the temporary server, of which the one that asks for PostgreSQL 15 fails here as it must, and the 62 of the scenarios of a mistake.

## What an author meets

A developer who deletes a snippet that no release has, after it ran on the database of the developer, is refused there from then on: the ledger has a snippet that the script does not have. The same after a change of branch. Before, such a script ran and left the tables of the other branch where they were. The database is in a state that no script of this line leads to, so the refusal is right; the way out is a new database. No parameter switches the refusal off, because the spec has none.

## The lint and the folder of the tester

`npm run lint` failed on `tests/field/ground/load.mjs`, a script of the tester of 30 December, which uses `fetch` and `setTimeout` without naming them for the lint. A push of `tests/field/` alone runs the reduced workflow, which has no lint, so nobody saw it; the next full run would have been red. The folder is out of the lint now (`eslint.config.mjs`), as it is out of the rules for the tests since M7.27: the scripts of the tester are no code of the product, and the coder changes nothing there.
