---
type: journal
date: 2026-12-27
milestones: [M7.19]
---

# M7.19: waiting for a run. What was found before building

The [spec](../specs/m7-19-waiting-for-a-run.md) asks to find out first. This note has the findings; what is built follows below as it is built.

## Where a run says that it runs

In `databases/postgresql/src/script.ts`, in this order at the start of every run:

1. The run takes the advisory lock of its schema, in a loop with `pg_try_advisory_lock` that ends its transaction before every pause. The key is `(1296648001 << 32) | <oid of the schema>`. PostgreSQL shows it in `pg_locks` as `classid = 1296648001`, `objid = <oid of the schema>`, `objsubid = 1`.
2. It creates the ledger where there is none, marks every row of the table `run` that still says `running` as `interrupted`, and inserts its own row with the outcome `running`.
3. It writes `running` under the key `run` of the meta table (under `phase-run` for a run of one phase).
4. Each part that starts writes `running: <snippet>, part <part>` there.
5. At its end the run writes `done` or `failed: <snippet>, part <part>`.

**Why a run without a part to do sets the mark:** step 3 comes before the run knows what it has to do. The script decides part by part, with the ledger and the conditions of each part, and only its last statement knows that nothing ran (`migace.executed` is 0, the outcome `nothing to do`). So two applications that start at the same time and both send the script each write `running` for a moment, although the second has nothing to do, and the check of the first can meet it. This is the failure of 24 December, and the waiting of M7.16 was built around it.

## What the shared form of the lock needs

- **Rights:** none. The advisory lock functions can be called by every role.
- **A session:** the lock belongs to the session (the backend), not to a transaction. It stays when a transaction ends or is rolled back, and PostgreSQL takes it away when the session ends, however it ends.
- **A transaction of the caller:** `pg_try_advisory_lock_shared` works inside one and outside. It returns at once. Got, the lock is given back with `pg_advisory_unlock_shared` in the same session; a rollback of the caller's transaction does not give it back, so the check has to give it back itself, also when a statement after it fails.
- **The key:** the check needs the oid of the schema, `to_regnamespace(quote_ident(<schema>))::oid`, to ask for the same key.

## A pooler in transaction mode breaks the lock of a run, and the run

Tried on PostgreSQL 14.25 with PgBouncer 1.16.1 (`pool_mode = transaction`), the package of Ubuntu 22.04 unpacked into a scratch folder and not installed. The script of the trial is [attachments/2026-12-27-pooler-experiment.mjs](attachments/2026-12-27-pooler-experiment.mjs). In transaction mode the pooler gives every transaction of a client the next free backend.

| Step | What happened |
|---|---|
| A client, "the run", takes the lock with `pg_try_advisory_lock`. | `true`, in backend 2465865. |
| Another client begins a transaction. | It gets the same backend, 2465865, which the run had given back at the end of its statement. |
| The other client asks for the same lock. | `true`. The lock belongs to the backend, and both clients use it. **Two runs at the same time are possible.** |
| The run sends its next statement. | It is in backend 2465866 now. |
| The run gives the lock back. | `false`, with a warning: this backend never had it. |
| Who holds the lock, seen by the server. | Still backend 2465865. |
| A session that connects to the server itself asks for the lock. | `false`. **Nobody runs, and the lock is held,** until the pooler closes that backend. |
| The run sets a setting of its session, `migace.failed`, and reads it in its next statement, while two other clients hold the two backends. | `unrecognized configuration parameter "migace.failed"`. **The script keeps its whole state in settings of its session and fails.** |

So:

- **A run must not go through a pooler in transaction mode.** Its lock is worth nothing there, and the script itself breaks at the first statement that lands in another backend. With one client and no load the same backend is given again and again, so it can look as if it worked.
- **A check or a waiting instance behind such a pooler** asks for the lock in whatever backend it gets. It can be given a lock that the run "holds" in the same backend, and so see no run where one is; or see a lock that a run left behind in a backend, and wait for a run that is over.
- **A pooler in session mode is fine:** a client keeps its backend from connect to disconnect.

This is the finding of its own that the spec names, and it is question 163 for the owner. Nothing in this milestone works around it.

## The places where a mark in a table decides (M7.19-AC-08)

Every place in the script, the runners and the check where a mark of a table was read to decide whether to wait or to refuse, with what it does after this milestone.

