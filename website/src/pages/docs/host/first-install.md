---
layout: ../../../layouts/Doc.astro
title: The first install
description: For the person who runs the database - how the schema of an application comes into an empty database, why that never happens without your word, and what a database with tables of somebody else gets.
lead: A new installation starts with an empty database. One run of the migration script builds everything the application needs in it. It does so only when you say that the empty database is meant.
audience: host
---

## What you prepare

- **A database, and in it a schema, that are empty.** The default schema `public` of a new database is fine.
- **A database user for the migration** who owns that schema, or may create tables in it. [The rights it needs](/docs/host/#the-rights-it-needs) has the list.
- **The files of the release** and the runner, as [Upgrading from a command line](/docs/host/command-line/) shows them.
- **The address of PostgreSQL itself.** Where PgBouncer or another pooler stands before the database, the application may use it, and the migration does not. The init container, the Job and the runner of a host take the address of PostgreSQL itself. [Which address a migration takes](/docs/host/which-address/) has your setup in a table.

The commands below are those of the runner in a shell. In a cluster the same step is a value of the chart: see [A first install](/docs/host/kubernetes/#a-first-install).

## Look before you install

`status` changes nothing. On an empty database it says so:

<!-- from the run of the download -->
```text
$ bin/migace-runner status --connection production
The database of the connection "production": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session.
It is empty: it has no table and no ledger of MIG-Ace. A run installs the schema only when it is allowed to: migace-runner migrate --install.
The script migration-script-pg.sql is 1.0.0 (s1:8343bd6a…).
An install builds the schema of this script. No part runs then: each is recorded as included.
```

Read the first line. It names the database that the connection really leads to.

## An empty database is not installed without your word

A plain run stops, and changes nothing:

<!-- from the run of the download -->
```text
$ bin/migace-runner migrate --connection production --yes
The full run of migration-script-pg.sql will change the database of the connection "production": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session, as the user bookshop_migration.
ERROR: The schema public of the database bookshop is empty: it has no ledger of MIG-Ace and no table. This run does not install a new schema there, and changes nothing. If this is the database that the application is to start on, allow the install: the parameter install=yes, which a runner takes as --install and the Java API as installIfEmpty().
```

The reason is the day on which an upgrade is pointed at the wrong place: a typing mistake in an address, a fresh volume where the old one should be. Such a database is empty. A run that installed it without a word would hand the application a new, empty schema, and the application would start on it as if nothing had happened, without its data.

## The install

<!-- from the run of the download -->
```text
$ bin/migace-runner migrate --connection production --install --yes
The full run of migration-script-pg.sql will change the database of the connection "production": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session, as the user bookshop_migration.
install, part 101-generated.sql: done
Installed. Every snippet is recorded as included.
```

What is in the schema now:

- **The tables, indexes and sequences of the application,** in the form of this release. Nothing of the history of older releases is replayed.
- **Its views, functions and triggers.**
- **The seven tables of MIG-Ace,** whose names start with `mig_`. They record that this database holds every change up to this release. The next release then runs only what is new in it.

The last line of the output uses a word of the developers: a **snippet** is one group of changes that they wrote. "Recorded as included" means that this database has them already, because it was built in its final form.

## Afterwards

<!-- from the run of the download -->
```text
$ bin/migace-runner status --connection production
The database of the connection "production": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session.
It is finished at 1.0.0 (s1:8343bd6a…).
The script migration-script-pg.sql is 1.0.0 (s1:8343bd6a…).
Nothing is left to run.
```

Now start the application. At its start it compares the release it was built for with what the database holds, and it starts only when the two fit. `check` asks the same question for you, before you start anything:

<!-- from the run of the download -->
```text
$ bin/migace-runner check --connection production
The schema of the connection is up to date: s1:8343bd6a….
```

## A database that has tables of somebody else

A schema that holds tables and no records of MIG-Ace was not made by it. Nothing is installed next to those tables, with `--install` or without:

<!-- from the run of the download -->
```text
$ bin/migace-runner status --connection other
The database of the connection "other": jdbc:postgresql://db.example.org:5432/inventory, the schema of the session.
It has no ledger of MIG-Ace: no script of MIG-Ace has run in this schema.
The script migration-script-pg.sql is 1.1.0 (s1:79a638fe…).
It does not run here: a schema with objects and no ledger is not one of MIG-Ace, and a run changes nothing in it.
```

<!-- from the run of the download -->
```text
$ bin/migace-runner migrate --connection other --install --yes
The full run of migration-script-pg.sql will change the database of the connection "other": jdbc:postgresql://db.example.org:5432/inventory, the schema of the session, as the user bookshop_migration.
ERROR: This schema has objects and no ledger of MIG-Ace: table inventory. Adopting such a database is not available yet. This run changes nothing.
```

Give the application a schema of its own: another database, or another schema of the same database, named with `schema:` in the file of connections.

A database of the application that is older than its first release with MIG-Ace is such a schema too. Taking it over is planned and not built.

## When the application installs by itself

The developers can let the application run the script at its own start, and they can allow it to install an empty database or not. Ask them which they chose. If the application may install, an empty database behind a wrong address gets a new schema at the next start; if it may not, the application stops with the message of this page, and you install with the command above.

## From the other side

How the developers make sure that an install and an upgrade give the same schema: [New and existing databases](/docs/first-run/).
