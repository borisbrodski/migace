---
type: finding
date: 2026-12-31
commit: b2cf7cb (built from c53057b; no file of the product differs)
spec: T6
severity: misleads
status: in a spec
---

# After a run failed behind a pooler, "start the same run again" can wait for a session that nobody uses

## What I did

After each of the 130 tries of [the finding on the errors](2026-12-31-pooler-errors-without-the-pooler.md), the same script again with the address of the primary itself, as the messages and the page say.

## What I expected, and why

"None of them leaves a database that needs repair: start the same run again with the right address."

## What I saw

- The first half holds every time: once the run went through, the schema was that of a direct upgrade, 130 of 130.
- In **20 of 130 tries** the run on the primary did not go through within ten seconds. The pooler still held a session with the lock of the failed run. The run went through at once after I ended that session with `pg_terminate_backend`.

The page explains this further down, under "A wait that does not end". But the message of the failed run and the sentence above it say only to start again. So the host does what the message says, and the run stands still.

## How often

20 of 130 tries: 6 of 10 (pool of 2, quiet), 6 of 9 (pool of 20, quiet), 2 of 23 and 4 of 21 with load, and 2 of 67 with a pool of 1.

## What I think the cause is

The lock belongs to the session of the server, which PgBouncer keeps for the next client. I did not measure how long the lock stays when nobody ends the session. A sentence in the message would help: if the next run waits, a session of the pooler may still hold the lock.

## The scenario as data

`tests/field/poolers/runs-at-once.sh`, the fields `lock_left` and `again`.

## Tried again

**31 December 2026, commit 404907f (product as of e4461cf), with other poolers: it still holds, and behind PgCat it is worse.** Two and five runs at once in transaction mode, 400 tries each:

| Pooler | Tries with a lock left in the pool | The retry on the primary waited |
|---|---|---|
| Odyssey 1.5.7 | 128 of 400 | 128 |
| PgCat 1.2.0 | 21 of 400 | 21 |

**Behind PgCat a dead run gets the lock later.** A run goes on directly, a second one waits for its lock through PgCat, and the program of the second one is killed. PgCat keeps its session, in which the question for the lock still waits. When the first run ends, that session gets the lock and holds it, idle, with nobody behind it. So "end that session", as the page says under "A wait that does not end", may have to be done several times: in 6 of the 21 tries the retry waited again after the first one was ended. Behind PgBouncer 1.26.2 and Odyssey the waiting session was gone with its program, in one play each.