| Place | Mark | Before | After |
|---|---|---|---|
| Script, start of a run | rows of `run` with the outcome `running` | Set to `interrupted`. | The same, and the run says in its first line that the run before it ended without a word. It holds the lock, so such a row is of a run that died. Decides nothing. |
| Script, start of a run | the key `run` or `phase-run` | Written as `running` by every run. | Not written. `running: <snippet>, part <part>` is written when a part or an object starts (`migace_running`). A run with nothing to do marks nothing. |
| Script, the state of a part | the last try of a part is `started` or `failed` | The run goes on at that part. | The same. |
| Script, `migace_phases` (M7.18) | the last run that tried a part has the outcome `failed` or `interrupted`, is of another script, and no later run ended well | A phase is refused. | Refused only for the outcome `failed`. A run that gave up at a lock has the outcome `gave up at a lock`, a run that ended without a word `interrupted`; neither is refused, and the next run goes on at that part. |
| Script, `migace_phases` | the key `phase`, and whether `run` is `done` | Which phase may run. | The same. This is the state of a rolling upgrade, not a sign that a run is going on. |
| Script without phases (M7.13) | the key `phase` | Stops on a database that a rolling upgrade has started and not finished. | The same. |
| Script, install | the key `install` is `started` | Goes on with an install that did not end. | The same. |
| Script, last statements | the row of this run still says `running` | Nothing: a statement that failed outside a transaction left the run as `running`. | New: the first of the statements that a runner always sends records the run as `failed` at that part. The session lives, so the run did not end without a word. |
| `MigAceCheck` | `run` or `phase-run` begins with `running` | Fails with "has not ended", which a start read as "ask again". | Asks for the lock of the run. Held: "has not ended", and the check waits if it was told to. Free: "ended without a word", and it is not waited for. |
| `MigAceCheck` | `run` or `phase-run` begins with `no lock` | Unknown value: judged by the fingerprint alone. | "Gave up at a lock … nothing is wrong with the database." |
| `StartMigration` | the same, through the check | Asked again every 250 ms for at most a minute (M7.16). | Waits by the lock: before it sends the script, whatever the marks say, and at its check. Without a limit by default, `waitForRun(Duration)` sets one. |
| The runner as a program | none | A run of a script waited inside the script, silently. | The same wait before the script, with its lines, and `--wait-for-run <seconds>`. |
| `Status` of the runner | `running` | "A run is going on now, or one never ended." | "A run is going on now", or "the last run ended without a word", by the lock. |

## What was built

**The script** (`databases/postgresql/src/script.ts`).

- A run that finds nothing to do marks nothing (AC-01).
- A step that gets no lock of a table asks again without an end by default: `lock_attempts` is `0`. It says that it waits when the waiting starts, with the session that holds the lock and since when, and then as often as the new parameter `lock_report` says, once a minute by default (AC-09).
- With a limit of tries the run ends with the outcome `gave up at a lock`, the key `run` is `no lock: <snippet>, part <part>`, and the message ends "Nothing is wrong with the database: start the same run again when the table is free." The try is recorded as failed with the code `55P03` (AC-09, AC-10).
- A phase is refused only after a run with the outcome `failed` (AC-10, AC-11). The sentence "Or, if what stopped that run is gone …" is gone from the message (AC-12).
- A refused run ends with "Stopped. No part was run." (question 161 d).
- The script asks the server to look at its client once a second, `client_connection_check_interval`, and gives the session its old value back.

**The Java check and the start** (`clients/java`). `MigAceCheck.waitForRun(Duration)`, the lock question, the messages; `StartMigration.waitForRun(Duration)`, without a limit by default; `--wait-for-run <seconds>` for the program and for the commands `start`, `finish`, `migrate` and `check`.

**The scenarios.** `lock-held`: the installation that gave up at a lock is not broken, the phase `start` of the next release runs and goes on at that part. New: `session-lost`, where the server ends the session of the run while its part waits; the same expectation, and the next run says that the run before ended without a word.

**Pages.** For hosts: "How it connects, and what a pooler means" on the first page of the path, and the section "If nothing was wrong with your rows" of "An upgrade failed". For developers: "An instance that meets a run of another instance" on "Running migrations". The client contract has the section "The lock of a run is the truth".

## Found while building

**How "the kind of an error" is kept.** M7.19-AC-11 says that the rule of the refused phase reads the kind from the code of the error. As built, the kind is the outcome of the run: `failed` for an error of a statement, `gave up at a lock`, `interrupted`. The code `55P03` of the try is what makes a run give up and not fail, so the outcome follows from the code; the rule reads the outcome. An error that the script does not know is `failed`, the safe side.

