---
layout: ../../../layouts/Doc.astro
title: What a message means, and what to do
description: For the person who runs the database - the messages with which an application refuses to start and with which a run stops before it changes anything, each with what it means and what to do.
lead: MIG-Ace stops rather than guess. An application that finds a database which does not fit its release does not start, and a run that finds a database it should not change changes nothing. Each says why. This page lists what they say.
audience: host
---

The texts below are those of the programs, word for word. Where a message names something of yours, a schema, a fingerprint or a table, the page has `…`.

A **fingerprint** names one release of the migration script exactly: `s1:` and a long row of digits. A database holds the fingerprint of the script that last ran on it to its end, and an application knows the fingerprint of the script that it was built with. Most messages of this page are about the two not being the same.

## The application does not start

An application that brings MIG-Ace checks the database when it starts. It reads one small table, and changes nothing. When the database fits, it writes one line and goes on:

<!-- a message of MIG-Ace -->
```text
The schema … is up to date: ….
```

Otherwise it writes one of the messages below as an error into its log, and ends.

### The database was never set up

<!-- a message of MIG-Ace -->
```text
The schema … is empty: it has no ledger of MIG-Ace and no table. Nothing is installed there unless the caller allows it: MigAce.forSchema(...).installIfEmpty().migrateIfRequired() in the application, or the runner with --install.
```

The schema is empty. Either this is a new database, and then somebody has to say so: see [The first install](/docs/host/first-install/). Or the address points at the wrong database, which is what the refusal is there for. Look at the address first.

<!-- a message of MIG-Ace -->
```text
The schema … has no ledger of MIG-Ace: its table … is not there. Run the migration script of this build first.
```

The schema has tables, and none of MIG-Ace. No script of MIG-Ace has ever run here. Check the address and the name of the schema.

<!-- a message of MIG-Ace -->
```text
The schema … holds no fingerprint: no run of a migration script has ended there without a failure. Run the migration script of this build first.
```

A first run began here and did not come to its end. Run the script again; it goes on where it stopped.

### The database is at another release

<!-- a message of MIG-Ace -->
```text
This database is at release … (…), migrated on …. This build is release … (…), which is older. Start release … or a later one.
```

The database was upgraded to a later release than this application is. The database says which releases its own script knows as older, and this one is among them. Start the release that the message names, or a later one. A database that a build between two releases left says `a build after release …` and to start the build that it was migrated with.

<!-- a message of MIG-Ace -->
```text
This database is at release … (…), migrated on …. This build is release … (…), which is newer. Run the migration script of this build first.
```

The application is of a later release than the database. The upgrade of the database has not run. Run it: [with the application stopped](/docs/host/upgrade-stopped/) or [without downtime](/docs/host/upgrade-without-downtime/).

<!-- a message of MIG-Ace -->
```text
The schema … is not at the state of this application: the database holds the fingerprint …, and this build has …. Which of the two is the newer one, they do not say. If this build is newer, run its migration script first. If the database is newer, start the build that it was migrated with, or a later one.
```

The database and the application are of two builds, and neither says which is the older one: the database was last migrated by a version of MIG-Ace that did not record its release, or one of the two is a build between two releases.

