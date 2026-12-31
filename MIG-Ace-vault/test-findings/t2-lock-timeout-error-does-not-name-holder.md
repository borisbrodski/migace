---
type: finding
date: 2026-12-29
commit: 19732ad
spec: T2
severity: breaks an upgrade
status: corrected
---

# A lock timeout of a concurrent index build neither waits nor names the blocker

## What I did

A long report query on a table of the bookshop, run without `begin`, on a grown database (1 000 000 `order_item` rows) at 1.4.0; one second later the upgrade to 1.5.0. Three tries, the database reset between them:

```sh
export PGUSER=postgres
PSQL="psql -h /workspace/pgrun -U postgres -q"
db=bookshop_p12_longquery          # grown variant at 1.4.0

# reset between tries
$PSQL -d "$db" -c "delete from mig_part_run; delete from mig_run; delete from mig_log"
$PSQL -d "$db" -c "alter table orders drop column if exists currency"
$PSQL -d "$db" -c "drop index if exists ix_orders_currency"

# the reader: one long query on book, autocommit, no lock on orders
( psql -h /workspace/pgrun -U postgres -d "$db" \
    -c "select count(*), pg_sleep(20) from book" & )
sleep 1

# what the reader looks like to the database
$PSQL -d "$db" -c "select pid, state, left(query,60), backend_xmin
                   from pg_stat_activity
                   where datname = current_database() and pid <> pg_backend_pid()"
$PSQL -d "$db" -c "select count(*) as lock_count from pg_locks
                   where pid = (select pid from pg_stat_activity
                                 where datname = current_database()
                                   and query ilike 'select count%pg_sleep%'
                                   and pid <> pg_backend_pid())"

# the upgrade
/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner migrate --yes \
  --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres \
  /workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql

# what was recorded
$PSQL -d "$db" -c "select id, outcome from mig_run order by id"
$PSQL -d "$db" -c "select part, state, error_code, error_message
                   from mig_part_run order by id"
$PSQL -d "$db" -c "select indexrelid::regclass, indisvalid from pg_index
                   where indexrelid = 'ix_orders_currency'::regclass"
```

## What I expected, and why

- **running-migrations.md, Limits:** `lock_attempts` has "no limit: waiting for a lock is no failure". Here the run fails after one wait of 5 seconds, exit code 1.
- **The same page:** "The ledger then says which tables were locked and by which sessions: the process number, the user, the name of the application and since when."
- **with-psql.md:** "When it fails, the database tells only the program that sent it. The runner then tells the script, and the failure is written down."
- **specs/m4-4-corrections.md, M4.4-AC-18:** there is no second attempt in the same run. That is decided, so the missing retry is not the fault; what is missing is the word to the user — in the message, in the ledger, in the manual.

## What I saw

Three of three tries failed the same way (the grown variant):

| try | what the runner printed | exit code | run time | ledger: the index part | `ix_orders_currency` |
|---|---|---|---|---|---|
| 1 | `ERROR: canceling statement due to lock timeout` | 1 | 5.4 s | `started`, no error, no session | exists, `indisvalid = f` |
| 2 | same | 1 | 5.3 s | same | same |
| 3 | same | 1 | 5.3 s | same | same |

`mig_run` says `outcome = failed`; `mig_part_run` for `orders-add-ix-orders-currency` says `started` with **no `error_code`, no `error_message`**; the message that names no session goes only to the console.

**What blocks the build is not a lock on the table but an older snapshot.** In its last phase `create index concurrently` waits for every transaction in the database whose snapshot is older than its own, whatever table that transaction reads. `select count(*), pg_sleep(20) from book` reads a *different* table and holds no lock on `orders` at all, yet it stops the build on `orders` — the same thing play 6a showed with a repeatable-read reader on `book`.

**The blocker is in `pg_stat_activity`, not in the locks of the table.** The long-query session holds an `AccessShareLock` on `book` and its indexes, and its own virtualxid — it holds **no lock on `orders`**, and that is the point: the build waits for its older snapshot, not for a lock. `select count(*) from pg_locks where relation = 'orders'::regclass` shows nothing of it; the session is visible only in `pg_stat_activity`, as `backend_xmin` (63866 in my experiment). The user will not find it by looking at the locks of `orders`.

**A `pg_dump` does not end the run — and there it is told.** A dump of this database takes under a second (measured 0.4 s), so it is usually over before any upgrade reaches it. With a dump kept open all the time, it holds an `ACCESS SHARE` lock on every table; that stops the part *before* the index build, `orders-add-column-currency`, and there the runner **does** say what it says in play 9 — which session holds the lock, and since when. The user is told, and when the dump ends the run goes on and finishes. The word is missing only for the index build, where the waiter is a snapshot and not a lock.

## What it means for a user

A single report query that runs a few seconds longer than `lock_timeout` (5 s by default) is enough: an upgrade running at the same moment fails at the index part with one line that names nothing, the ledger records the part as `started` with no error, and the database is left with an invalid index (`indisvalid = f`) that the next run drops and rebuilds. The user has to know to look in `pg_stat_activity` for `backend_xmin`, not in the locks of the table the index is on — nothing in the message or the ledger points there.

## The scenario as data

`tests/field/t2/play6c-longquery-snapshot.sh` (the three tries), `/workspace/logs/longquery-3try.log` (their output), `/workspace/logs/play6a-run3.log` line 93 (the same failure with a repeatable-read reader), `/workspace/logs/play9-run.log` (the message that does name the session, when the wait is inside a transaction).

## Tried again

Tried again on 2026-12-30, commit `3e3b4e4`, Node 22.22.2, PostgreSQL 17.12. The play was
played correctly this time: each of the three tries starts from a fresh database cloned from
a template at 1.4.0 (1 000 000 `order_item` rows, `customer` without the `notes` column, so
the upgrade adds it), the long query on `book` runs without `begin`, and one second later the
upgrade to 1.5.0 starts. **Still there:** all three tries reach the index part, the part
`customer-add-ix-customer-notes` fails with `ERROR: canceling statement due to lock timeout`,
the ledger records the part as `started` with **no error**, and the database is left with the
index `ix_customer_notes` **present but invalid** (`pg_index.indisvalid = f`) — not "left with
no index", as the first write-up said. The long query holds no lock on `customer`; it holds an
older snapshot, visible only as `backend_xmin` in `pg_stat_activity`. (The first write-up also
asked `pg_indexes` for `ix_orders_currency`, a different index; the part builds
`ix_customer_notes`, and the check now asks `pg_index` for every invalid index.)

```text
20261230-1631-customer, part customer-add-ix-customer-notes: ERROR: canceling statement due to lock timeout
 20 |      2 | customer-add-ix-customer-notes | started |            |
EVERY index that is invalid (pg_index.indisvalid = f):
 ix_customer_notes | f
```

Log: `/workspace/logs/play6c-corrected.log` (all three tries reach the index part and leave
`ix_customer_notes` invalid; the script is `tests/field/t2/play6c-longquery-snapshot.sh`).

## Tried again on 31 December 2026

Commit `bd93ee9`, product as of `5874435`, Node 22.22.2, PostgreSQL 18 in Podman. **Corrected.** `tests/field/t2/corrected-again.mjs`: a report has a transaction open for 20 s while `create index concurrently` runs. The run says at once whom it waits for, by the name of the application, waits 19 s, and goes through; the index is valid.
