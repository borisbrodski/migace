---
type: finding
date: 2026-12-30
commit: 284dc1a
spec: T2
severity: medium
status: in a spec
---

# After a killed runner the status can say "nothing is left to run" while the database is not finished

## What I did

Put a small TCP relay (tests/field/ground/relay.py) between the MIG-Ace runner and
PostgreSQL, and killed the runner while a long batched part (`fill-cents`, 1,000,000
rows in portions of 5,000) was running, on a database that was at 1.4.0 and being
migrated to 1.5.0. (Script: `tests/field/t2/network-relay-interruptions.sh`, log
`/workspace/logs/relay-plays2.log`.)

## What I expected and why

If the runner is killed mid-run, the next `status` should say that parts are still to
run, so that the next `migrate` finishes the job.

## What I saw

PostgreSQL finished the batched work server-side while the runner was frozen, so the
ledger recorded `fill-cents` as `done` with 1,000,000 rows — but the runner was killed
before it could create the trigger and move the fingerprint. The next `status` says:

```
It is finished at 1.4.0.
Nothing is left to run.
```

**while the trigger `trg_order_item_total` is missing** (0 rows in `pg_trigger`). The
next `migrate` creates the trigger and brings the database to a consistent 1.5.0 state.
I reproduced this twice on fresh databases; the difference between the two runs was
only whether the orphaned session was still alive when `status` ran (log
`/workspace/logs/relay-plays2.log`; the reproduction on the second database is in the
same log).

## What this means

A killed runner can leave the ledger ahead of what the database actually holds. The
status then says there is nothing to do while a part of the migration is missing. A
re-run reconciles, but nothing points the user at that: the status is confident and
wrong.