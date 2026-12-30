---
type: finding
date: 2026-12-28
commit: b77c49f
spec: t5-odd-input
severity: rough
status: corrected
---

# `mig baseline` hangs without a word from 453 tables on

## What I did

A generated project: N tables with four columns and one index each, 200 snippets.

```sh
timeout 300 mig baseline 0.0.1
```

## What I expected, and why

A baseline in a few seconds, as with 452 tables. If a project is too large, a message.

## What I saw

| Tables | Result |
|---|---|
| 200 | 3.5 s |
| 452 | 4 s |
| 453 | no output, one core busy, stopped after 300 s |
| 500 | the same, stopped after 900 s |

The number of snippets plays no part: 50 tables with 2000 snippets take 4.7 s. Without a baseline `mig test` refuses, so a project of this size cannot be proven.

## How often

Every time from 453 tables on (453 to 500 tried, on Linux arm64 with Node 24).

## What I think the cause is

The call that does not return is `database.dump()` of PGlite in `cli/src/baseline-command.ts`. The schema and the rows are in place in under 2 s. In a script of my own that only builds such tables and dumps them, the same call hangs from 376 tables on. The limit on locks is not the cause: that fails with its own message, at 2580 relations.

A time limit on the call with a message, or another way to dump, would help.

## Tried again

Tried again on 2026-12-30, commit `7fc759e`, Node 22.22.2, PostgreSQL 17.12, after `npm ci`, `npm run build`, `npm run stage`. The hang is fixed: `mig baseline` now completes at every size I tried, one at a time (the note says the 2,500-table baseline needs memory; 6.8 GB was available each time):

| Tables | Time | Result |
|---|---|---|
| 500 | 4.5 s | wrote the baseline, 500 tables, 1000 rows |
| 1000 | 7.4 s | wrote the baseline, 1000 tables, 2000 rows |
| 2500 | 17.5 s | wrote the baseline, 2500 tables, 5000 rows |

The project was generated with a script of my own: N tables with four columns and one index each, 200 snippets, `ha.enabled: false`. No `out of shared memory` message at 2500 tables. The finding no longer holds.
