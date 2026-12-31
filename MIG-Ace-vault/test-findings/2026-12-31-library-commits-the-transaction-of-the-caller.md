---
type: finding
date: 2026-12-31
commit: 5209543 (product as of e4461cf)
spec: T8
severity: misleads
status: in a spec
---

# The library commits an open transaction of the caller, also when there is nothing to migrate

## What I did

A connection with autocommit off, on which the caller has inserted a row and not committed. Then `MigAce.forSchema(connection, "public").migrateIfRequired()`, then `connection.rollback()`. PostgreSQL 18.7 (Podman), the bookshop of the tree.

The same with Hibernate 7.4.18 and the example of the page "Running migrations": the `EntityManager` has begun a transaction and written a row, `session.doWork(connection -> MigAce.forSchema(connection, "public").migrateIfRequired())` is called, and then the caller calls `rollback()`.

## What I expected, and why

The page says of a connection that is handed over: "It leaves the connection open and gives it back with the autocommit setting it had", and "The connection goes back to your pool as it came". Whoever reads that and rolls back expects the row to be gone; or expects MIG-Ace to refuse a connection with an open transaction.

## What I saw

| The call | It ended | The row of the caller after the rollback |
|---|---|---|
| The database is up to date, nothing to do | well | **is there** |
| A full run 1.1.0 → 2.0.0 | well | **is there** |
| An older script, which is refused: "This run changed nothing." | with `MigrationFailedException` | **is there** |
| The example of the page with Hibernate, nothing to do | well | **is there** |

No message says that a transaction was committed. The caller that catches the exception and rolls back keeps half of its work.

## How often

Every time, 4 of 4.

## What I think the cause is

`MigAce.exec(Connection)` calls `connection.setAutoCommit(true)`, and JDBC commits an open transaction there. The run needs autocommit, because each statement is a transaction of its own. The README of the Java client says that autocommit is switched on; what that means for an open transaction, neither it nor the page says.

The driver knows whether a transaction is open. A refusal before the first statement ("this connection has an open transaction") would answer it, or a sentence on the page beside the example with the `EntityManager`.

## The scenario as data

`tests/field/search/Library.java` with the word `open`, and `tests/field/search/Shop.java` for Hibernate.

Apart from this, the promise holds: see [the connection comes back as it was](t8-played.md).
