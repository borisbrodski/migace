---
type: journal
date: 2026-12-30
---

# M7.22 One session on the primary: the guards of the script

By the coder. Spec: [M7.22](../specs/m7-22-one-session-on-the-primary.md). **The guards of the script, AC-01 to AC-05, are built** (commit `9a3f85a`); the tester can play T6 against them. AC-06, the test with two connections, is tried, and by its result nothing of it is built. AC-07, the connection of its own for the migration, is built in the Java API. AC-08, AC-09 and AC-10 (the chart, a test of the check, the page) are built too. The milestone is done when the workflow of its last commit is green.

## What the script does now

| Criterion | Where in a run | What it says |
|---|---|---|
| AC-01 | The second statement; the first only tells the session the fingerprint of the script | "This server only reads: it is a replica, and a migration needs the primary …" It is the one check of every run; the dry run had one of its own, which is gone. |
| AC-02 | Before the lock | "Another run of a migration script works in this same session of the database …" The run asks `pg_locks` whether its own backend holds the lock of this schema already. |
| AC-03 | Behind the statement that notes the session, before the lock, and before every part | "This statement reached another session of the database than the statements before it …" |
| AC-04 | In a part | "This statement reached a server that only reads, a replica … PostgreSQL said: cannot execute … in a read-only transaction" |
| AC-05 | While a run or an instance waits for the lock of a run | "… The session that holds the lock (process 4711) has been idle for 5 minutes: the run may be over, and its lock left behind in a pooler …" |

### AC-01

Tried by hand on a real replica of PostgreSQL 14 (a primary, `pg_basebackup -R`, a second server): `psql` ends at line 16 of the script of the bookshop with the message, for a run and for a dry run, and the replica holds no advisory lock afterwards. The first try of this was made with a build of before the change and showed what the criterion replaces: the run failed at `CREATE FUNCTION`, after it had asked for the lock. The tests in memory have no replica; there the session is told that it is one, with a function of the same name that stands before PostgreSQL's in the search path. A replica in the server stage needs a second server from the temporary one; that is not built.

### AC-02

A lock that the session held before is not given back by the last statements of the script: the run notes when it took the lock itself (`migace.lock_taken`), and only then releases it. Without that, the refused run would have taken the lock of the other run away.

### AC-03, and what cannot be done

The run notes `pg_backend_pid()` in a setting of its session. The question is a guard of the script, as `create index concurrently` has one: a query whose answer `psql` keeps, and a statement in an `\if` that ends the run with the words. So `psql` and both runners say the same.

- **Why a statement of its own:** a statement of the run cannot say it by itself. In a session that is not the one of the run, the functions of the run do not exist (they live in the session), and PostgreSQL refuses `select pg_temp.migace_begin(…)` before it runs anything.
- **Where it is asked:** right behind the statement that notes the session, where a pooler that spreads statements is caught at once; before the lock; and before every part. Not before every statement: a swap between the question and the next statement of the same part gives the raw message of PostgreSQL. Question 169 (b).
- **The outcome:** nobody can record it. Question 169 (a). The session that finds the swap knows neither the run nor its schema and gets the last statements of the script, which do nothing there; the session of the run keeps its lock and its row `running` until it ends, and the next run records `interrupted`. A test with two real sessions on a server plays all of that (`migql/test/server/one-session-on-server.test.ts`).

### AC-04

A statement that fails with the error 25006 in a run that is no dry run: the try is recorded as failed with that code, the run gets the outcome `another session` and the state `no session: <snippet>, part <part>`, and says at its end that nothing is wrong with the database. The phases refuse only after the outcome `failed`, so this breaks no installation. `MigAceCheck` and `migace-runner status` name the state in words. The tests have no proxy: the part raises the error itself.

### AC-05

- **The words** are one expression of SQL (`holderOfTheLock` in `script.ts`): nothing for a session that works, nothing where the user may not read the state of other sessions, the time for an idle one, and from five minutes on what that may mean.
- **The script** had no line while it waited for the lock of a run. It has one now, in every time of `lock_report` (a minute): "Still waiting for the end of another run of the migration script in the schema …, for …", with those words. `psql` shows it. Tested on a server with a second session that holds the lock and does nothing.
- **The Java check** adds the words to its line of every minute, for an instance and for the runner. It asks the database with the same expression; a test of the script holds the text in `MigAceCheck.java` against it. A database that does not answer the question changes nothing of the line.
- It still waits without a limit.

## AC-06 The test with two connections: it does not find the pooler every time, so nothing of it is built

Played with PgBouncer 1.16.1, the package of Ubuntu 22.04 unpacked into a folder and not installed, before PostgreSQL 14.25; the script is [attachments/2026-12-30-two-connections.mjs](attachments/2026-12-30-two-connections.mjs). The first connection begins a transaction and notes its backend; the second begins one too; both end, the first one first; the first asks for its backend again. Two hundred tries each. "Found" means that the backend changed, or that the pooler refused the transaction.

| Mode of the pooler | Sessions in the pool | Quiet | Under load: ten clients with short statements |
|---|---|---|---|
| none, the server itself | | found 0 of 200 | found 0 of 200 |
| session | 2 | found 0 | not played: the pool is smaller than the load |
| session | 20 | found 0 | found 0 |
| transaction | 1 | **found 0** | **found 0** |
| transaction | 2 | found 197 | **found 53** |
| transaction | 20 | found 198 | found 198 |
| statement | 1, 2, 20 | found 200 | found 200 |

