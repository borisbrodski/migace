---
type: finding
date: 2027-01-02
commit: 42bd9531 (product as of 270fec6e)
spec: T10, beside a scenario of my own
severity: rough
status: in a spec
---

# `status` ends with 0 on three databases at which the run is refused, and with 1 on a fourth

## What I did

The runner on PostgreSQL 18: `status`, `migrate --dry-run` and `migrate`, without `--install`, on databases that a run refuses before its first step.

## What I saw

| The database | `status` | `--dry-run` | the run |
|---|---|---|---|
| empty | **0** | 1 | 1 |
| tables of somebody else, no ledger | **0** | 1 | 1 |
| at a later release than the script | **0** | 1 | 1 |
| too old for the script ([an earlier finding](2027-01-01-dry-run-does-not-see-a-database-that-is-too-old.md), corrected on 1 January) | 1 | 1 | 1 |

The words of `status` are right in all of them: "It does not run here …", "This script is release 1.0.0 … which is older". Only the code says that all is well. It is also 0 where a step would stop, in the line "A run would stop: …".

## What I expected, and why

One rule. The page *command line* gives it for the dry run: "where the real run would stop before its first step, the dry run stops with the same words and the same exit code, so that a script of yours can ask before". In the next breath it says that `status` asks the same question for both phases at once. A script of a host that asks `status` goes on at an empty database, the sign of a wrong address. If 0 is meant, as "the question was answered", the page should say so, and then a database that is too old is the odd one.

## How often

Every time.

## The way out

`migrate --dry-run` in place of `status` in a script.

## Beside it, and all right: a server that speaks German

`lc_messages = 'de_DE.UTF-8'` against `C`, on two databases of one server, by the runner and by `psql`: a release that goes, an index that fails at the rows and is repaired, a lock that is not free for a while, a lock with two tries, an empty database, and a rename in two phases whose rows differ. Every code, every outcome in the ledger and every index is the same. Only the words of PostgreSQL itself are German; no sentence of MIG-Ace is missing.

## The scenario as data

`MIG= RUNNER= node tests/field/search/server-that-speaks-german.mjs`; its story `an empty database` shows the first line of the table.
