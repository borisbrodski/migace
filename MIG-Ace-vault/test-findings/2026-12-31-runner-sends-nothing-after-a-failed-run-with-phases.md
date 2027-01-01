---
type: finding
date: 2026-12-31
commit: 71dacf0 (product as of 5874435)
spec: M7.28
severity: disturbs a running application
status: corrected
---

# With phases: "Run the migration script of this build", and the runner says "up to date" and sends nothing

## What I did

A project with rolling upgrades, a database that is finished at 9.0.0. A part of 9.0.0 was left out by its condition. The rows changed, and a person ran `migace-runner migrate --decide-again`, as the page of the command line says. The part failed at a row, the row was repaired, and the script of 9.0.0 was run again.

The same state comes about in another way: a full run of a release that is [refused as "too old"](2026-12-31-too-old-locks-out-the-version-that-serves.md).

## What I expected, and why

- The start check says it: "Repair what that run reported, **then run the migration script of this build.**" After that the application starts.
- The page *An upgrade failed*: "run the same script again. It goes on at the step that failed."
- M7.28-AC-10: `status`, a dry run and `migrate` say the same.

## What I saw

| Asked, in this order, after the repair | Answer |
|---|---|
| `status` | "It is finished at 9.0.0 […] The phase start has 1 part to run: 20270111-0900-late-repair, part raise (failed at its last try)" |
| `migrate` | "**The database is up to date**", exit code 0; the part did not run |
| `check`, and so every application at its start | "The last run of the migration script […] **failed**: 20270111-0900-late-repair, part raise. Repair what that run reported, then **run the migration script of this build.**" |

And so on in a circle. An application that runs stays up, one that is restarted does not start. An application with `migrateIfRequired()` throws the same words as `SchemaOutOfDateException` at each start.

| Script of the same release, run by | Goes on at the part |
|---|---|
| `migace-runner migrate`; the runner with options alone; with `--packed`, as the chart calls it | **no** |
| the library, `migrateIfRequired()` | **no** |
| the runner with `--always` or once more with `--decide-again` | yes |
| `psql` | yes |

`--always` is the way out, and neither the message nor the page of a failed upgrade names it.

After `start --decide-again` that failed it is milder: the application starts, `status` names the part that failed, and `start` says that it has run.

**Without phases all of this works:** the runner sends the script, the part runs, the application starts.

## How often

Every time. `tests/field/conditions/decided-once.mjs` on PostgreSQL 15 and 18: with phases, 4 of the 7 plays "the part fails" (the runner in `migrate`, `start` and `finish`, and the library), and not one of the 3 without phases. After "too old" on PostgreSQL 15 and 18, and in the cluster, where the pods of the serving version stayed in `CrashLoopBackOff`.

## What I think the cause is

The question behind `-- @migace stored-fingerprint` in the script. Without phases it gives the fingerprint only where the key `run` is `done`. With phases it takes it from `finished s1:…` under the key `phase` first, and looks at `run` only where there is no such key. So the runner believes that nothing is to be done, and the check, which does look at `run`, says the opposite.

## The scenario as data

```text
tests/field/conditions/build.sh <folder>
RELEASES=<folder>/ha RUNNER=<migace-runner> node tests/field/conditions/decided-once.mjs
```

For the way over "too old": `TOO_OLD=1 node tests/field/tree/cluster/in-cluster.mjs refused`.

**Tried again on 46cdf25, 2027-01-01:** right. `decided-once.mjs` with the releases built anew: none of 14 plays in one go and none of 32 with phases is broken, among them each failed part that is repaired and sent again.
