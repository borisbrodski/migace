---
layout: ../../layouts/Doc.astro
title: Switching rolling upgrades on and off
description: How a project that exists starts to upgrade while its application runs, step by step, and how it goes back.
lead: Rolling upgrades are a setting of the project. This page switches them on in a project that has releases and databases already, and off again. Every command of it was run as it stands here.
audience: developer
---

The project of this page is the [bookshop](/docs/bookshop/) a few releases later. Its baseline stands at release 1.1.0, the snippets of that baseline are in `archive/`, and the releases 1.1.1, 1.2.0, 1.2.1 and 1.3.0 came after it. The shops run 1.3.0, and a few still run 1.2.0. Until now every upgrade meant closing the shop for some minutes.

What rolling upgrades are, and which changes they allow, is on [Zero-downtime changes](/docs/zero-downtime/). This page is only about the switch.

## Before you switch on

Three things that no command can find out for you:

- **Which releases still run somewhere.** An upgrade can start only from a release that you name here.
- **Which is the oldest of them.** It becomes the HA baseline: the oldest release from which a rolling upgrade is proven.
- **Whether every database ran the script of its release.** A database holds the fingerprint of the script that it ran last, and the release file records the fingerprint of the script of the release. A rolling upgrade starts only where the two are the same. A database that ran a script that was built between two releases gets its first upgrade with the application stopped, once.

## Switching on

There are two ways. The command takes the steps for you. The steps by hand come behind it: they are what the command does, and you can follow them one at a time.

### With one command

`mig ha enable` asks what only you know: the name of the setup, and for every release whether instances of it can still be running. Without a terminal you give both as options. Here the releases 1.2.0, 1.2.1 and 1.3.0 can be running, and every other release gets `ha-relevant: false`:

<!-- in a project of its own -->
```text
$ mig ha enable --name bookshop --relevant 1.2.0,1.2.1,1.3.0 --yes
The plan:
  migace.yaml
    name: bookshop
    ha.enabled: true
    ha.baseline: 1.2.0
  releases/1.1.0.yaml
    ha-relevant: false
  releases/1.1.1.yaml
    ha-relevant: false
  releases/1.2.0.yaml
    ha-relevant: true
  releases/1.2.1.yaml
    ha-relevant: true
  releases/1.3.0.yaml
    ha-relevant: true
  The HA baseline is 1.2.0: mig test makes a walk of a rolling upgrade from 1.2.0, 1.2.1 and 1.3.0.
  Triggers of schema/ that a person has to read, because a trigger fires for the old and the new version alike: trg_order_item_total on order_item (schema/120-functions.sql:27). When it is right for both, list it: ha.triggers.allowed. See https://migace.openbrod.org/docs/zero-downtime#triggers
  Tried in a copy of the project: the proof passes, with 3 walks of a rolling upgrade.
wrote migace.yaml
wrote releases/1.1.0.yaml
wrote releases/1.1.1.yaml
wrote releases/1.2.0.yaml
wrote releases/1.2.1.yaml
wrote releases/1.3.0.yaml

mig test
schema A   built from schema/                               ok
1.1.0      loaded from baselines/1.1.0/                     ok
1.1.0      migrated: 8 snippets, 15 parts                   ok
1.1.0      test data: order_status, orders                  ok
1.1.0      compared: A = B                                  ok
1.1.0      run again: nothing left to do                    ok
ha 1.2.0   at 1.2.0: baseline 1.1.0, 6 snippets, 13 parts   ok
ha 1.2.0   test data up to 1.2.0: order_status, orders      ok
ha 1.2.0   start: 2 snippets, 2 parts; 1.2.0 still works    ok
ha 1.2.0   start: the new version works; test data: no rows ok
ha 1.2.0   views and functions of 1.2.0: as they were       ok
ha 1.2.0   finish: 1 snippet, 1 part; A = finished          ok
ha 1.2.0   proven from 1.2.0 in 0.8 s                       ok
ha 1.2.1   at 1.2.1: baseline 1.1.0, 7 snippets, 14 parts   ok
ha 1.2.1   test data up to 1.2.1: order_status, orders      ok
ha 1.2.1   start: 1 snippet, 1 part; 1.2.1 still works      ok
ha 1.2.1   start: the new version works; test data: no rows ok
ha 1.2.1   views and functions of 1.2.1: as they were       ok
ha 1.2.1   finish: 1 snippet, 1 part; A = finished          ok
ha 1.2.1   proven from 1.2.1 in 0.8 s                       ok
ha 1.3.0   at 1.3.0: baseline 1.1.0, 8 snippets, 15 parts   ok
ha 1.3.0   test data up to 1.3.0: order_status, orders      ok
ha 1.3.0   start: 0 snippets, 0 parts; 1.3.0 still works    ok
ha 1.3.0   start: the new version works; test data: no rows ok
ha 1.3.0   views and functions of 1.3.0: as they were       ok
ha 1.3.0   finish: 0 snippets, 0 parts; A = finished        ok
ha 1.3.0   proven from 1.3.0 in 0.8 s                       ok
install    installed on an empty database                   ok
install    compared: A = installed                          ok
install    run again: nothing left to do                    ok

Proven with 1 baseline and 3 walks of rolling upgrades.

What no command can do for you:
  Check that every database holds the fingerprint of a release with a walk: 1.2.0, 1.2.1, 1.3.0. mig has no connection to your databases.
  The phase start of an upgrade says so when a database holds another fingerprint, and names the way out: one upgrade with the application stopped.
  The manual: https://migace.openbrod.org/docs/switching-rolling-upgrades/
```