**A statement outside a transaction fails where the script records nothing.** `create index concurrently` is sent by the runner as a statement of its own. When it fails, on two equal e-mail addresses for a unique index for example, the database gives the error to the runner, and the script never learns of it: the run stayed `running`, and the next run called it `interrupted`. With the new rule that would have made the scenario `unique-email` a run that "ended without a word", and not a broken installation. But the session lives, and the runner sends the statements after `-- @migace finally` also after an error. The first of them now records such a run as failed at that part. The try stays `started`, so that the next run abandons it and clears away the invalid index, as before. A session that is really lost sends nothing, and stays `interrupted`.

**A killed runner is not seen by the server until its statement ends.** The first form of the test for M7.19-AC-07 killed the process of the runner in a part of twenty seconds. The instance that waited went on after 17.5 seconds: PostgreSQL does not look at the connection of its client while a statement runs, so the backend worked on, held the lock, and found its client gone only at the end. With `client_connection_check_interval = '1s'`, which the script now sets for its session, the server ends the session within a second, and the waiting instance goes on in under 2.5 seconds. This setting needs a system that can report a closed connection: Linux, macOS, the BSDs. A PostgreSQL server on Windows refuses it; the script goes on without it there, and the lock is free when the statement has ended. A session that the server itself ends frees the lock at once, on every system.

**The pause between two questions for the lock is a tenth of a second,** not a quarter. M7.19-AC-04 wants a waiting instance to go on within a quarter of a second after the run has ended, and the review changed the wait from one blocking call to a loop. With a quarter of a second between two questions that cannot be met.

**A thousand times in a row (AC-01).** `migql/test/server/waiting-for-a-run.test.ts` plays two runs at the same time on a database that is up to date, while a third session reads the key `run` without a pause. With `MIGACE_ROUNDS=1000` it passed on 27 December on PostgreSQL 14: 2,000 runs with nothing to do, and the reader saw `done` at every moment. It took 240 seconds, because the second run of a pair pauses a fifth of a second before it asks for the lock again. Every run of the server stage plays 100 rounds.

**The tests of the scripted database in Java.** `ScriptedDatabase` answers the lock question from a list of its own, so that the question does not shift the answers of the statements. Without a word of the test, the lock is held when the meta table, as it was read last, says `running`.

## The criteria

| Criterion | Where it is shown |
|---|---|
| AC-01 | `migql/test/script/last-run.test.ts`; the thousand rounds in `migql/test/server/waiting-for-a-run.test.ts` |
| AC-02 | `StartMigrationTest`, `MainTest`, `MainCommandsTest`; on a server: three waiting instances and an index built concurrently |
| AC-03 | `MigAceCheckTest`: no lock without a mark, one statement, no wait inside a transaction; the contract and the note in the spec M9.2 |
| AC-04 | `waiting-for-a-run.test.ts`: a run of ten seconds, an instance that goes on within a quarter of a second, and one with a limit of two seconds |
| AC-05 | the pages named above |
| AC-06, AC-07 | `MigAceCheckTest`, `Status`; on a server: the process is killed, the server ends the session, a check afterwards |
| AC-08 | the table above |
| AC-09 | `migql/test/server/hard-cases.test.ts` |
| AC-10, AC-11 | `migql/test/script/phases.test.ts`, `migql/test/script/behaviour.test.ts` |
| AC-12 | the scenarios `lock-held` and `session-lost`, played by `tests/mistakes/server.test.ts` |

## The tests, proven by deliberate breaks

Three series in a copy of the repository, on 27 December: `m7-19-script.json` (10 breaks, the script in memory), `m7-19-server.json` (9, on the PostgreSQL 14 of this computer, as a dry run) and `m7-19-java.json` (20). Every break was noticed.

One break of the first form of the list was not noticed and was taken out, because it changes nothing that can be seen: the statement that records a failure outside a transaction asks first whether the run has failed already, and then updates only a run that still says `running`. The first question only saves a statement.

Three tests were added for the series: a phase `start` that died, a phase `start` that gave up at a lock, and a start of an application inside a transaction of the caller, which does not wait before it sends the script.

## The workflow

Run 52160951382, of the commit `4030cfb`: green on Linux, Windows and macOS, with PostgreSQL 18. It has the script, the Java runner, the scenarios and the tests on a real server of this milestone. The pushes before it were red: see "What the small set missed" in the [journal of M7.20](2026-12-27-m7-20-tests-that-follow-the-change.md).

On Windows the test of a killed runner passed within its wider limit: a PostgreSQL server on Windows does not take `client_connection_check_interval`.

## Not done

- **Question 163,** what to do about a pooler in transaction mode, waits for the owner.
- Nothing else. The break files and three more tests came after run 52160951382; run 52172950865, of the commit `8fa5b9f`, has them and is green on Linux, Windows and macOS. With it the milestone is done.
