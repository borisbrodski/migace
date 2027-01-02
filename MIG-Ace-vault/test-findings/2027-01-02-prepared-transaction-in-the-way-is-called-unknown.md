---
type: finding
date: 2027-01-02
commit: 74f454c8 (product as of 9ff06c15)
spec: T6 (locks), a scenario of my own
severity: misleads
status: in a spec
---

# An upgrade waits without an end for a prepared transaction, and calls it "another session: unknown", or says nothing

## What I did

A Java application with XA, one transaction over two databases, prepares a transaction and stops before the end. PostgreSQL keeps it, with its locks, and no session belongs to it:

```sql
begin; update book set title = 'x' where id = 1; prepare transaction 'order-4711';
```

Then an upgrade that needs the table, on PostgreSQL 18 with `max_prepared_transactions = 10`. The measure is the same change held by an ordinary session.

## What I saw

| The part | Held by an ordinary session | Held by a prepared transaction |
|---|---|---|
| `alter table book add column …` | "Held by another session: book: process 100, user postgres, application bookshop-web, RowExclusiveLock since …" | "Held by another session: **unknown**" |
| `update book …` of the same row | the same, with the process | "Held by another session: **unknown**" |
| `create index concurrently` | "waits for every transaction of this database that began before it … Open now: process 169 …" | **no word at all** |

The run waits rightly, and goes on as soon as the transaction has ended; the rows are right. But it waits without a limit, and a prepared transaction that its program has forgotten does not end by itself, and a restart of the server does not end it either. The host looks for a session, and there is none in `pg_stat_activity`.

## What I expected, and why

Its name. The ordinary session is named so well that the host knows at once what to do, and here the same is possible:

```sql
select gid, prepared, owner from pg_prepared_xacts where database = current_database();
```

In `pg_locks` the lock of such a transaction has no `pid`, which is how one knows it. What the host then needs is `commit prepared '…'` or `rollback prepared '…'`, and the word that the application has to say which of the two.

## How often

Every time. Prepared transactions are off in PostgreSQL by default; who uses JTA with two databases has them on, and the ones that stay behind are their known trouble.

## What I think the cause is

The list of who is in the way joins `pg_locks` with `pg_stat_activity` by the process number. The statement outside a transaction lists the sessions alone.

## The scenario as data

`MIG= RUNNER= node tests/field/search/prepared-transaction-in-the-way.mjs`
