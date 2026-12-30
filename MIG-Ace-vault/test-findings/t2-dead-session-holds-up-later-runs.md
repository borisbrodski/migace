---
type: finding
date: 2026-12-30
commit: 284dc1a
spec: T2
severity: misleads
status: corrected
---

# A dead session holds up every later run, and nothing tells the user which process to end

## What I did

Held the migration advisory lock (the run lock, `pg_advisory_lock(5569060758718777496)`)
from a long-lived psql session on a database at 1.4.0, simulating the state left behind
when a runner's client is gone but its PostgreSQL session stays idle. Then started the
runner with the 1.5.0 script and watched what it said over five minutes.

## What I expected and why

The runner should say which process holds the lock, so the user can end it. The table-lock
wait does name the process ("Held by another session: order_item: process 19901, user
postgres, application psql, AccessExclusiveLock since ..."). The run-lock wait should do
the same.

## What I saw

The runner waited. It said:

```
Waiting for the end of a run of the migration script on the schema of the connection.
Still waiting for the end of a run of the migration script on the schema of the connection, for 1 minute.
Still waiting for the end of a run of the migration script on the schema of the connection, for 2 minutes.
...
Still waiting for the end of a run of the migration script on the schema of the connection, for 5 minutes.
```

It never named the process, the user, the application, or the lock. It never said how to
end the wait. After `pg_terminate_backend` on the idle session, the runner noticed within
seconds and the migration finished well ("Done: 3 steps ran").

The manual (`running-migrations.md`, "An instance that meets a run of another instance")
says the wait has no limit by default and that `--wait-for-run <seconds>` sets one. The
`lock_report` parameter governs the table-lock wait, not this one. There is no parameter
for the run-lock wait's reporting interval; it is hardcoded to once a minute.

## What this means

A dead session (a runner killed by a network cut, or a session left idle after a crash)
holds up every later run indefinitely. The user sees "Still waiting" but has no way to
find which process to end. The table-lock wait names the process; the run-lock wait does
not. A user who does not know to look at `pg_locks` or `pg_stat_activity` has no path
out.

## Tried again

Tried again on 2026-12-30, commit `3e3b4e4`, Node 22.22.2, PostgreSQL 17.12. Fresh
database `bookshop_ds3` at 1.4.0 (18 steps); the lock held from an IDLE psql (pid 42105,
state `idle` in `pg_stat_activity`, advisory lock granted, `pg_locks` confirmed); the
runner waited the full eight minutes and every minute named the process and its idle
time, and from five minutes on said what to do. **Corrected:** after `pg_terminate_backend`
on the idle holder the run went on within seconds ("Done: 3 steps ran", exit 0).

```text
Still waiting for the end of a run of the migration script on the schema of the connection, for 5 minutes. The session that holds the lock (process 42105) has been idle for 5 minutes: the run may be over, and its lock left behind in a pooler, which keeps a session open when its client has gone. This wait goes on. Look at that session, and end it if no run belongs to it.
Done: 3 steps ran     runner exit=0
```

Log: `/workspace/logs/ds3-runner.log` (holder log `/workspace/logs/ds3-holder.log`).
