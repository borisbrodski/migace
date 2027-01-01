---
type: finding
date: 2026-12-31
commit: 7a54276 (product as of e4461cf)
spec: T6
severity: disturbs a running application
status: corrected
---

# `status` and a dry run through the pool of the application leave it with sessions that cannot write

## What I did

PostgreSQL 18.7 behind PgBouncer 1.24.1 (the version of Debian 13) in transaction mode with a pool of 5, in containers (Podman). An application with three clients changes one row in each transaction, through the pool. Beside it, one command of the runner goes through the same entry with the same user, from 1.1.0 to 2.0.0 of the tree. Then every session of the pool is asked for its settings.

```sh
NAME=s POOL=5 REPLICAS=0 tests/field/poolers/scaled.sh up 18 v1.24.1-p1
NAME=s POOL=5 RATE=4 WORKERS=3 AFTER=3000 node tests/field/poolers/what-stays.mjs transaction 40 dry-run status migrate check
```

## What I expected, and why

"A dry run changes nothing", and `status` only looks ([Upgrading from a command line](https://migace.openbrod.org/docs/host/command-line/)). The pages warn against a run through a pooler in transaction mode, because the *run* fails there. No page says that a question can harm the application.

## What I saw

| Command | Tries | It ended well | The application could not write | Settings left in the pool afterwards | Of these, read-only left |
|---|---|---|---|---|---|
| `status` | 40 | **40** | **14** (59 failed requests) | 15 | 4 |
| `migrate --dry-run` | 40 | 10 | 9 (61 failed requests) | 14 | 4 |
| `migrate` | 40 | 3 | 0 | 16 | – |
| `check` | 40 | 40 | 0 | 0 | – |

The application got:

```text
cannot execute UPDATE in a read-only transaction
```

- **`status` says nothing of it.** It ends with exit code 0 each time, also in the 14 tries in which the application lost requests.
- **It outlives the command.** In a try of its own the session was still read-only half a minute later, when I stopped. The pooler hands it out until it closes it, by default after an hour (`server_lifetime`).
- **`lock_timeout = 5s` and `search_path` stay too**, also after a real run that was refused. Then statements of the application that wait longer than five seconds for a lock end with an error, and an application with another `search_path` than the run looks into the wrong schema. These two I saw as settings; I did not wait for an application to fail by them.

**It depends on the pooler.** `tests/field/poolers/handed-on.sh`, without MIG-Ace: one client sets the three settings, the next one looks.

| Transaction mode of | Read-only handed on | `search_path` | `lock_timeout` |
|---|---|---|---|
| PgBouncer 1.8.1, 1.20.1, 1.22.1, 1.24.1 | **yes** | **yes** | **yes** |
| PgBouncer 1.26.2, PostgreSQL 18 | no | no | **yes** |
| PgBouncer 1.26.2, PostgreSQL 15 | no | **yes** | **yes** |
| PgCat 1.2.0 | **yes** | **yes** | **yes** |
| Odyssey 1.5.7, with `pool_discard no` | **yes** | **yes** | **yes** |

PgBouncer 1.26 gives each client back the settings that the server reports. In session mode PgBouncer and Odyssey handed nothing on.

**It needs the same user.** PgBouncer has a pool for each database and user. Where the migration has a user of its own, the application does not meet its sessions. "One user or two" on the page of rights supports both.

## How often

With PgBouncer 1.24.1 in 23 of 80 tries. With 1.26.2 the application lost no request in 75 dry runs and `status` calls; `lock_timeout` stayed in 23 of them.

## What I think the cause is

The script sets `default_transaction_read_only`, `search_path`, `lock_timeout` and others for the session, and gives them back in its last statements. Behind such a pool each statement can reach another session: the settings stay in one, and the last statements reach another. And as the pool gives a session away between two statements, the application meets it already while the command works.

**This matters for M7.30-AC-03**, which is not built yet: it lets "`status`, `verify` and a dry run go through any pooler, as today". By these numbers they need the same refusal as a run; only the start check, which sets nothing, is safe.

## The scenario as data

`tests/field/poolers/what-stays.mjs` prints one line of JSON for each try: the exit code, the settings that stayed, the requests of the application and their errors.

**Tried again on b268470, 2027-01-01:** right. The same PgBouncer 1.24.1, the same pool of 5 and the same application beside it: 40 times `status`, each with exit code 0, no setting left in a session and no failed request (before: 14 of 40 with failed requests). `check`, 27 times, the same. A dry run and every run are refused before anything is sent, in transaction, statement and session mode, with words that name the pooler, and the same command on the server itself goes through afterwards.

What nothing can refuse is `psql`. Through a pool in transaction mode that others use it stopped in 10 of 10 upgrades, with `schema "pg_temp" does not exist`, and in 2 of 10 it left `lock_timeout = 500ms` in up to three of the five sessions of the pool, where the statements of the application then end after half a second of waiting. The page *With psql* says "never through a pooler in transaction mode"; that is all one can do. Without others on the pool, and in session mode, 30 of 30 went through and left nothing.
