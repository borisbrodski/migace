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

Before this milestone. The list is completed with what each does afterwards when the code is changed.

| Place | Mark | What it decides today |
|---|---|---|
| Script, start of a run | rows of `run` with the outcome `running` | Set to `interrupted`. The run holds the lock, so such a row is of a run that died. Decides nothing. |
| Script, the state of a part (`ledger`, state `started` or `failed`) | the last try of a part | The run goes on at that part. |
| Script, `migace_phases` (M7.18) | the last run that tried a part has the outcome `failed` or `interrupted`, is of another script, and no later run ended well | A phase is refused. |
| Script, `migace_phases` | the key `phase` of the meta table, and whether the key `run` is `done` | What state of a rolling upgrade the database is in: which phase may run. |
| Script without phases (M7.13) | the key `phase` | Stops on a database that a rolling upgrade has started and not finished. |
| Script, install | the key `install` is `started` | Goes on with an install that did not end. |
| `MigAceCheck` | the key `run` or `phase-run` begins with `running` | Fails with "a migration is running", which `StartMigration` reads as "ask again". |
| `StartMigration` | the same, through the check | Asks again every 250 ms for at most a minute (M7.16). |
| `Status` of the runner | the same | Says that a run is going on. |
