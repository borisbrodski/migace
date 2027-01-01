---
type: finding
date: 2027-01-01
commit: 031ded4 (product as of b268470)
spec: T5
severity: rough
status: in a spec
---

# A baseline of 500 MB ends in the words of a parser, which do not say what to do

## What I did

The baseline of a project with one table got a million rows of half a kilobyte, 494 MB in `baselines/1.0.0/1.0.0.sql`, as a dump of a real database would be. Then `mig test`.

## What I expected, and why

T5 asks for it: "with a baseline of 500 MB (within the million rows)". That it works, or that a message says how large a baseline may be.

## What I saw

After 5.7 seconds, exit 1:

```text
TopMemoryContext: 8192 total in 1 blocks; 8056 free (0 chunks); 136 used
  pg_query: 544271736 total in 17 blocks; 5808 free (20 chunks); 544265928 used
  ErrorContext: 8192 total in 1 blocks; 8056 free (0 chunks); 136 used
Grand total: 544288120 bytes in 19 blocks; 21920 free (20 chunks); 544266200 used
…
Terminating process due to FATAL error
1.0.0      loaded from baselines/1.0.0/                     FAILED
  ✗ baselines/1.0.0/1.0.0.sql:1: PostgreSQL cannot read this file: libpg_query terminated (Program terminated with exit(1)), most likely out of WASM memory; parse large inputs in smaller pieces
```

It ends quickly and harms nothing. But "parse large inputs in smaller pieces" is meant for whoever calls that parser, and the file has no mistake in line 1.

Smaller ones work, at a price that nobody is told: 49 MB took 1.3 GB of memory and 6 s, 148 MB took 3 GB and 18 s. A computer of a pipeline with 4 GB would end the process before the message above appears. I did not look for the exact limit.

## How often

Once with 494 MB; I did not repeat it for the sake of the computer.

## What I think the cause is

The whole file is given to the parser as one text. A message in the words of the user would do: the size, the limit, and that a baseline needs the schema and a few rows of each table, not the rows of a customer. *Quality* has limits for the number of tables in a baseline, and none for its size.

## The scenario as data

`ROWS=1000000 tests/field/ground/memory-guard.sh run node tests/field/odd/sizes.mjs baseline`, with `RUN_MB=5000`.
