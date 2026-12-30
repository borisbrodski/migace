---
type: journal
date: 2026-12-30
---

# M7.22 One session on the primary: the guards of the script

By the coder. Spec: [M7.22](../specs/m7-22-one-session-on-the-primary.md). **The guards of the script, AC-01 to AC-05, are built**; the tester can play T6 against them. AC-06 to AC-10 (the test with two connections, the connection of its own for the migration, the chart, the page) are open.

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

## Tests

- the group "One session on the primary" in `migql/test/script/behaviour.test.ts` (fourteen, in memory; a file of their own would be one more file of the fast stage that starts a database, over the limit of the part), `migql/test/server/one-session-on-server.test.ts` and two more in `waiting-for-a-run.test.ts` (on a server), `StartMigrationTest`, `MigAceCheckTest` and `MainCommandsTest` of the Java runner.
- Run here after the last change of the script: the fast stage of MigQL (2,898), of the command package and of the database package; the whole server stage as a dry run on PostgreSQL 14 (122 passed, before the last two tests were added) and the scenarios of a mistake in both stages; `./gradlew check` of the runner.
- Deliberate breaks: `m7-22-one-session.json`, twenty-one, all noticed. One was not noticed at first: the question before the lock was never reached by a test, because the one right behind the first statements caught the swap; the test now swaps at two places.
- Five entries of older break files had lost their text and are repaired.

## Found on the way

- **The tests that send every statement of a script by hand** took every statement behind an `\if` as one to send. The statement of the new guard ends the run, so the helper leaves it out.
- **The comment of a part** stands before the first statement of the part. The question of the session stands before that comment, so the page of a part in the script reads as before.
