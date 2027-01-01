---
type: finding
date: 2027-01-01
commit: 23414e6
spec: T12, T8
severity: misleads
status: corrected
---

# `status` and a dry run say "1 part would run" on a database that the run refuses as too old

## What I did

The page *A database that is too old for a release*: a database at 1.0.0, and the script of 2.0.0, whose first two snippets are in the archive. First `status` and `migrate --dry-run`, as somebody does who looks before an upgrade, then the run.

## What I expected, and why

That both name the refusal. *Upgrading from a command line*: they say what a run would do and change nothing.

## What I saw

```text
$ migace-runner status 2.0.0.sql
A full run has 1 part to run:
  20260601-0900-shelf, part add
$ migace-runner migrate --dry-run 2.0.0.sql
20260601-0900-shelf, part add: would run
Dry run: 1 part would run. Nothing was changed.
$ migace-runner migrate --yes 2.0.0.sql
Stopped. No part was run.
ERROR: This database is older than the oldest version that this version of the application can upgrade: …
```

`status` and the dry run end with the code 0. `check` says that the build is newer and to run its script, which is the refused one.

The run itself is right: it stops before the first step, its message leads to 1.2.0, and with 1.2.0 and then 2.0.0 the database gets there. But the page names two cases, an installation that was not upgraded for a long time and a restored backup. In both somebody plans the evening with a dry run, and learns in the evening that there is a release to install in between.

## How often

Always, at 1.0.0 and at 1.1.0.

## What I think the cause is

Before the repair of [[2026-12-31-no-dry-run-and-no-status-after-an-archive]] both ended here with an error, because the check makes a function. It seems that the check is now left out where nothing may be written.

## The scenario as data

`MIG=<mig.mjs> RUNNER=<migace-runner> tests/field/manual/too-old.sh`, the first two stories.

**Tried again on e269fe5, 2027-01-01:** right. `status` and the dry run both name the refusal and the release to install in between, and end with the code 1, at 1.0.0 and at 1.1.0.

Then every other refusal that I can produce, `tests/field/stories/dry-and-real.mjs`: eleven states of a database, from empty over "started", "finish failed" and "start failed" to the newest release, each with `migrate`, `start` and `finish` of three releases, with the runner and with `psql`. 198 times the dry run on the database and the run itself on a copy of it. **132 runs were refused, and each dry run refused them with the same words; 50 went through, and no dry run objected;** 16 failed at a row, which a dry run cannot know. No dry run changed a row or a column. While another run was at work, each of six dry runs said so within 0.3 seconds.

`check` still says of a database that is too old "Run the migration script of this build first", which the run then refuses. It is one step more on the way and no dead end.
