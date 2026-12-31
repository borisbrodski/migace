---
type: finding
date: 2026-12-31
commit: 404907f (product as of e4461cf)
spec: T8
severity: misleads
status: in a spec
---

# The query for failed parts on the page "Running migrations" fails

## What I did

After a failed upgrade of the bookshop on PostgreSQL 18.7 (Podman) I copied the query that the page shows under "You can query them like any table":

```sql
select snippet, part, attempt, error_message
from mig_part_run
where state = 'failed'
order by started_at desc;
```

## What I expected, and why

The failed part with its message. It is the only query of the manual for this, and it is needed when an upgrade has just failed.

## What I saw

```text
ERROR:  column "attempt" does not exist
```

The table has `snippet_name` and not `snippet`, and it has no column `attempt`. The attempts are the rows, in the order of `started_at`.

This one works: `select snippet_name, part, step, error_message, error_detail from mig_part_run where state = 'failed' order by started_at desc;`

## How often

Every time. The other blocks of the manual that read the ledger or the server (`mig_log`, `mig_meta`, `pg_stat_activity`) were run too and work.

## What I think the cause is

The page was written before the table, and no test runs the block. The page of the host is held against real output; this one is not.

## The scenario as data

`website/src/pages/docs/running-migrations.md`, the block that begins with `select snippet, part, attempt`.