- **It tries everything in a copy of the project first.** Nothing of your project changes until the plan is shown and you say yes; `--yes` says it beforehand, and `--dry-run` shows the plan and ends. Then every file is written, or none.
- **It proposes the HA baseline.** That is the oldest release that you named. When the proof fails with it, because a snippet that it does not have yet cannot run while the application runs, the command tries the next release, and the plan names each release that it leaves behind, with the snippet and the reason. A database at such a release gets its upgrade with the application stopped.
- **It lists the triggers of `schema/`.** A person has to read them; see [Triggers](/docs/zero-downtime/#triggers). The command puts none on the list `ha.triggers.allowed`.
- **It says first what stands in the way of a proof:** a project without a baseline of the dumps, and a release file of the older form.
- **It ends with what no command can do:** to check that every database holds the fingerprint of its release. That is the third point of the list above.

In a project that has rolling upgrades already, the command changes nothing and names the two commands of the steps below. There is no command for switching off; see [Switching off](#switching-off).

### By hand

#### 1. Say so in `migace.yaml`

<!-- write migace.yaml -->
```yaml
dialects: [postgresql]
name: bookshop
ha:
  enabled: true
  triggers:
    allowed: [trg_order_item_total]
```

- **`ha.enabled`** is the switch.
- **`name`** names the setup. You need it in a cluster, where a pod proves that it belongs to this setup; see [Rolling upgrades in Kubernetes](/docs/host/kubernetes/). Without a cluster it does nothing.
- **`ha.triggers.allowed`** lists the triggers of `schema/` that you have looked at. A trigger exists once and fires for the writes of the old and of the new version alike, so no proof shows that it is right for both. Without the list every command warns about each trigger. Read [Triggers](/docs/zero-downtime/#triggers) before you put a name there.

#### 2. Say for every release whether it can be running

MIG-Ace assumes nothing here. Any command now stops and names the releases that do not say it:

```text
$ mig test
mig test: releases/1.1.0.yaml does not say whether instances of the release can be running when the next upgrade starts. Set it with: mig release 1.1.0 --ha-relevant, or: mig release 1.1.0 --not-ha-relevant.
releases/1.1.1.yaml does not say whether instances of the release can be running when the next upgrade starts. Set it with: mig release 1.1.1 --ha-relevant, or: mig release 1.1.1 --not-ha-relevant.
releases/1.2.0.yaml does not say whether instances of the release can be running when the next upgrade starts. Set it with: mig release 1.2.0 --ha-relevant, or: mig release 1.2.0 --not-ha-relevant.
releases/1.2.1.yaml does not say whether instances of the release can be running when the next upgrade starts. Set it with: mig release 1.2.1 --ha-relevant, or: mig release 1.2.1 --not-ha-relevant.
releases/1.3.0.yaml does not say whether instances of the release can be running when the next upgrade starts. Set it with: mig release 1.3.0 --ha-relevant, or: mig release 1.3.0 --not-ha-relevant.
```

In the bookshop, nobody runs 1.1.0 and 1.1.1 any more:

```text
$ mig release 1.1.0 --not-ha-relevant
changed releases/1.1.0.yaml
  ha-relevant: false
$ mig release 1.1.1 --not-ha-relevant
changed releases/1.1.1.yaml
  ha-relevant: false
$ mig release 1.2.0 --ha-relevant
changed releases/1.2.0.yaml
  ha-relevant: true
$ mig release 1.2.1 --ha-relevant
changed releases/1.2.1.yaml
  ha-relevant: true
$ mig release 1.3.0 --ha-relevant
changed releases/1.3.0.yaml
  ha-relevant: true
```

The command changes one key of the release file and nothing else. Commit the files.

#### 3. Name the HA baseline

```text
$ mig ha-baseline
HA baseline: none
Set it with: mig ha-baseline <release>. The releases with ha-relevant: true: 1.2.0, 1.2.1, 1.3.0.
$ mig ha-baseline 1.2.0
wrote migace.yaml
  ha.baseline: 1.2.0
  mig test makes a walk of a rolling upgrade from: 1.2.0, 1.2.1, 1.3.0
```

A release that says `ha-relevant: true` and is older than the HA baseline gets no walk, and the command says so. Set such a release to `--not-ha-relevant` when nobody runs it.

#### 4. Prove it

```text
$ mig test
schema A   built from schema/                               ok
1.1.0      loaded from baselines/1.1.0/                     ok
1.1.0      migrated: 8 snippets, 15 parts                   ok
1.1.0      test data: order_status, orders                  ok
1.1.0      compared: A = B                                  ok
1.1.0      run again: nothing left to do                    ok
ha 1.2.0   at 1.2.0: baseline 1.1.0, 6 snippets, 13 parts   ok
ha 1.2.0   test data up to 1.2.0: order_status, orders      ok
ha 1.2.0   start: 2 snippets, 2 parts; 1.2.0 still works    ok
ha 1.2.0   start: the new version works; test data: no rows ok
ha 1.2.0   views and functions of 1.2.0: as they were       ok
ha 1.2.0   finish: 1 snippet, 1 part; A = finished          ok
ha 1.2.0   proven from 1.2.0 in 0.8 s                       ok
ha 1.2.1   at 1.2.1: baseline 1.1.0, 7 snippets, 14 parts   ok
ha 1.2.1   test data up to 1.2.1: order_status, orders      ok
ha 1.2.1   start: 1 snippet, 1 part; 1.2.1 still works      ok
ha 1.2.1   start: the new version works; test data: no rows ok
ha 1.2.1   views and functions of 1.2.1: as they were       ok
ha 1.2.1   finish: 1 snippet, 1 part; A = finished          ok
ha 1.2.1   proven from 1.2.1 in 0.8 s                       ok
ha 1.3.0   at 1.3.0: baseline 1.1.0, 8 snippets, 15 parts   ok
ha 1.3.0   test data up to 1.3.0: order_status, orders      ok
ha 1.3.0   start: 0 snippets, 0 parts; 1.3.0 still works    ok
ha 1.3.0   start: the new version works; test data: no rows ok
ha 1.3.0   views and functions of 1.3.0: as they were       ok
ha 1.3.0   finish: 0 snippets, 0 parts; A = finished        ok
ha 1.3.0   proven from 1.3.0 in 0.8 s                       ok
install    installed on an empty database                   ok
install    compared: A = installed                          ok
install    run again: nothing left to do                    ok

Proven with 1 baseline and 3 walks of rolling upgrades.
```

There is one walk for every release that can be running. Each goes from the baseline to its release, runs the phase `start`, checks that the older and the new version both work, runs the phase `finish`, and compares the result with `schema/`.

Two things can stop you here, and both come from snippets that were written when the shop still closed for an upgrade:

- **A walk fails** because a part takes something from the older version. The message names the part. If the release of that walk runs nowhere any more, move the HA baseline to a later release.
- **The build stops** because a snippet takes a view or a function away for a time. The message names the release to move the HA baseline to: a snippet that the HA baseline has runs in no rolling upgrade.

A snippet that the HA baseline already has is not held to the rules of rolling upgrades. The bookshop shows it: its release 1.2.0 widened the total of an order under two views, which is a warning here and would be an error in a new snippet.

### The first release with rolling upgrades

The next change is a rename, which needs both phases. You write it as before:

<!-- write migrations/20261201-0900-book-written-by.migql.yaml -->
```yaml
migration: 20261201-0900-book-written-by
uid: 01JK0000000000000000000001
doc: The author of a book is stored as written_by

parts:
  - rename-author:
      doc: Renames the column author of book to written_by.
      column-rename: { table: book, from: author, to: written_by }
```

<!-- in schema/101-generated.sql, "  author      varchar(200)  not null," becomes -->
```sql
  written_by  varchar(200)  not null,
```

```text
$ mig test
schema A   built from schema/                               ok
1.1.0      loaded from baselines/1.1.0/                     ok
1.1.0      migrated: 9 snippets, 16 parts                   ok
1.1.0      test data: order_status, orders                  ok
1.1.0      compared: A = B                                  ok
1.1.0      run again: nothing left to do                    ok
ha 1.2.0   at 1.2.0: baseline 1.1.0, 6 snippets, 13 parts   ok
ha 1.2.0   test data up to 1.2.0: order_status, orders      ok
ha 1.2.0   start: 3 snippets, 3 parts; 1.2.0 still works    ok
ha 1.2.0   start: the new version works; test data: no rows ok
ha 1.2.0   views and functions of 1.2.0: as they were       ok
ha 1.2.0   finish: 2 snippets, 2 parts; A = finished        ok
ha 1.2.0   proven from 1.2.0 in 0.8 s                       ok
ha 1.2.1   at 1.2.1: baseline 1.1.0, 7 snippets, 14 parts   ok
ha 1.2.1   test data up to 1.2.1: order_status, orders      ok
ha 1.2.1   start: 2 snippets, 2 parts; 1.2.1 still works    ok
ha 1.2.1   start: the new version works; test data: no rows ok
ha 1.2.1   views and functions of 1.2.1: as they were       ok
ha 1.2.1   finish: 2 snippets, 2 parts; A = finished        ok
ha 1.2.1   proven from 1.2.1 in 0.8 s                       ok
ha 1.3.0   at 1.3.0: baseline 1.1.0, 8 snippets, 15 parts   ok
ha 1.3.0   test data up to 1.3.0: order_status, orders      ok
ha 1.3.0   start: 1 snippet, 1 part; 1.3.0 still works      ok
ha 1.3.0   start: the new version works; test data: no rows ok
ha 1.3.0   views and functions of 1.3.0: as they were       ok
ha 1.3.0   finish: 1 snippet, 1 part; A = finished          ok
ha 1.3.0   proven from 1.3.0 in 0.8 s                       ok
install    installed on an empty database                   ok
install    compared: A = installed                          ok
install    run again: nothing left to do                    ok

Proven with 1 baseline and 3 walks of rolling upgrades.
$ mig release 1.4.0 --ha-relevant
wrote releases/1.4.0.yaml
  fingerprint s1:…
  builds on 1.3.0
  1 new snippet
    20261201-0900-book-written-by, 1 part
$ mig compile
wrote build/migace/migration-script-pg.sql
  9 snippets, 16 parts, 6 replaceable objects
  fingerprint s1:…
  This is the script of the release 1.4.0.
```

A release now needs its status when it is made: `--ha-relevant` for a release that goes to the shops.

### Upgrade a database in two phases

On every database, with the script of 1.4.0:

```text
$ java -cp migace-runner.jar:postgresql.jar org.openbrod.migace.Main --url jdbc:postgresql://db/bookshop --user shop --phase start migration-script-pg.sql
20261201-0900-book-written-by, part rename-author: done
Done: 9 steps ran.
```

The table `book` has both columns now, and a trigger of MIG-Ace keeps them the same. Roll out version 1.4.0 of the application. When no instance of 1.3.0 is left:

```text
$ java -cp migace-runner.jar:postgresql.jar org.openbrod.migace.Main --url jdbc:postgresql://db/bookshop --user shop --phase finish migration-script-pg.sql
Nobody checks whether older instances of the application still run: this run is not in a cluster.
20261201-0900-book-written-by, part rename-author: done
Views, functions, procedures and triggers: 0 created, 0 replaced, 0 dropped, 6 left alone.
Done: 1 step ran.
The database is marked as finished at this release, s1:5442…. Instances of an older release cannot start from now on.
```

The last line is there after every phase `finish`, also after one that had no part to run: from that moment an instance of 1.3.0 that starts is refused.

If the phase `start` is refused, the database is not at a release that the script names as compatible:

```text
FAILED: The database is finished at s1:a58f…. The phase start of this script, s1:5442…, runs on a database that is
finished at a release which the script names as compatible, or that it has started itself. Compatible are the releases
1.2.0 (s1:1c7e…), 1.2.1 (s1:9b03…) and 1.3.0 (s1:e46a…); this database holds the fingerprint of none of them. It has
run another script: one that was built before a release, or one that no release file records. Two ways out: finish the
upgrade before, with the phase finish of its script; or upgrade with the application stopped, without a phase.
```

Then upgrade this database once with the application stopped, which is the same command without `--phase`. From then on it holds the fingerprint of a release, and the next upgrade can be a rolling one.

## Switching off

### 1. Finish every database

A database that is started and not finished still has what only the phase `finish` takes away: the old column of a rename, and the trigger of MIG-Ace. Run `--phase finish` on every database first. The meta table says where a database is:

```text
$ psql -c "select value from mig_meta where key = 'phase'"
 finished s1:4bba…
```

### 2. Say so in `migace.yaml`

<!-- write migace.yaml -->
```yaml
dialects: [postgresql]
name: bookshop
ha:
  enabled: false
  baseline: 1.2.0
  triggers:
    allowed: [trg_order_item_total]
```

The other keys can stay, and so can `ha-relevant` in the release files. They mean nothing while the switch is off, and they are right again when you switch on.

### 3. Build and prove

```text
$ mig compile
wrote build/migace/migration-script-pg.sql
  9 snippets, 16 parts, 6 replaceable objects
  fingerprint s1:…
$ mig test
schema A   built from schema/                               ok
1.1.0      loaded from baselines/1.1.0/                     ok
1.1.0      migrated: 9 snippets, 16 parts                   ok
1.1.0      test data: order_status, orders                  ok
1.1.0      compared: A = B                                  ok
1.1.0      run again: nothing left to do                    ok
at 1.4.0   the release 1.4.0 on baseline 1.1.0              ok
at 1.4.0   migrated: 0 snippets, 0 parts                    ok
at 1.4.0   test data: no rows                               ok
at 1.4.0   compared: A = B                                  ok
at 1.4.0   run again: nothing left to do                    ok
install    installed on an empty database                   ok
install    compared: A = installed                          ok
install    run again: nothing left to do                    ok

Proven with 1 baseline.
```

The script has no phases now, and a run does everything in the order of the snippets. Your snippets stay as they are. A part that says `phase: finish` is built like any other part, and one warning says so:

```text
migrations/20261215-0900-drop-stock.migql.yaml:4:5: warning: The part "drop-stock" has "phase: finish", which means nothing here:
the project has no ha.enabled, and a run does every part in the order of the snippets.
```

`mig release` no longer takes `--ha-relevant`.

### 4. Upgrade with the application stopped

Run the script without `--phase`, as before rolling upgrades. On a database that you forgot to finish it stops and changes nothing:

```text
ERROR: This database is in the middle of a rolling upgrade: it is started at s1:4bba…, and the phase finish of that
script has not run. This script has no phases, because the project has no ha.enabled, and it changes nothing here. Run
the phase finish of that script first, which is the script of the project with ha.enabled; then run this one.
```

The script of the project with `ha.enabled` is the one of the release that started the upgrade. Build it from that release, or switch on again for a moment, run `--phase finish`, and switch off.
