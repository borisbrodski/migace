---
type: finding
date: 2026-12-31
commit: fb13b0e (product as of e4461cf)
spec: T8
severity: breaks an upgrade
status: in a spec
---

# A refusal "too old" changes nothing, and after it the version that serves cannot start any more

## What I did

A database at 1.0.0 and an application 1.0.0 that serves. Somebody runs the script of 2.2.0 in full. It is refused, because 2.2.0 cannot upgrade a database this old, and the message names 1.1.0 as the release to install first. Then I started the application 1.0.0 once more, as a restart or one more pod does, and ran `start` of 1.1.0, as told.

## What I expected, and why

The page *A database that is too old for a release* says:

- "**Leave the new release.** Nothing was changed, so the version that ran before still fits the database and can serve."
- "**Get the release that the message names,** and upgrade the database with its script […] or without downtime where that release allows it." 1.1.0 allows it: without the refused run before, `start` of 1.1.0 goes through.

## What I saw

The tables are untouched, but the refused run writes `failed` under the key `run` of the meta table.

**1. The version that ran before does not start any more.** `MigAceCheck.verify()` in an application of 1.0.0, and `migace-runner check`:

```text
The last run of the migration script on the schema "public" failed. Repair what that run reported, then run the migration script of this build.
```

There is nothing to repair. A process that is already running goes on; a restarted one stays down. In the cluster (1.3.0 with three pods, the full run of 3.4.0 by hand, then one pod deleted) the new pod of 1.3.0 is in `CrashLoopBackOff`. When all three were replaced, all three were, and nothing served any more.

**2. "Run the migration script of this build" leads in a circle.** The runner and the library compare the fingerprint first, find that of 1.3.0, and send nothing; then the check refuses because of the mark, and says again to run the script:

| Script of 1.3.0, run by | It says | 1.3.0 starts after it |
|---|---|---|
| `migace-runner migrate`, and the runner with options alone | "The database is up to date", exit code 0 | **no** |
| the runner with `--packed`, as the chart calls it | "The database is up to date", then "The last run of the migration script […] failed. […] run the migration script of this build.", exit code 1 | **no** |
| an application with `migrateIfRequired()` | `SchemaOutOfDateException` with the same words | **no** |
| `psql` | "Nothing to do." | yes |
| `migace-runner migrate` with the script in a folder without its JSON file | "Nothing to do." | yes |

No message and no page names one of the last two.

**3. Where the installed release had no phases yet, the rolling upgrade to the release that the message names is refused:**

```text
FAILED: The database is at no state of an upgrade: no run of a migration script has ended on it without a failure. […] Compatible is the release 1.0.0 (s1:0e3b9d7e…); this database does not hold its fingerprint. It has run another script: one that was built before a release, or one that no release file records. Two ways out: finish the upgrade before, with the phase finish of its script; or upgrade with the application stopped, without a phase.
```

Three statements in it are false. A run has ended without a failure (row 1 of `mig_run`: `done`, 1.0.0). The database does hold the fingerprint of 1.0.0 (key `fingerprint`). It has run no other script. Of the two ways out, the first does not exist here, and the second is a downtime.

For this 1.0.0, the first release of its project, the runner does send the script again; after it the application starts and `start` of 1.1.0 goes through.

## How often

Every time, on PostgreSQL 15, 16 and 18, with the runner; the walk that found it did it with `psql` too. Eleven refusals, each followed by a start of the application and by the `start` that is allowed:

| Installed | Refused run | The installed version starts | `start` of the next release |
|---|---|---|---|
| 1.0.0 | **full run of 2.2.0: too old** | **no** | **refused** (1.1.0) |
| 1.3.0, the other tree | **full run of 3.4.0: too old** | **no** | goes through (2.2.0) |
| 1.0.0 | `start` of 2.2.0; `finish` of 1.1.0 | yes | goes through |
| 1.2.0 | full run of 1.1.0; full run and `start` of 2.0.0 | yes | goes through |
| 1.3.0, the other tree | `start` and `finish` of 3.4.0; full run of 1.2.0 and of 2.0.0 | yes | goes through |

So the lock-out comes with every "too old". The refused `start` comes where the installed release had no phases yet: its database has no key `phase`. A dry run of the new release leaves everything as it was.

## What I think the cause is

`migace_archived` in `databases/postgresql/src/script.ts` sets `migace.failed` and logs `failed`, as a part does that failed, and the end of the run records it as such. The refusal of an older script on a newer database and those of the phases leave the key `run` alone; this one does not. For the circle: the question behind `-- @migace stored-fingerprint` in the script. Without phases it gives the fingerprint only where the key `run` is `done`. With phases it takes the fingerprint from `finished s1:…` under the key `phase` first, and asks for `run` only where there is no such key. So the runner believes that nothing is to be done, and the check, which looks at `run`, says the opposite. For the refused `start`: without the key `phase`, `start` seems to take the state from the key `run`, and it says "does not hold its fingerprint" without having looked at the key `fingerprint`.

## The scenario as data

```text
RELEASES=<tree>/releases RUNNER=<migace-runner> tests/field/tree/after-a-refusal.sh 1.0.0 all 2.2.0 1.1.0
```

It was found by a random walk (`tests/field/tree/walks.mjs`, seed 7116, PostgreSQL 16, `PATHS=./paths-2.mjs`), which shrank to "installed 1.0.0; all 2.2.0; start 1.1.0". The walks now leave such a run out unless `KNOWN_TOO=yes` is given. In the cluster: `TOO_OLD=1 node tests/field/tree/cluster/in-cluster.mjs refused`.

The tree is made by `STORY=./story-2.mjs node tests/field/tree/build-tree.mjs`.
