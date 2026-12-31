---
type: finding
date: 2026-12-31
commit: b2cf7cb (built from c53057b; no file of the product differs)
spec: T6
severity: misleads
status: new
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
