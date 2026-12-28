---
layout: ../../../layouts/Doc.astro
title: Hosting an application that brings MIG-Ace
description: For the person who answers for the database - what MIG-Ace does to it, what it never does, the rights it needs, and the path through these pages.
lead: At the end of this path you can install the database of such an application and upgrade it, with the application stopped or while it runs. You can let your platform do each step, or do each step by hand at the hour you choose. And when a run fails, you know what it left behind and how to go on.
audience: host
---

## Who this is for

You run an application that somebody else develops. You answer for its database, and perhaps for the cluster it runs in. You may be a database administrator, an operator of a platform, or the one person who runs the application at home.

You do not need to know how the developers write their migrations. These pages use the words of a database, and nothing else.

## What you get from the developers

Every release of the application carries two things for you:

- **One SQL file, the migration script.** It holds every change that the database of this release needs, for a database of any earlier release. You can open it and read it: every step has a description, and after it a sentence that says what the step does to a database in use, such as which lock it takes.
- **A small program that runs the script,** the runner. The application can call it at its start, your platform can call it, or you call it from a shell.

There is nothing else to install. MIG-Ace has no server and no agent, and it keeps no state outside your database.

## What MIG-Ace does to your database

- **It works in one schema.** You name the schema when you run the script. Its records, its lock and everything it changes are in that schema.
- **It changes what the script says,** in the order of the script: tables, columns, indexes, constraints, rows, and the views, functions and triggers of the application.
- **It keeps its records in seven tables of that schema.** Their names start with `mig_`. The script creates them at its first run and keeps them up to date itself.
- **It takes one lock for the schema while it runs.** A second run on the same schema waits, finds nothing left to do and ends. Runs on two schemas do not wait for each other.
- **It records every attempt,** also one that never ended because the connection or the server went down. The next run sees it and goes on from there.

The seven tables:

| Table | What it holds |
|---|---|
| `mig_run` | One row for every run: when it ran, how it ended, and which script it was. |
| `mig_meta` | The state of the database in a few lines: which script ran last without a failure, and whether an upgrade is between its two steps. The application reads this table at its start. |
| `mig_log` | One line for every event of a run: started, done, failed, skipped, waiting for a lock, trying again. |
| `mig_part_run` | Every attempt of every statement: the SQL that ran, how long it took, the full error, and for an attempt that got no lock, which session held it. |
| `mig_snippet` | The state of every group of statements that belong together: done, failed, skipped. |
| `mig_object` | The views, functions and triggers that a run installed, so that the next run sees which of them changed. |
| `mig_batch` | How far a change of many rows has come that runs in portions, so that it goes on where it stopped. |

You can read them like any table, and a backup takes them along. A database that you restore elsewhere knows its own history.

## What it never does

- **It never reads or writes another schema** or another database. If the application uses a table of another schema, you name that schema, and only then the run looks there.
- **It never fills an empty schema by accident.** A run that finds neither tables nor records changes nothing and stops, unless you call it with `--install`. So a wrong address or a wrong schema name does not create a second database.
- **It never leaves a statement half done.** A statement and its record are saved together or not at all.
- **It never runs a step twice.** What the records show as done is skipped, whatever release the database comes from.
- **It never ignores what it does not understand.** A parameter that the script does not know stops the run before anything changes.
- **It never changes anything that is not in the script.** What a run will do, you can read before the run.
- **It never keeps your session changed.** When the application calls the runner on one of its own connections, the connection comes back with the settings it had.

## Changes of your own to the schema

Do not change the schema of the application in a way that means something to it, such as an index of your own on one of its tables. A run knows what the releases built and nothing else. It does not carry your change through an upgrade: an index of yours on a column that an upgrade replaces goes with the column, and a constraint of yours can stop a step.

If you need such a change, take it away before an upgrade and add it again after it. Better still, ask the developers to ship it, so that every installation has it and every upgrade is tested with it.

## A database that reads a backslash the old way

Your database may be set to read a backslash in a text as PostgreSQL did before version 9.1 (`standard_conforming_strings = off`), because the application once needed it. You do not have to change that for an upgrade.

A run switches the setting for its own session to the standard and gives the session back as it was. One step can be different: where the developers wrote SQL of their own and say that their project reads it the old way, that one statement is read the old way, whatever your database is set to. No other session is touched, so the application goes on as it is while an upgrade runs.

