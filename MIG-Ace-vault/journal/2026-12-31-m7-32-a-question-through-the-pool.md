---
type: journal
date: 2026-12-31
---

# M7.32 A question through the pool of the application

By the coder. Spec: [M7.32](../specs/m7-32-the-third-test-round-what-breaks-and-what-disturbs.md), AC-13 to AC-16, with [M7.30](../specs/m7-30-a-migration-does-not-go-through-a-pooler.md)-AC-03, which the answer to question 173 set free. The note before this one: [The dry run after an archive](2026-12-31-m7-32-the-dry-run-after-an-archive.md). **AC-13, AC-15 and AC-16 are built. AC-14 is built with a limit that this note names.**

## AC-15 The runner and the library refuse a pooler

The sign of the [trial](2026-12-31-m7-30-a-migration-does-not-go-through-a-pooler.md): when a connection begins, the server tells the driver the number of the process that serves it, and a pooler answers that with a number of its own; the server says who really serves the session.

- **`DirectConnection`** in `clients/java` asks the driver what it was told and the server with `select pg_backend_pid()`, and ends with the error code `MA006` where the two differ. The runner has no dependency on the driver, so it finds `getBackendPID` by its name, on the connection of the driver that a pool of the application wraps. A driver that does not say gives no sign, and nothing is asked.
- **Before the first parameter of a run,** in `MigAce.exec`: behind a pooler in transaction mode even a parameter would stay in a session of the pool. So it holds for every way in which a script is sent: `migrateIfRequired()`, `migrateStart()`, `migrateFinish()`, the commands `migrate`, `start`, `finish`, and also `status` and every `--dry-run`, as AC-15 says. The command `check` and `MigAceCheck.verify()` set nothing and ask nothing of this.
- **A pooler in session mode** is safe, and the sign cannot tell the mode: `--pooler-in-session-mode` on every command with a connection and on the plain call, `poolerInSessionMode()` on `MigAce` and on the start of an application. `MigrationFailedException.throughAPooler()` tells a caller.
- **The pages:** *Which address a migration takes* has the message, says that a question through the pool can harm the application, and names what the sign does not find: Pgpool-II, which keeps a client in one session and counts as direct, and `psql`, which does not give a script the number it was told. *Upgrading from a command line* says it at `status`.

**"The chart gives `status` the direct address":** the chart runs no `status`; a host runs it by hand, with the address of the page. Nothing was changed in the chart. If the review meant a value or a command of the chart, that is to say.

**The spec names `verify`.** The runner has no command of that name: its commands are `init`, `config`, `status`, `start`, `finish`, `migrate` and `check`. The refusal sits where a script is sent, so a command that comes later and sends one has it.

Tests: `PoolerTest` (five), three in `MainCommandsTest`, two in `StartMigrationTest`; on a server with the real driver, the tests of the Java runner still see a direct connection as direct (33 pass).

## AC-13 A setting reaches the session of the run and no other

Seen first, in `migql/test/server/settings-of-a-run-on-server.test.ts`: a script sent through five sessions as a pooler in transaction mode spreads it left settings in a session that nothing pointed to.

**What a script does now** (`databases/postgresql/src/script.ts`):

- **The settings stand behind the lock.** What a run sets for its session and what could harm another client, the reading of texts, the look at the client once a second, the search path, the two limits and the read-only session of a dry run, is set behind the statement that takes the lock of the run, and no longer before it.
- **Each of these statements sets only where three things hold, in the same statement** (`OWN_SESSION`): the session has the note of the run, the process number that the first statements wrote into it; the run took its lock in this session; and the session holds a lock of a run at this moment, as the server says in `pg_locks`.
- **The lock is taken in the session of the run alone:** the statement ends the run where it finds no note.

**Why the note alone is not enough,** which the test found: a session of a pool keeps the note of an earlier run whose last statements went elsewhere, and a later run would set its search path there. A flag in the session has the same fault. The lock has not: the server knows who holds it, and it goes with the session.

**What follows from it:** a session with a setting of a run always holds a lock of a run. Every other session of the server can find it, and so can an administrator: `select pid from pg_locks where locktype = 'advisory' and classid = 1296648001`.

## AC-14 The end of a script says where it is

