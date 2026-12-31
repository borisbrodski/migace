---
type: finding
date: 2026-12-31
commit: ea58ef8 (product as of c53057b)
spec: T3
severity: misleads
status: in a spec
---

# A run that waits for a table names every session with a lock on any table of the schema as the holder

## What I did

A report has read `book` in a transaction that stays open. Four sessions of the application have read `customer`, `orders`, `order_item` and `review`. Then `start` of a release whose only part adds a column to `book`. Meanwhile I asked PostgreSQL itself with `pg_blocking_pids` whom the run waits for.

```sh
tests/field/t3/who-holds-the-lock.sh
```

## What I expected, and why

`host/upgrade-failed.md`: "It says so when it starts to wait, **with the session that holds the table**". One session does: the report.

## What I saw

```text
PostgreSQL says the run waits for: the-report

20261222-1051-book-language, part book-add-column-language: waiting for a lock. Held by another session:
  book: process 111, user postgres, application the-report, AccessShareLock since …;
  customer: process 133, user postgres, application shop-customer, AccessShareLock since …;
  order_item: process 131, user postgres, application shop-order_item, AccessShareLock since …;
  orders: process 139, user postgres, application shop-orders, AccessShareLock since …;
  review: process 118, user postgres, application shop-review, AccessShareLock since …. Each try takes at most 5s; tries: without a limit.
```

In a cluster with three pods under 50 requests a second, the same message named **18 sessions on `book` and more on five other tables, in 55 entries**. One of them, the psql session of the report, was the one to end. The others were connections of the application that had just been let through when the try was over, and nothing tells them apart. A host who believes the message ends the sessions of the application.

## How often

3 of 3 on a small database (PostgreSQL 17.12), and in the one play in the cluster that I read for it.

## What I think the cause is

`migace_blockers()` in `databases/postgresql/src/script.ts` reads every granted lock on every table of the schema, after the try has ended. It asks neither which table the step needs, nor whether the mode is in conflict, nor `pg_blocking_pids`. After the try has ended the statements that queued behind the run have their locks too, so they are named as holders of what they waited for. A session whose transaction is older than the start of the try would already be a much shorter list.

This is not `t2-lock-timeout-error-does-not-name-holder.md`: there an index build names nobody.

## The scenario as data

```json
{ "steps": [ { "install": "1.3.0" }, { "upgrade": "1.4.0", "phase": "start", "lock": { "table": "book", "mode": "access share", "seconds": 16 }, "others": ["customer", "orders", "order_item", "review"] } ] }
```
