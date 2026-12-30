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
