---
layout: ../../../layouts/Doc.astro
title: A database that is too old for a release
description: For the person who runs the database - what happens when a release meets a database that is older than the oldest one it can upgrade, what the message says, and the way through an older release.
lead: A release can upgrade many older databases, and not every one that ever existed. When yours is too old, the script says so before it changes anything, and names the release to install first.
audience: host
---

## Why a release has a limit

Every release brings one migration script, and the script holds the steps of all the releases before it, back to some point. A database that is at any release since that point is upgraded in one run, however many releases it jumps over.

The developers move that point forward from time to time: steps that every database in use has run long ago leave the script. A database that has not run them is then older than the script can upgrade.

You meet this in two places:

- **An installation that was not upgraded for a long time,** and now jumps over many releases at once.
- **A backup from long ago** that you restore and want to bring to the release of today.

## What you see

The run stops before its first step. It changes none of your tables.

```text
FAILED: This database is older than the oldest version that this version of the application can upgrade: its ledger does not have the snippet 20250301-0900-old, which is archived. Install an older version of the application first, the release 1.2.0, and upgrade the database with it. Then install this version again.
```

- **The name in the middle,** here `20250301-0900-old`, is a step of an old release that this database never ran. The developers call the file of such steps a **snippet**. You do not need the name; it is there for them.
- **"the release 1.2.0"** is the release to install first. Where the developers did not record it, the message says `one that still has this snippet` in its place, and you ask them which release that is.

An application that starts on such a database does not start: its check finds a database that does not fit its release, as after any upgrade that did not run.

## What to do

1. **Leave the new release.** Nothing was changed, so the version that ran before still fits the database and can serve.
2. **Get the release that the message names,** and upgrade the database with its script, as you upgrade with any release: [with the application stopped](/docs/host/upgrade-stopped/), or [without downtime](/docs/host/upgrade-without-downtime/) where that release allows it.
3. **Then install the new release again,** and run its script. The database is now inside what it can upgrade.

Where the release in between is itself too new for the database, its script says the same, with the release before it. You go back as far as the messages lead you, and then forward one release at a time.

## How to avoid it

Upgrade every installation within the time that the developers of your application support, and keep the scripts of the releases you jumped over until every database, and every backup that you may have to restore, is beyond them.

Look before the evening of the upgrade: `migace-runner status` and `migace-runner migrate --dry-run` say the same refusal, with the release to install first, and change nothing. Both end with the exit code 1, so a script of yours can ask too.
