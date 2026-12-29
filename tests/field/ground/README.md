# The ground of the field tests

Scripts of the tester for [T1](../../../MIG-Ace-vault/test-specs/t1-the-ground.md). They run in the tester's sandbox: PostgreSQL 17 on port 5432 (`PGHOST`, by default `/workspace/pgrun`), results under `/workspace`.

| Script | What it does |
|---|---|
| `seed.mjs <database> <small\|grown> <seed>` | Fills a bookshop database with rows that look real. The same seed gives the same rows. Grown: 1 000 000 order items in 13 s, 213 MB. |
| `releases.sh` | Builds the releases 1.3.0, 1.4.0 and 1.5.0 of a copy of the bookshop, each with its own snippets, and keeps their scripts. |
| `measure.mjs <record> [--from T] [--to T]` | Reads a record of requests: share failed, p50, p95, p99, and the longest stretch without a successful write. |
| `measure-sample.jsonl` | 20 requests with known answers: 2 failed, p50 135 ms, p95 245 ms, 36 155 ms without a write. |

The load of T1 is not here yet: see the finding of 29 December on the sample application.
