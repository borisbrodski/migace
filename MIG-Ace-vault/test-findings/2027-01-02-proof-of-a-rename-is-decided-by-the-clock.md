---
type: finding
date: 2027-01-02
commit: a5dc7ec5 (product as of 9ff06c15)
spec: T10 (renames)
severity: breaks an upgrade
status: corrected
---

# The same project is proven five times of six, and its release stops on every server: the clock decides, and the old times are gone

## What I did

`updated_at` of the bookshop is set by a trigger for every update, with `clock_timestamp()`. Release 1.1.0 renames it to `changed_at` with `column-rename`, in a project with rolling upgrades. `schema/` has the new function and the trigger `set_time` that runs it, and the function of before stays. I ran `mig test` six times without changing a file, and then the release on PostgreSQL 18, each time on a new database with two books of 2020 and 2021. Nothing wrote between the phases.

## What I saw

| The trigger | `mig test`, six times | `migrate` on a server, six times | `start` and `finish`, six times |
|---|---|---|---|
| `set_time`, `clock_timestamp()` | **5 proven, 1 red** | **6 stop** | **6 stop at `finish`** |
| `set_time`, `now()` | 6 red | 6 stop | 6 stop at `finish` |
| `a_touch`, either function | 6 red, "loses values that it writes" | 6 right | 6 right |

Three things in it:

1. **The proof is a matter of luck.** One project, two answers.
2. **The run that stops has changed the rows.** After it, `updated_at`, the old column, holds the time of the run in both rows. 2020 and 2021 are nowhere in the database any more. The message says "The old column stays, and nothing was changed", which is true of `finish` alone: the copy before it did it.
3. **The message leads in a circle.** It names a write without the trigger, as by replication; there was none. "Make them the same in those rows" is an update, the trigger sets the time again, and both directions of the repair leave two rows that differ. With `alter table … disable trigger` around the repair, `finish` goes. (`repair-that-makes-it-again.mjs`)

## What I expected, and why

The same answer each time, and the one that a server gives. With `now()` the proof does its work, and no customer sees any of this.

## How often

As in the table. It needs a trigger that sets the renamed column itself, with a time that moves within a transaction, and a name that sorts behind `mig_sync_…`.

## What I think the cause is

The cause of the stop is known: [the trigger of the application fires after that of MIG-Ace](2027-01-01-rename-and-a-trigger-of-the-application-on-the-same-column.md). New is the luck. PGlite's clock has whole milliseconds: 1,000 calls of `clock_timestamp()` in one statement gave one single value, and no value had a finer part. So the two times of a row are mostly the same there, `finish` finds no row that differs, and the proof goes on. A server counts microseconds, and they always differ. That the milliseconds make the difference in this proof I conclude from that; I did not trace it in the proof.

Then everything that compares two times of one statement can be proven by luck, not the rename alone.

## The way out

A name for the trigger that sorts before `mig_sync_`: the values are right on the server, but the proof is red, rightly by its own rule: a time that the old version sets itself does not stay. Or the rename with the application stopped (`touched.mjs` shows it for another column; for this one I did not play it).

## The scenario as data

`MIG= RUNNER= node tests/field/values/proof-that-changes-its-mind.mjs`, and `repair-that-makes-it-again.mjs` beside it.

Beside it, and no finding: a rolling rename of **another** column sets `updated_at` of every row to the time of the run (`the-time-of-the-last-change.mjs`). The page on rolling upgrades says so, with the way round it, and that way works. The other four kinds of change that I played leave the time alone.

**Tried again on 9e1d2102, 2027-01-02:** right in all three points. The proof gives the same answer each time, 4 of 4 for each of the four triggers. Every run on a server ends with 0, 16 whole runs and 16 in phases, and the times of 2020 and 2021 stay. No row differs, so nobody has to repair one. The answer of the proof is red for all of them, which is [another thing](2027-01-02-time-that-a-trigger-sets-can-never-be-renamed-in-a-rolling-upgrade.md).