- **The application is newer.** The upgrade of the database has not run. Run it: [with the application stopped](/docs/host/upgrade-stopped/) or [without downtime](/docs/host/upgrade-without-downtime/).
- **The application is older.** Somebody started a version from before the last upgrade. Its script changes nothing on a newer database, where it can tell: see [A database that has been further](#a-database-that-has-been-further). Start the version that the database is at. `status` of the runner says which release that is.

### On a replica

<!-- a message of MIG-Ace -->
```text
This server is a replica: it only reads, and it may be behind its primary. The migration script cannot run here. Wait until the replica has caught up, or look at the primary. What the replica holds now: …
```

The application, or the check of the runner, looked at a server that only reads, and what it found there does not fit. Behind the colon stands one of the messages above, as the replica holds it now. A replica applies what its primary did a moment later, so right after an upgrade it can still show the release before. Nothing that the message says to run can run on a replica. Wait, and start the application again; if the message stays, look at the primary with `status` of the runner. A replica that fits the application says nothing of this.

### A run is going on, or stopped in the middle

<!-- a message of MIG-Ace -->
```text
A run of the migration script on the schema … has not ended…. Wait for its end. If it was interrupted, run the migration script of this build again.
```

Somebody is upgrading this database right now. Wait. An application that is set to wait does that itself, and starts when the run has ended.

<!-- a message of MIG-Ace -->
```text
The last run of the migration script on the schema … ended without a word…. Its session was lost, or its process was stopped. Nothing is wrong with what it left: …, and it goes on there.
```

A run began and is gone: its connection broke, or its process was stopped. The database knows that, because the lock of the run is free. Nothing is damaged. The end of the message says what to run again.

<!-- a message of MIG-Ace -->
```text
The last run of the migration script on the schema … gave up at a lock…. Nothing is wrong with the database: run the migration script of this build again when the table is free.
```

A step of the run needed a table for itself, did not get it in the time it was given, and the run ended. Find what holds the table, a long transaction or a report, and run the script again.

<!-- a message of MIG-Ace -->
```text
The last run of the migration script on the schema … failed…. Repair what that run reported, then run the migration script of this build.
```

A step failed, on the rows or on the configuration of this database. The message names the step, and the run said why. What to do then is a page of its own: [An upgrade failed](/docs/host/upgrade-failed/).

### In the middle of an upgrade without downtime

<!-- a message of MIG-Ace -->
```text
The phase start of a migration script on the schema … has not ended…. This application starts when the phase start of its script has ended.
```

The first step of the upgrade, `start`, is running. A new version waits for its end. The same message exists for a `start` that gave up at a lock and for one that failed, each with what to run again.

<!-- a message of MIG-Ace -->
```text
The schema … is being finished at …: the phase finish of that migration script has begun…. This build has …. A release that is older than the one that is being finished does not start any more: the phase finish may already have removed what it needs.
```

The second step, `finish`, has begun for a newer release, and this application is of the older one. From that moment the older version no longer starts, also when `finish` failed. Start the new version. This is why `finish` is your deliberate call: see [An upgrade without downtime](/docs/host/upgrade-without-downtime/).

### The application may not look

<!-- a message of MIG-Ace -->
```text
The fingerprint of the schema … cannot be read: the user of the connection has …. The check needs usage on the schema and select on its table ….
```

The user of the application lacks a right. Give it: [The rights that MIG-Ace needs](/docs/host/rights/).

### In a cluster: a pod does not say what it is

<!-- a message of MIG-Ace -->
```text
The variable … is not set: the pod does not say which setup it belongs to.
```

In Kubernetes every pod of the application names its application and its release, so that the last step of an upgrade can see which versions still run. A pod that does not, or that names another release than the one it holds, does not start. This is a mistake in the chart of the application, or in the values of this release: the image and the fingerprint do not belong together. See [The values of the chart](/docs/host/chart-values/#what-changes-from-release-to-release), and tell the developers.

## A run stops before it changes anything

These come from the migration script itself, whoever runs it: the runner, `psql`, or the application.

<!-- a message of MIG-Ace -->
```text
The schema … of the database … is empty: it has no ledger of MIG-Ace and no table. This run does not install a new schema there, and changes nothing. If this is the database that the application is to start on, allow the install: the parameter install=yes, which a runner takes as --install and the Java API as installIfEmpty().
```

An upgrade met an empty schema. It does not build a new one unless you say that this is wanted: see [The first install](/docs/host/first-install/). An upgrade that is pointed at a wrong, empty database stops here, and your application does not come up on a database without its data.

<!-- a message of MIG-Ace -->
```text
This schema has objects and no ledger of MIG-Ace: …. Adopting such a database is not available yet. This run changes nothing.
```

The schema has tables that MIG-Ace did not make and does not know. It never changes such a schema. Check the name of the schema; an application that brings MIG-Ace wants a schema of its own.

<!-- a message of MIG-Ace -->
```text
This database is in the middle of a rolling upgrade: it is started at …, and the phase finish of that script has not run. This script has no phases, because the project has no ha.enabled, and it changes nothing here. Run the phase finish of that script first, which is the script of the project with ha.enabled; then run this one.
```

An upgrade without downtime was started on this database and never finished, and the release that you run now does not upgrade in two steps any more. Finish the earlier upgrade with the script of its own release, then run this one.

### A database that has been further

A database does not go back to an older release. A script that finds a database which has been further than itself ends at once and changes nothing: it replaces no view and stores nothing. This happens when an older version of the application comes up once more, after a rollback or from an image that was not updated, and when somebody runs the wrong file.

<!-- a message of MIG-Ace -->
```text
This database is at … (…), migrated on …. This script is … (…), which is older. Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.
```

The database was upgraded to a later release, and its own script knows the release of this script as an older one. The message names both, such as `release 1.5.0 (s1:c9bd…)` and `release 1.4.0 (s1:02c7…)`. Start the version that the database is at.

<!-- a message of MIG-Ace -->
```text
This database is at … (…), migrated on …. This script is … (…), which does not know release …: the database names … among the releases before its own, so this build is older, or of a branch that does not have release …. Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.
```

The script is a build between two releases, such as `a build after release 1.2.1`, and the database is at a release that this build has never heard of, which came after the newest release that the build knows. That is a build of a developer or of a test system that met a database of a later release. Take a build that has the release of the database.

<!-- a message of MIG-Ace -->
```text
This database is at … (…), migrated on …. This script is … (…). This database has run the snippet …, which this script does not have. That happens when a later build than this one migrated the database, or when a release of another branch was installed that was not merged into this one. Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.
```

The database holds a change that this release has never had. Either a later build ran here, or a release of another line of development: a hotfix of an older line that the newer line did not take. Ask the developers which release holds the change that the message names. The database stays at what it is.

<!-- a message of MIG-Ace -->
```text
This database is at … (…), migrated on …. An upgrade to a later release has started on it: …. This script is … (…), the one that the upgrade started from, which is older. This run changed nothing: MIG-Ace has no way back to an older release. Until the phase finish of that upgrade has run, the version of the application that this script belongs to still works on this database: it checks the database and does not migrate it.
```

An upgrade without downtime is on its way, and this is the script of the release before it. That release still serves: its application starts and works, and its script has nothing to do. An application that migrates at its start says this in one line and goes on. Only when you run the script yourself is it a refusal.

<!-- a message of MIG-Ace -->
```text
The upgrade of this database to a later release is being finished: …. This script is … (…), the one that the upgrade started from, which is older. Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.
```

The second step of an upgrade without downtime has begun. From that moment the release before no longer starts: see [There is no way back after finish](/docs/host/upgrade-without-downtime/#there-is-no-way-back-after-finish).

Two more stops have pages of their own: [A database that is too old for a release](/docs/host/database-too-old/), and the refusal of an upgrade without downtime after an upgrade that failed, on [An upgrade failed](/docs/host/upgrade-failed/).

### A database of another product

A script that is sent to the wrong address ends at once and changes nothing, also where it would find nothing to do there.

<!-- a message of MIG-Ace -->
```text
This database is at … (…), migrated on …. This script is … (…). The histories of the two do not meet: the script knows no release …, and the database does not name … among the releases before its own. So this is the database of another product, or of a line of releases that this script does not come from. This run changed nothing. Send the script to the database that it belongs to.
```

The database is at a release that the script does not have among the releases before its own, and the database does not know the release of the script either. Look at the address first: it is most often the database of another application. Otherwise ask the developers whether this release comes from the line of releases that the database is at.

<!-- a message of MIG-Ace -->
```text
This database belongs to …: it is at … (…), migrated on …. This script is … (…) of …. This run changed nothing. Send the script to the database of ….
```

The database names another product than the script. Each is the name that the developers gave their project; the database keeps the one of the script that last migrated it.

## A run takes away a view of yours

A view, a function or a procedure that you made yourself in the schema of the application, and that reads a column or a table which a step changes or drops, is taken away by that step and does not come back. A dry run and `status` say so before, for each:

<!-- a message of MIG-Ace -->
```text
… would take away the … It is not in schema/ and would not come back; a run keeps in the log what brings it back.
```

**What to do:** nothing, if you can do without it. Otherwise run the upgrade, read the statements from the log, and run those that still fit: [A view of your own that a run takes away](/docs/host/command-line/#a-view-of-your-own-that-a-run-takes-away) shows the query.

The run says it again when it happens, and counts at its end:

<!-- a message of MIG-Ace -->
```text
Taken away, not of schema/: … (…). They do not come back; the log keeps what brings each back.
```

A materialized view holds data, and no run drops one. A dry run names the step that would stop at it:

<!-- a message of MIG-Ace -->
```text
… would stop: the materialized view … It holds data and is not dropped by a run; change it with a snippet first.
```

**What to do:** drop the materialized view yourself before the run, and build it again behind it. If it belongs to the application, tell the people who build it: the release has to change it.

## Where to read them

- **An application** writes the message as one error line into its log, and ends.
- **The runner** prints it and ends with a code that is not zero.
- **In a cluster** it is in the log of the pod, or of its init container: `kubectl logs`.
