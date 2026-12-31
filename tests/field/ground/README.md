# The ground of the field tests

Scripts of the tester for [T1](../../../MIG-Ace-vault/test-specs/t1-the-ground.md). They run in the tester's sandbox: PostgreSQL 17 on port 5432 (`PGHOST`, by default `/workspace/pgrun`), results under `/workspace`.

| Script | What it does |
|---|---|
| `seed.mjs <database> <small\|grown> <seed>` | Fills a bookshop database with rows that look real. The same seed gives the same rows. Grown: 1 000 000 order items in 13 s, 213 MB. Stop the application before it runs and start it again after: the seed sets `bookshop_seq` back, and an application that holds keys in a block of 50 would then give the same block out twice, so up to 50 inserts of a table fail with a duplicate key; the next block is free again. |
| `releases.sh` | Builds the releases 1.3.0, 1.4.0 and 1.5.0 of a copy of the bookshop, each with its own snippets, and keeps their scripts. |
| `measure.mjs <record> [--from T] [--to T]` | Reads a record of requests: share failed, p50, p95, p99, and the longest stretch without a successful write. |
| `measure-sample.jsonl` | 20 requests with known answers: 2 failed, p50 135 ms, p95 245 ms, 35 910 ms without a write. |
| `load.mjs --url URL --rate RPS --seconds N --record FILE --seed N` | Plays users of the bookshop sample against its HTTP interface. 80 of 100 requests are reads, 20 are writes; both touch all six tables. A status write comes 1 of 100 writes, with a code nobody else has. The ids for reading are given by `--ids books=500,customers=1000,...`; the seed gives book 500, customer 1000, order 2500, order-item 10000, review 2000, order-status 5. |
| `six-runs.sh <small\|grown> [database]` | The six runs of T1 play 1 for either variant: stop the application, seed, (on grown: `vacuum analyze`), start the application, warm up 20 s at the same rate, measure 60 s; rates 10, 50, 200, then 200, 50, 10. Records under `/workspace/scratch/load2/` (small) or `/workspace/scratch/load-grown/` (grown). |

## With containers

Written on 31 December 2026 on a computer with Podman and no root; `pg.sh` takes Docker too. Nothing is installed on the system.

| Script | What it does |
|---|---|
| `memory-guard.sh start\|run <cmd>\|status\|stop` | The computer is shared and must not run out of memory. `run` gives a command a limit without swap; the guard ends the field tests, and nothing else, when less than 3 GB is available. |
| `pg.sh up <name> [version]` | A PostgreSQL of any version in a container; `down` and `clean` remove it with its data. |
| `cluster.sh up\|test\|load\|env\|down` | A Kubernetes with kind under Podman, without root. `test` runs `tests/cluster/` on it. |
| `../poolers/scaled.sh up [postgresql] [pgbouncer]` | A primary, two streaming replicas, and PgBouncer with an entry for each mode. |
| `../poolers/runs-at-once.sh`, `series.sh`, `summary.jq` | Several runs at once through an entry, with the server as the witness. |
| `../t3/build-releases.sh`, `upgrade-under-load.sh <way> <small\|grown> <rate>` | A rolling upgrade in the cluster under load; `POOLER=transaction` puts PgBouncer before the database. |
