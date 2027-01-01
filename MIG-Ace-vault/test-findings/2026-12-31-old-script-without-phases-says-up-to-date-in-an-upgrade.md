---
type: finding
date: 2026-12-31
commit: 85223e8 (product as of 0c224df)
spec: T7
severity: misleads
status: corrected
---

# In the middle of a rolling upgrade, the runner says "The database is up to date" for the old script of a project that had no rolling upgrades yet

## What I did

The bookshop releases 1.0.0, switches rolling upgrades on (`ha.enabled`), and releases 1.1.0. So the script of 1.0.0 has no phases. On a database at 1.0.0:

1. `migace-runner start` with the script of 1.1.0. It goes through; the upgrade is started and not finished.
2. By mistake, `start`, `finish` and `migrate` with the script of 1.0.0, by the runner and by `psql`.

## What I expected, and why

The page of the messages: "Only when you run the script yourself is it a refusal." And the message for it exists: "An upgrade to a later release has started on it: …. This script is …, the one that the upgrade started from, which is older. This run changed nothing". This is what a script of 1.1.0 answers while 1.2.0 is started, in all three commands, by both ways.

## What I saw

| Command with the script of 1.0.0 | Runner | `psql` |
|---|---|---|
| `start` | code 0: "The phase start of this script has run on this database: s1:ce3e…. The phase finish is a run of its own." | this script has no parameter `phase` |
| `finish` | **code 0: "The database is up to date: s1:ce3e…."** | the same |
| `migrate` | **code 0: "The database is up to date: s1:ce3e…."** | refused, with the right message |

With the same file, `status` and `migrate --dry-run` say the truth and name the started upgrade. Only the real run does not.

No run changed anything. But a host who takes the old file for `finish` reads success and the code 0. The upgrade stays open: the contracting half has not run, old instances can still start, and the next upgrade is refused some weeks later. A script of automation sees nothing at all.

**The same after a `start` that failed, and there for scripts with phases too.** A database at 1.2.0; `start` of 2.3.0 stops halfway, at a part that a row cannot take. Then the script of 1.2.0:

| Command with the script of 1.2.0 | Runner | `psql` |
|---|---|---|
| `start` | code 0: "The phase start of this script has run on this database" | refused: "This database has run the snippet 20260216-0900-written-by, which this script does not have" |
| `finish`, `migrate` | code 0: "The database is up to date" | refused, the same |

Nothing is lost here either: the failure stays recorded, `status` names it, and after a repair `start` of 2.3.0 goes on. The random walks of T8 found this one (`tests/field/tree/walks.mjs`).

## How often

Every time: with 1.1.0 and with 1.3.0 as the started release, on PostgreSQL 18. It concerns each project once, at the first upgrade after `mig ha enable`.

## What I think the cause is

The line `-- @migace stored-fingerprint` of a script without phases asks for the keys `fingerprint` and `run` and not for `phase`. The database still holds the fingerprint of 1.0.0 until `finish`, so the runner sends nothing, and the check that M7.31 put into the script never runs. The query of a script with phases reads `phase`.

## The scenario as data

`tests/field/tree/paths.mjs`, installation `stays-between`, the release 1.0.0 in `early` of the move to 1.1.0:

```text
node tests/field/tree/installations.mjs results.jsonl stays-between
```

**Tried again on 46cdf25, 2027-01-01:** right. The installation `stays-between` on a tree built anew: 1.0.0 is refused in the middle of the move to 1.1.0, and both moves go through.
