---
layout: ../../../layouts/Doc.astro
title: An upgrade without downtime
description: For the person who runs the database - an upgrade in two steps while the application serves. What each step changes, which versions of the application work in between, and who decides when the second step runs.
lead: The application keeps serving while its database is upgraded. The price is a second step, and a decision that only you can make - when no instance of the old version is left.
audience: host
---

## The idea

Some changes of a database do no harm to the version that runs: a new table, a new column that may be empty. Others would break it: a column that it still reads is dropped. The developers sort every change of a release into one of two groups, and their tests check the sorting. You run the groups as two steps:

| Step | What it changes | Which versions work afterwards |
|---|---|---|
| **start** | everything that the old version can live with | the old one and the new one |
| *you replace the instances of the application* | | |
| **finish** | the rest | the new one only |

The developers have to switch this on for the application. If they have not, there is only [the upgrade with the application stopped](/docs/host/upgrade-stopped/).

## Before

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

A **part** is the developers' word for one step of the script. `status` sorts the steps by the two phases.

## Start

Run it at any hour. The old version keeps working during it and after it.

<!-- from the run of the download -->
```text
$ bin/migace-runner start --connection production --yes
The phase start of migration-script-pg.sql will change the database of the connection "production": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session, as the user bookshop_migration.
20261222-1051-book-language, part book-add-column-language: done
Done: 1 step ran.
```

A start that is not allowed stops before its first step: on a database of a release that this script does not know as one to start from, and on a database where an earlier upgrade failed. The message names the reason.

**What the application has to expect.** Where `start` changes many rows, it changes them in portions, and each portion holds its rows for a moment. A statement of the application on such a row waits for the portion, which is short. And where the application holds a row that a portion needs, the portion gives way: it waits half of the time after which PostgreSQL looks for a deadlock, which is half a second unless your server says otherwise, lets its rows go, pauses, and comes back with a smaller portion. So the application loses no transaction to the upgrade, and the upgrade does not fail by the application. Under heavy load a `start` takes longer, and says so once it has waited for a second.

## Between the two steps

The database now carries both versions. The check that each version makes at its own start passes for both. Here with the files of the new release:

<!-- from the run of the download -->
```text
$ bin/migace-runner check --connection production
The schema of the connection is up to date: s1:79a638fe….
```

and here with the script of the release before, which you still have:

<!-- from the run of the download -->
```text
$ bin/migace-runner check --connection production releases/1.0.0/migration-script-pg.sql
The schema of the connection is up to date: s1:8343bd6a….
```

So you can replace the instances one by one, and an old instance that restarts in between still comes up. Take the time you need: hours or days are fine. `status` says where you are:

<!-- from the run of the download -->
```text
$ bin/migace-runner status --connection production
The database of the connection "production": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session.
An upgrade to 1.1.0 (s1:79a638fe…) is started and not finished.
The script migration-script-pg.sql is 1.1.0 (s1:79a638fe…).
No part is left to run. The phase finish has not run yet: it marks the database as finished at this release.
```

One thing waits while an upgrade is started: the next upgrade. A database takes the first step of another release only when the last one is finished.

## Finish

**Run it when no instance of the old version is left, and none can come back.** From this step on the old version does not work with the database, and it does not start on it either.

<!-- from the run of the download -->
```text
$ bin/migace-runner finish --connection production --yes
The phase finish of migration-script-pg.sql will change the database of the connection "production": jdbc:postgresql://db.example.org:5432/bookshop, the schema of the session, as the user bookshop_migration.
Nobody checks whether older instances of the application still run: this run is not in a cluster.
No part of the phase finish had to run.
The database is marked as finished at this release, s1:79a638fe…. Instances of an older release cannot start from now on.
```

A release without a step for this phase still needs it: it is what marks the database as finished.

## Who decides when

| | Start | Finish |
|---|---|---|
| **From a shell,** as on this page | you, at any time | you. Nobody can check for you that the old instances are gone: the second line above says so, and with a keyboard it stands in the question before the run. |
| **In a cluster,** with the chart | the new pods, a Job, or you | a Job after the rollout, which asks the cluster for every pod that uses the database and stops when it finds one of an older release |

The ways of a cluster are on [Rolling upgrades in Kubernetes](/docs/host/kubernetes/).

## There is no way back after finish

Before `finish`, going back is a matter of the application alone: start the old version again, and it works. The changes of `start` stay in the database and do no harm. Do not run the script of the old version yourself: it has nothing to do there, and it says so and changes nothing. An application that migrates at its start knows this and starts.

After `finish`, the old version cannot use the database. Going back then means your backup. So keep the two steps apart for as long as you want to be able to go back by a redeploy.

## If a step fails

- **Start fails:** the old version keeps serving. Nothing after the failed step ran.
- **Finish fails:** the new version keeps serving, and the old one is already shut out.

Both cases, and what the next upgrade needs then, are on [An upgrade failed](/docs/host/upgrade-failed/).

## From the other side

How the developers sort the changes, and how their tests check that the old version still works after `start`: [Zero-downtime changes](/docs/zero-downtime/).
