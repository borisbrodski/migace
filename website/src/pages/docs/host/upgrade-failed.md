---
layout: ../../../layouts/Doc.astro
title: An upgrade failed
description: For the person who runs the database - what you see when a step of an upgrade fails on your data, why the old version of the application goes on, and the two steps of the upgrade that repairs it.
lead: A step of an upgrade failed on a row that only your database has. Nothing is lost, and the version of the application that ran before goes on. This page shows what you see, what you tell the developers, and how the next release gets your database to its end.
audience: host
---

## What you see

The runner prints one line for every step of the migration script. At the step that fails, it prints the error of the database and stops:

<!-- scenario divide-by-zero: broken -->
```text
$ java -cp migace-runner.jar:postgresql.jar org.openbrod.migace.Main --url jdbc:postgresql://db.example.org:5432/bookshop --user bookshop --phase start migration-script-pg.sql
…
20261101-0900-book-language, part add-language: already done
20261201-0900-book-copies, part add-copies: done
20261201-0900-book-copies, part fill-copies: FAILED: division by zero
…
Stopped. Nothing after the failed part was run.
ERROR: 20261201-0900-book-copies, part fill-copies: division by zero
```

Each line names a group of steps and one step of it. The developers call the step a **part**, and you find it under this name in the script.

What this means for your database:

- **The steps before the failed one stay.** Each step is recorded when it ends.
- **The failed step changed nothing.** A statement that fails is rolled back by the database.
- **Nothing after it ran.**
- **The attempt is recorded,** with the statement and the error, in the table `mig_part_run`.

## The old version goes on

The steps of an upgrade that run while the application serves are chosen so that the version before still works with the database. A failure in the middle does not change that. The instances that run are not touched, and a new instance of the old version starts as before. Its check at the start still passes:

<!-- scenario divide-by-zero: broken -->
```text
$ java -cp migace-runner.jar:postgresql.jar org.openbrod.migace.Main --url jdbc:postgresql://db.example.org:5432/bookshop --user bookshop --check migration-script-pg.sql
The schema "public" is up to date: s1:9396a376….
```

Here the script is the one of the version that runs. So you do not have to act at once. Do not start the new version of the application: its check fails, because its upgrade has not ended.

## What you tell the developers

Send them the lines from `FAILED` on. They hold the step and the error of the database. If you can, add the rows that the statement met: the developers have no database like yours, and their tests passed.

You then have two ways.

**Repair the rows yourself.** If you know which rows are wrong and may change them, do it, and run the same script again. It goes on at the step that failed. This is the fastest way, and your database is then like every other one of that release.

**Wait for a release with the repair.** The developers correct the step. Their tool then also tests the upgrade of a database that stopped where yours did.

## If nothing was wrong with your rows

A step can also stop because another session held a lock for too long, or because the connection to the database was lost. Then nothing has to be repaired. Run the same script again, as you started it: it goes on at the step that stopped.

The rest of this page is for the other case: you leave that release out and take a later one.

## The upgrade to the release with the repair

It takes two steps on a database where an upgrade failed.

### 1. The upgrade while the application runs is refused

If you start the next upgrade as you always do, with the application running, the runner stops before its first step:

<!-- scenario divide-by-zero: broken -->
```text
$ java -cp migace-runner.jar:postgresql.jar org.openbrod.migace.Main --url jdbc:postgresql://db.example.org:5432/bookshop --user bookshop --phase start migration-script-pg.sql
FAILED: The upgrade of this database to another release failed and was not repaired: 20261201-0900-book-copies, part fill-copies failed on 2026-12-02 03:12 UTC, in a run of the script 1.5.0 (s1:27a78966…). A rolling upgrade does not start from what that run left. The instances of the application that run now are not touched and go on. To upgrade this database, stop the application and run this script without a phase. Or, if what stopped that run is gone, finish the upgrade to that release with its own script first.
```

This is on purpose. A database on which an upgrade stopped half-way is in a state that no release has. Nobody tested an upgrade from it with an application running at the same time. So MIG-Ace does not try, and changes nothing.

The last sentence of the message is the way of the section before: if a lock or a lost connection stopped the run, finish the upgrade to that release with the script of that release. After it, this upgrade runs as usual.

### 2. Stop the application and run the script in one go

Choose an hour, stop the application, and run the script without `--phase`:

<!-- scenario divide-by-zero: broken -->
```text
$ java -cp migace-runner.jar:postgresql.jar org.openbrod.migace.Main --url jdbc:postgresql://db.example.org:5432/bookshop --user bookshop migration-script-pg.sql
…
20261201-0900-book-copies, part add-copies: already done
20261201-0900-book-copies, part fill-copies: done
Views, functions, procedures and triggers: 0 created, 0 replaced, 0 dropped, 5 left alone.
Done: 1 step ran.
```

The run goes on at the step that failed, with the corrected statement. Then start the new version of the application. Its check passes.

From here on your database is like every other one. The next upgrade can again run while the application serves.

## If you repaired the rows yourself

Then the script of the release that failed ran to its end, and nothing of this page applies any more: the next upgrade starts as usual. The runner knows it from its records. A failed attempt counts only until a run has ended well.

## In a cluster

With the Helm chart of [Rolling upgrades in Kubernetes](/docs/host/kubernetes/), the first phase runs in the pods of the new version or in a Job. On a database where an upgrade failed, that phase is refused with the message above, the new pods do not become ready, and the old pods serve on. For the run in one go, scale the application to zero, run the script without a phase as a Job or from a shell, and upgrade the release.

## From the other side

How the developers repair such a step, and how their tests play your database: [A release shipped a mistake](/docs/shipped-a-mistake/).
