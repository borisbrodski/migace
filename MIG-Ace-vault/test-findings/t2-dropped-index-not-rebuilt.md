---
type: finding
date: 2026-12-29
commit: 19732ad
spec: T2
severity: misleads
status: confirmed
---

# An index that was dropped by hand is never built again, and no command says so

## What I did

On the small variant, a database at 1.4.0 (`bookshop_p10b`), I dropped `ix_orders_customer` — an index that the 1.4.0 schema has and that the upgrade script would create — and then ran the upgrade to 1.5.0:

```sh
export PGUSER=postgres
PSQL="psql -h /workspace/pgrun -U postgres -q"
db=bookshop_p10b
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
SCRIPT=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql

# drop the index by hand
$PSQL -d "$db" -c "drop index ix_orders_customer"

# what do the commands say?
$R status  --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $SCRIPT
$R check  --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $SCRIPT
$R migrate --dry-run --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $SCRIPT
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $SCRIPT

# what is in the database afterwards?
$PSQL -d "$db" -c "select indexname from pg_indexes where tablename = 'orders' order by 1"
```

## What I expected, and why

- **test-specs/README.md, "What a finding is":** "a database that ends in another state than an installed one" is a finding. After the upgrade the database has no `ix_orders_customer`; an installed database has it.
- **views-functions-triggers.md:103:** "Because the ledger is asked and not the database, a function that somebody changed by hand on the server is not noticed." The same is true of an index, but the manual says it only for the replaceable objects (views, functions, procedures, triggers), not for the tables and indexes that the parts build.
- **common sense:** an index that a query needs is gone; the application is slower and nothing tells anybody.

## What I saw

- `status`, `check` and `migrate --dry-run` all say the database is up to date and **nothing is left to run**. The check compares the fingerprint in `mig_meta` with the fingerprint of the script; it does not look at `pg_indexes`.
- The run prints `Done: 3 steps ran` and exits 0. It does not notice that `ix_orders_customer` is gone, because the ledger (`mig_part_run`) records the part that creates it as `done`, and "a part that ran is never run again" (`decisions/a-part-that-ran-is-never-run-again.md`).
- Afterwards `pg_indexes` on `orders` has `ix_orders_currency` and `orders_pkey` — **`ix_orders_customer` is missing**.

**Is there a command that shows the difference?** No MIG-Ace command does. The difference is visible only by comparing the database with what the script expects, by hand:

```sh
psql -h /workspace/pgrun -U postgres -d bookshop_p10b -c "
  select e.expected_index,
         case when p.indexname is not null then 'exists' else 'MISSING' end as state
  from (values ('ix_orders_customer'), ('ix_orders_currency'), ('orders_pkey')) as e(expected_index)
  left join pg_indexes p on p.indexname = e.expected_index and p.tablename = 'orders'
  order by e.expected_index"
--  ix_orders_currency | exists
--  ix_orders_customer | MISSING
--  orders_pkey        | exists
```

## What it means for a user

An administrator who drops an index by hand — to rebuild it another way, or by mistake — gets an upgrade that says it succeeded and leaves the index gone. Nothing in the message, the ledger or the manual points to the loss. The next run does not rebuild it either: the part is recorded as done. The user has to know to compare `pg_indexes` with the script.

## The scenario as data

`tests/field/t2/play10-hand-changes.sh` case 2, `/workspace/logs/play10.log` lines 88–117.

## Tried again

Tried again on 2026-12-30, commit `3e3b4e4`, Node 22.22.2, PostgreSQL 17.12. Fresh
`bookshop_p10b` at 1.4.0, `ix_orders_customer` dropped by hand, upgraded with the rebuilt
runner; all cases of the script ran to the end (exit 0). **Still there:** after the upgrade
`ix_orders_customer` is still gone — it is not in the list of indexes after the upgrade — and
the run still says it succeeded. The part that would rebuild it (`orders-add-ix-orders-currency`
is a different index; `ix_orders_customer` comes from the 1.4.0 install and is not a part of the
1.5.0 script) is not re-examined, so the loss is never noticed.

```text
[17:04:50] Dropped ix_orders_customer
[17:04:51] Done: 3 steps ran.
[17:04:51] --- indexes after upgrade ---   (ix_orders_customer absent; ix_orders_currency present)
```

Log: `/workspace/logs/play10-replay.log`.
