---
layout: ../../layouts/Doc.astro
title: New and existing databases
description: How the ledger tables are created, how a new database is installed, and how a database that existed before MIG-Ace is adopted.
lead: You never set up MIG-Ace in a database by hand. The migration script looks at the database it is given and decides what to do.
audience: developer
---

## Three situations

| The script finds | What it does |
|---|---|
| The ledger tables | It **migrates**. Parts that are missing are applied. This is the normal case, described in [Running migrations](/docs/running-migrations/). |
| An empty database | It **installs**. It creates the ledger tables and the complete schema of the current release. |
| Tables, but no ledger | It **stops**. This database was not created by MIG-Ace. You adopt it once, see below. |

In all three situations you run the same script in the same way.

## A new, empty database

A fourth store, Lakeside Books, starts with release 1.4.0 of the bookshop. Its database is empty.

```text
$ java -cp migace-runner.jar:postgresql.jar org.openbrod.migace.Main \
    --url jdbc:postgresql://db.lakeside.example/bookshop --user bookshop_owner \
    --install migration-script-pg.sql

Empty database. Installing release 1.4.0.
  ledger tables                   created
  tables, indexes, sequences      created
  views, functions and triggers   created
  14 snippets                     recorded as included
Fingerprint s1:4be1…07c2 recorded.
```

**`--install` says that the empty database is meant.** Without it, a run on an empty database stops and changes nothing:

```text
The schema public of the database bookshop is empty: it has no ledger of MIG-Ace and no table. This run does not install a new schema
there, and changes nothing. If this is the database that the application is to start on, allow the install: the parameter install=yes,
which a runner takes as --install and the Java API as installIfEmpty().
```

An upgrade is easily pointed at a wrong database: a typing mistake in an address, a fresh volume in place of the old one. Such a database is empty, and a run that installed it without a word would give the application a new schema to start on, without its data. So the install is your decision. In Java it is `MigAce.forSchema(dataSource).installIfEmpty().migrateIfRequired()`; the [chart](/docs/host/kubernetes/#a-first-install) gives it on `helm install`. A database that has a ledger ignores it.

Three things happened:

- **The ledger tables were created.** There is no separate set-up script.
- **The schema was created in its final form**, from the files in the [schema folder](/docs/desired-schema/). No snippet ran. A new database does not need to repeat the history from 1.0.0 to 1.4.0.
- **Every snippet was recorded as `included`.** The ledger now says that this database already contains them. The next release applies only its own new snippets.

This is safe because the [proof loop](/docs/proof-loop/) checks it in every build: installing on an empty database and migrating an older release must give exactly the same schema.

### Rows a new database needs

Some tables need rows from the first day. In the bookshop that is `order_status`. The existing stores got these rows from the part `add-statuses` of a snippet. A new database runs no snippets, so the same rows also belong in the schema folder:

```sql
-- schema/130-reference-data.sql
insert into order_status (id, code, label) values
  (1, 'OPEN',      'Open'),
  (2, 'PAID',      'Paid'),
  (3, 'SHIPPED',   'Shipped'),
  (4, 'CANCELLED', 'Cancelled'),
  (5, 'UNKNOWN',   'Unknown');
```

`mig test` looks at this for you. Where a part of a snippet inserts rows with fixed values into a table, and the database that it builds from the schema folder has no row in that table, it warns:

```text
warning: 20260518-1000-order-status, part add-statuses inserts rows into order_status, and a database that is installed new has no row there: schema/ makes the table and not its rows. An installation that is upgraded has the rows, and a new one does not. Write the same insert into a file of schema/, behind the table. See https://migace.openbrod.org/docs/first-run/#rows-a-new-database-needs
```

It does not compare the rows themselves: a table that has rows in both places, and other rows in one of them, is not found. The setting `reference-tables`, which is to compare them, is not built yet.

## A database from an older release

This is the normal case. The ledger tells the script which snippets the database already has, and the script applies the rest. See [Running migrations](/docs/running-migrations/).

## A database that existed before MIG-Ace

The bookshop was already in production at three stores when the team started to use MIG-Ace, at release 1.0.0. Those databases had tables and no ledger. The script does not guess what such a database is:

```text
This database has tables but no MIG-Ace ledger.
If it is on a known release, run again with --adopt <release>.
Known releases: 1.0.0
```

You tell it once which release the database is on:

```text
$ java -cp migace-runner.jar:postgresql.jar org.openbrod.migace.Main \
    --url jdbc:postgresql://db.riverside.example/bookshop --user bookshop_owner \
    --adopt 1.0.0 migration-script-pg.sql

Adopting this database as release 1.0.0.
  schema                matches release 1.0.0
  ledger tables         created
Continuing with the migration.
```

From Java it is one more line:

```java
MigAce.fromJar(BookshopApp.class, "/migace/migration-script-pg.sql")
      .adopt("1.0.0")
      .exec(dataSource);
```

MIG-Ace does not simply believe you. It reads the real schema and compares it with the schema of the release you named. If they differ, nothing is changed:

```text
Cannot adopt this database as release 1.0.0. The schema differs:
  + column customer.fax          is in the database, not in release 1.0.0
  - index ix_orders_customer     is in release 1.0.0, not in the database
```

Why do you have to name the release at all? MIG-Ace can check the structure of a database. It cannot see which data changes the database has been through. You know that, so you say it.

You adopt a database once. After that it has a ledger, and `--adopt` is ignored.

## The ledger tables look after themselves

- The script creates the [ledger tables](/docs/running-migrations/) on the first run.
- When a newer MIG-Ace version needs another column in them, the script adds it at the start of the run.
- Their names start with `mig_`. If that clashes with your own tables, change `ledger.prefix` in the [project file](/docs/configuration/).
- They are not part of your schema. The comparison and the fingerprint leave them out, and you do not need entity classes for them.

## Two runs at the same time

Three application instances start together, and each one calls `MigAce.execFromJar(...)`. The script takes a lock in the database before it does anything. One instance migrates. The other two wait, find nothing left to do, and start.

The lock belongs to one schema of one database. Runs on two different schemas do not wait for each other.

## What the database user needs

| User | Needs |
|---|---|
| The user that runs the migration | The right to create and change objects in the schema. Usually this is the owner of the schema. |
| The application user, if it is a different one | Read access to `mig_meta`, for the [check at application start](/docs/running-migrations/). |