- **No false alarm:** a session of its own, and a pooler in session mode, never look like a pooler in transaction mode.
- **Statement mode is always found,** because the pooler refuses `begin` there.
- **Transaction mode is missed** always with a pool of one session, where every client gets the one backend; in three of four tries with two sessions under load, where the others take the backends in between; and now and then elsewhere.
- **So, by the criterion, the Java runner makes no such test.** A test that says "no pooler" in the cases where the lock of a run is worth least would be believed. What guards a run is what the script does itself: the question before the lock (AC-02) finds the pool of one session when another run is in it, and the question of the session (AC-03) finds a statement that lands elsewhere.
- A pool of one session in session mode serves one client at a time; the test needs two connections and would wait for itself there.

## AC-07 A connection of its own for the migration

`MigAce.forSchema(dataSourceOfTheApplication).migrateThrough(direct).migrateIfRequired()`, and the same for `migrateStart()` and `migrateFinish()`. `direct` is a second data source, whose connection is opened for the run and closed after it, or a connection of the caller, which stays open. The wait for a run of another instance, the lock and the script go through it; the check of the schema goes through the connection of the application, the one that the application will work with. A data source that cannot connect is a failure of the migration that says which connection it was.

- **The name `migrateThrough` is provisional.**
- **An address, a user and the place of a password,** which the criterion names as the other form, are not built: an application has data sources, and the places of a password of the runner (a file, a variable, a command, the keyboard) are parts of the program of the runner, which no application calls. If the owner wants the form, it is a small addition on top.
- Tests: three in `StartMigrationTest`; five deliberate breaks, all noticed.

## AC-08 The chart

The chart had the access of the migration as values of its own since M7.14, `migace.database` with its address, user, schema and the Secret of the password, used by the init container, the Job, the phase `finish` and the pods that wait. What was missing: the example gave the application the address of the migration. Now the application has `database.url`, and `values-pooler.yaml` of the example shows an application behind a pooler whose init container and `finish` connect to the primary. The default values still have one server and no pooler, so both addresses are the same there, and the tests on a cluster run as before. Tests: five in `tools/kubernetes/chart.test.ts`, for the three ways to run `start`.

## AC-09 The check stays as it is

A test on a server holds what makes the check and a waiting instance safe behind a pooler: the question for the lock, read from the source of the Java check, is one statement; it answers at once whether a run holds the lock; and the session that asked holds no lock afterwards, got or not. So whatever session a pooler gives it will do.

## AC-10 The page

`/docs/host/which-address/`, "Which address a migration takes": why one session, a table of setups with the address for each, each message of this spec with what to do, and the wait that does not end. Of RDS Proxy it says what Amazon documents and that it was not tried. Several servers that take writes are named as not supported. It also names the raw messages of PostgreSQL for a swap between two statements of one step (question 169 (b), built as recommended; take it out if the answer is no). The blocks of messages are held against the code; for that, the four texts of the script are one text each. The page for developers "With Spring Boot" says when the connection of its own is needed, and the pages of the chart name the two addresses.

## Tests

- the group "One session on the primary" in `migql/test/script/behaviour.test.ts` (fourteen, in memory; a file of their own would be one more file of the fast stage that starts a database, over the limit of the part), `migql/test/server/one-session-on-server.test.ts` and two more in `waiting-for-a-run.test.ts` (on a server), `StartMigrationTest`, `MigAceCheckTest` and `MainCommandsTest` of the Java runner.
- Run here after the last change of the script: the fast stage of MigQL (2,898), of the command package and of the database package; the whole server stage as a dry run on PostgreSQL 14 (122 passed, before the last two tests were added) and the scenarios of a mistake in both stages; `./gradlew check` of the runner.
- Deliberate breaks: `m7-22-one-session.json`, twenty-one, all noticed. One was not noticed at first: the question before the lock was never reached by a test, because the one right behind the first statements caught the swap; the test now swaps at two places.
- Five entries of older break files had lost their text and are repaired.

## Found on the way

- **The tests that send every statement of a script by hand** took every statement behind an `\if` as one to send. The statement of the new guard ends the run, so the helper leaves it out.
- **The comment of a part** stands before the first statement of the part. The question of the session stands before that comment, so the page of a part in the script reads as before.

## The workflow, and the cluster

Run 52669186259 of `0f06925` is green on Linux, Windows and macOS, with every job. The tests on a cluster ran on the Kubernetes in Docker with the example of the chart as it is now (`npm run test:cluster:docker`): 33 passed, and nothing of the run was left in Docker. A first try of them failed in one file with "Gradle build daemon has been stopped: stop command received" during a build of the sample: the cause was found later the same day, when it happened again with nothing else running. The two files of the cluster tests each stop the daemons of Gradle when their builds are done, and the configuration runs them one after the other. The coder's shell had `VITEST_MAX_WORKERS=8` set, which this computer needs for the other stages, and with it Vitest runs the two files at the same time: the stop of the one hit the build of the other, in two of four runs. Without the variable they passed, 33 of 33, also after the messages of M7.24-AC-12, which two of them quote. The tests on a cluster are run without that variable.