- **One statement gives the settings back and releases the lock** (the first behind `-- @migace finally`), both or neither: in a session that holds a lock which a run took there and that has kept what it had before. That is the session of the run; it is also a session in which an earlier run left both, which this statement then cleans. They were two statements at first, and the test found the round in which a pooler sent only the second one home: the session lost its lock and kept its search path. A lock of another schema in the same session belongs to another run and stays.
- **Where it finds itself in a session without a note of a run,** the run did not begin there. It looks for the sessions that hold a lock of a run in this database and do nothing, and ends with the error code `MA007`: the settings of this run stayed in the session with the process number N, end it with `pg_terminate_backend`, and take the address of the server itself for every command but `check`. It says the same as a notice, because a runner reports the first error of a run and this one can come behind another. The statement that ends a run in another session, before a part and at the lock, says it too: `psql` stops at the first error and never comes to the last statements.

**The limit, which is in the nature of the thing.** A statement sees its own session and nothing of the run that sent it. In a session that has the note of an earlier run and no lock, it cannot tell whether it is at home or has strayed, and it says nothing: a run that was refused before its lock looks the same from inside, and to raise an alarm there would tell an administrator to end the session of a migration that is going on. So the last word is certain where the last statements reach a session in which no run began, and not in every case. The statement takes the stale note away, so the next run that ends there is not fooled. The test holds what is certain: with a pool of new sessions in every round, a session that keeps settings is named, forty times for a run and forty for a dry run; with a pool that lives on, as `psql` meets it, a setting is only in a session that holds a lock of a run.

**One statement had to move.** What the plan knows of the views and routines of `schema/` is sent as a text with backslashes. It stood before the lock, and with the reading of texts set behind the lock it came too early for a database that reads a backslash the old way; the test with `psql` on such a database found it. It stands right behind the statement that sets the reading now.

**Two more things that the words cannot rule out:** the numbers N are of every session that holds a run lock and is idle, so a migration of another schema of the same database that pauses between two statements at that moment would be named too; and the whole matters for `psql` and for Pgpool-II alone, since the runner refuses the poolers that it finds before it sends anything.

Tests: the file above, eleven tests: three with a pool, and eight that send one chosen statement to another session, each statement that sets something, the statement of the lock, and the last statements, with a third session that is at work and must not be named. The older test of a run that strays (`behaviour.test.ts`) plays the last statements in the session of the run again and holds the new words. The page *Which address a migration takes* has the message and says what an administrator can look for.

Deliberate breaks: `tools/break-series/breaks/m7-32-the-session-of-a-run.json`, fifteen, all noticed. Eleven were noticed by the tests with a pool; four needed the tests with one chosen statement, because chance seldom strays at the statement that matters. Two more were taken out as no breaks: in a session that is not the one of the run, the script does not know that it is a dry run, so the read-only statement sets nothing there with or without its condition; and the last statement restores by the lock, where a restore by the note gives the same in every case that can be played.

## AC-16 Behind the PgBouncer of the trial

`tests/cluster/pooler.test.ts`, in the Kubernetes in Docker of `npm run test:cluster:docker -- pooler`: PgBouncer in transaction mode with a pool of five, and a client that writes and reads through the application, which uses the same pool with the same user.

- **A migration with the address of the pooler is refused by the runner,** called as the init container of a pod calls it: the test that waited for question 173 is written.
- **Eighty questions through the pool,** forty dry runs of the whole script and forty of its phase `start`, each as a call of the runner in a pod of the application: each is refused with the message of the sign. Afterwards no session of the server holds the lock of a run, every session that the pooler hands out takes writes, and the client counted `old=287 new=0 errors=0`.
- The upgrade behind the pooler, the test of before, still passes: `old=134 new=100 errors=0`.

Six tests pass, in 228 seconds.

**What the test does not play:** the command `status`, which reads the script and its fingerprint file from the folder of a host, and a pod has no such folder. `status` sends its script as a dry run through the same function, and the tests of the runner hold that it is refused (`MainCommandsTest`). And twenty questions through the pool reached one session of the five: PgBouncer gives a client the session that it used last. That the others are clean follows from the count of locks, not from asking each.

## One red job that is not explained

Run 53011526614 of `a2cc55c`, the commit of AC-13 and AC-14, was red in one job of thirteen: the samples on Linux. In `tests/samples/rolling.test.ts` three runners ask for the phase `start` at the same time, as three pods would, and one of the three ended with the code 1. On macOS and Windows the same job passed, and it passed on all three systems in the two runs after it, 53017741678 and 53021868892, which have the same code and more.

**Tried here, and not seen:** three runs at once with the reference runner, fifteen rounds; three Java runners with a script file, twelve rounds; three Java runners with the packed script, as the test calls them, twenty-five rounds.

**Not known:** what the runner said. The test compared the codes alone. It prints the output of each runner with a failure now, so the next time tells. Until then this is one failure in some fifty rounds of three, behind a change of the first and the last statements of every script, and it must be taken as a defect that is not found yet, not as chance.

