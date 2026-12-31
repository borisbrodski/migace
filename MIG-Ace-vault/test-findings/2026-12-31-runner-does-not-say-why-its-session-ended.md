---
type: finding
date: 2026-12-31
commit: 4025104 (product as of c53057b)
spec: T8
severity: misleads
status: in a spec
---

# When the server ends the session of a run, the runner says only "This connection has been closed."

## What I did

The search of T8 found it: an upgrade 1.3.0 to 1.5.0 with the runner, and `pg_terminate_backend` on its session while a data part runs, as an administrator or a failover does it. The same with `psql`.

```sh
node tests/field/search/play.mjs tests/field/search/corpus/session-ended-in-a-data-part-runner.json
```

## What I expected, and why

- `host/upgrade-failed.md` tells the host to read what the run said about the step that failed. The runner names the step for every other failure.
- The database said why, and `psql` shows it: `FATAL: terminating connection due to administrator command`.
- The runner itself shows these words when it meets the ended session one statement later, while it waits for another run: `No connection to the database: FATAL: terminating connection due to administrator command`.

## What I saw

The end of the output of the runner, exit code 1:

```text
20261231-0225-orders, part orders-add-column-currency: done
20261231-0225-orders, part orders-add-ix-orders-currency: done
This connection has been closed.
```

Neither the reason, nor the part that was in work (`20261231-0226-recompute-order-totals, part fill-cents`), nor that the database is between two releases, nor what to do now. "This connection has been closed" is a sentence of the driver about a call after the end, so a host looks for the mistake in the runner or the network.

The database is well: the ledger says `running`, the same script again goes on and ends the upgrade, and the schema and the rows are right.

## How often

Runner 10 of 10; with `psql` the reason was there 10 of 10. Also when the server is killed and comes back, in the search over all pairs.

## What I think the cause is

`send()` in `clients/java/src/main/java/org/openbrod/migace/MigAce.java`: the statement fails with the message of the server, and `finally { notices.end(); }` then calls `statement.getWarnings()` on a statement whose connection is closed. That throws a second `SQLException`, which takes the place of the first. The first one, with its SQL state 57P01, is lost.

## The scenario as data

`tests/field/search/corpus/session-ended-in-a-data-part-runner.json`, property P13b.
