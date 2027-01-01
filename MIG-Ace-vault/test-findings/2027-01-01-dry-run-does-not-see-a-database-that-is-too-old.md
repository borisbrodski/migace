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