When your database and the project of the developers read differently, a run tells you once:

```text
This database reads a backslash in an ordinary text another way than the project of this script: standard_conforming_strings is off here, and on for the native SQL of the project. The native SQL of the script is read as the project says, not as this database does, and everything else of the run the standard way. No other session of the database is touched. See https://migace.openbrod.org/docs/host/#a-database-that-reads-a-backslash-the-old-way
```

This is information, and nothing to repair. The developers proved the upgrade with the reading of their project, and that is the reading it runs with on your database.

## How it connects, and what a pooler means

A run needs one connection to the database that stays its own from the first statement to the last. On it, the run holds a lock for its schema, so that never two runs work at the same time. The database takes this lock away when the connection ends, however it ends. That lock, and no entry in a table, says whether a run is going on.

- **An instance that meets a run waits for it.** An application that upgrades the database at its own start, and finds a run of another instance, waits until that run has ended, and says so in its log once a minute. It asks the database for the lock every tenth of a second and never blocks anything. By default it waits for as long as the run takes. You can set a limit, `--wait-for-run <seconds>` for the runner; after it the start fails and says that the application is to be started again when the migration has finished.
- **A run that dies is noticed.** If the connection of a run is lost, or its process is stopped, the lock is free again within about a second: MIG-Ace asks the database to look at its client that often. The next run says that the run before it ended without a word, and goes on where that one stopped. Nobody waits for a run that is gone. A PostgreSQL server on Windows cannot look at its client in the middle of a statement; there the lock is free when the statement that was running has ended.
- **Do not put a pooler in transaction mode between the runner and the database.** Such a pooler, PgBouncer with `pool_mode = transaction` for example, gives every transaction of a client the next free connection to the server. Then the lock of a run belongs to no one: a second run can get the same lock, and the lock can stay held when the run is over. The script itself also fails there, with `unrecognized configuration parameter`, because it keeps its state in its session. This was tried with PgBouncer 1.16 on PostgreSQL 14. Connect the runner, and an application that upgrades or checks at its start, to the server itself or through a pooler in session mode. The other connections of the application may go through any pooler.

## The rights it needs

| Who | Needs |
|---|---|
| The database user that runs the script | The right to create and change objects in the schema. Usually this is the owner of the schema. |
| The database user of the application, if it is another one | The right to read `mig_meta`. The application checks there, at its start, that the database fits its release. |

Whether the application's own user may change the schema is your choice. Both ways are supported, and both have a page in this path.

The whole list, with a user that only looks and with the rights in a cluster, is on [The rights that MIG-Ace needs](/docs/host/rights/).

## The path

These pages follow, in this order. Each is written for you, and none sends you to a page for developers to understand a step.

1. **What MIG-Ace does to a database, and what it never does.** This page.
2. **[Upgrading from a command line](/docs/host/command-line/):** the runner, the file with your databases, and where a password comes from. The pages after it use these commands.
3. **[Running the script with psql](/docs/host/with-psql/):** the same upgrade without a program of MIG-Ace, and what you give up for it.
4. **[The first install](/docs/host/first-install/),** into an empty database.
5. **[An upgrade with the application stopped](/docs/host/upgrade-stopped/).**
6. **[An upgrade without downtime](/docs/host/upgrade-without-downtime/):** its two steps, `start` and `finish`, and who decides when each of them runs.
7. **[In a cluster](/docs/host/kubernetes/):** the three ways to run `start`, and two ready sets of values, one that automates and one that leaves every step to you.
8. **[The values of the chart](/docs/host/chart-values/):** every setting of the chart, to look things up in.
9. **[OpenShift](/docs/host/openshift/).**
10. **[An upgrade failed](/docs/host/upgrade-failed/):** what it leaves, and how to go on.
11. **[A database that is too old for a release](/docs/host/database-too-old/):** what the script says, and the way through an older release.
12. **[What a message means](/docs/host/messages/),** and what to do: the messages of an application that does not start and of a run that stops.
13. **[The rights that MIG-Ace needs](/docs/host/rights/),** in the database and in a cluster.

Not written yet: the settings of the connection that an application needs when it is upgraded without downtime.

## From the other side

The developers of your application have a path of their own: [Writing migrations](/docs/developer/). You do not need it to run their releases.
