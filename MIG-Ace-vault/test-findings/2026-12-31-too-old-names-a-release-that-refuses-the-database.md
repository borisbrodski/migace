---
type: finding
date: 2026-12-31
commit: 0f7ddac (product as of 0c224df)
spec: T7
severity: misleads
status: in a spec
---

# "Install an older version first, the release 2.0.0": and 2.0.0 refuses the database

## What I did

The tree of T7: 2.x began at 1.1.0. 1.2.0 and 1.3.0 came later on the line 1.x, and were merged into 2.1.0 and 2.2.0. On the line 3.x the baseline moves to 2.0.0 (`mig baseline 2.0.0 --release 2.0.0`), `mig archive` takes the old snippets out of the script, and 3.4.0 is released.

An installation at 1.3.0, the last release of its line, wants to go to 3.4.0. I did what each message says.

## What I expected, and why

The page *A database that is too old for a release*: "**"the release 1.2.0"** is the release to install first", and "You go back as far as the messages lead you, and then forward one release at a time." So the named release takes the database.

## What I saw

| Step | Answer |
|---|---|
| `start` of 3.4.0 | refused: "Two ways out: finish the upgrade before, with the phase finish of its script; or upgrade with the application stopped, without a phase." |
| `migrate` of 3.4.0, as told | refused: "This database is older than the oldest version that this version of the application can upgrade: its ledger does not have the snippet 20260216-0900-written-by, which is archived. **Install an older version of the application first, the release 2.0.0**, and upgrade the database with it." |
| `start` and `migrate` of 2.0.0, as told | refused: "This database has run the snippet 20260202-0900-headline, which this script does not have. […] **Start the version of the application that this database is at, or a later one**" |

The host stands where they began, and each message sent them to the next one. Nothing was changed at any step.

There is a way, and no message names it: 1.3.0 → 2.2.0 → 3.4.0, both without downtime. At the end the schema is that of a fresh install.

| Installation at | The message names | It takes the database | What works |
|---|---|---|---|
| 1.1.0 | 2.0.0 | yes | 2.0.0, then 3.4.0 |
| 1.2.0 | 2.0.0 | **no** | 2.1.0, then 3.4.0 |
| 1.3.0 | 2.0.0 | **no** | 2.2.0, then 3.4.0 |

## How often

Every time, for each database at a release of the older line that the baseline release does not have. PostgreSQL 18.

It needs a project with two lines and a baseline that is the first release of the newer one. That is an obvious place for it: "nobody is on 1.x any more" is true until one installation comes back.

## What I think the cause is

The message takes the release at which the baseline stands. It does not ask whether that release has all snippets that the ledger of the database has. `mig archive` said nothing about it either, although the release files in the project show that 1.2.0 and 1.3.0 have snippets that 2.0.0 lacks.

## The scenario as data

`tests/field/tree/paths.mjs`, installations `too-old-1.3`, `too-old-1.2` and `too-old-1.1` (a refused move is written as such and the installation goes on with the next release of its path):

```text
node tests/field/tree/installations.mjs results.jsonl too-old-1.3 too-old-1.2 too-old-1.1
```
