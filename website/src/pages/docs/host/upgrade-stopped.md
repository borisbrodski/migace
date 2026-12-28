---
layout: ../../../layouts/Doc.astro
title: An upgrade with the application stopped
description: For the person who runs the database - the simple way to upgrade. Stop the application, run the migration script once, start the new version. What you see, how you know it is done, and when this way is the only one.
lead: This is the upgrade with a maintenance window. Nothing uses the database while it changes, so every change of the release can be made in one run.
audience: host
---

## When to take this way

- **You have a window** in which the application may be down, and you prefer one simple step to two.
- **The release notes of the developers ask for it.** A release can hold a change that no running version can live with.
- **An earlier upgrade failed on this database.** Then the next upgrade runs only this way: see [An upgrade failed](/docs/host/upgrade-failed/).

The other way, with the application running, is [An upgrade without downtime](/docs/host/upgrade-without-downtime/).

## The steps

1. **Make your backup,** as before any change of a database. MIG-Ace makes none and restores none.
2. **Look:** `status` says what the database is at and what the script would do. It changes nothing.
3. **Stop every instance of the application.**
4. **Run the script once.**
5. **Start the new version.**

## Look

<!-- from the run of the download -->
```text
$ bin/migace-runner status --connection production
The database of the connection "production": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session.
It is finished at 1.0.0 (s1:8343bd6a…).
The script migration-script-pg.sql is 1.1.0 (s1:79a638fe…).
The phase start has 1 part to run:
  20261222-1051-book-language, part book-add-column-language
The phase finish has nothing to run.
```

The developers call a step of the script a **part**. `status` lists the steps by the two phases of an upgrade without downtime; a run with the application stopped makes both, one after the other.

## Run

<!-- from the run of the download -->
```text
$ bin/migace-runner migrate --connection stopped --yes
The full run of migration-script-pg.sql will change the database of the connection "stopped": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session, as the user bookshop_migration.
20261222-1051-book-language, part book-add-column-language: done
Done: 1 step ran.
```

- **The first line** names the database that will change. With a keyboard the command asks `Go on? [y/N]` after it; `--yes` answers for a script of yours. With `--dry-run` the command changes nothing and lets the script say what it would do.
- **One line for each step,** when it is done. A long step writes lines of its own while it runs.
- **Each step is recorded when it ends.** A run that is cut off, by you or by a lost connection, is continued by the next run at the step where it stopped.

## Done

<!-- from the run of the download -->
```text
$ bin/migace-runner status --connection stopped
The database of the connection "stopped": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session.
It is finished at 1.1.0 (s1:79a638fe…).
The script migration-script-pg.sql is 1.1.0 (s1:79a638fe…).
Nothing is left to run.
```

Start the new version of the application. Its own check at the start now passes. The old version does not start any more on this database: it would find a database of a newer release.

## A second run does nothing

Running the script again is safe. The runner asks the database first, and sends nothing to one that is at the release already:

<!-- from the run of the download -->
```text
$ bin/migace-runner migrate --connection stopped --yes
The full run of migration-script-pg.sql will change the database of the connection "stopped": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session, as the user bookshop_migration.
The database is up to date: s1:79a638fe….
```

So a script of yours that upgrades many databases can run the same command on each, also on those that are done.

## Several releases at once

A database can leave releases out. The script of a release holds every change since the oldest release that it supports, and runs those that this database lacks. `status` shows them before you run.

## If a step fails

The runner stops at the step, prints the error of the database, and runs nothing after it. The steps before stay. What you do then is on its own page: [An upgrade failed](/docs/host/upgrade-failed/).

## From the other side

How the developers prove such an upgrade before a release, on a copy of an old database with data: [The proof loop](/docs/proof-loop/).
