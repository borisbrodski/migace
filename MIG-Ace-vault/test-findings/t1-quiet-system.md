# T1 played — the ground: the grown bookshop, the load, the numbers of a quiet system

`node -v`: v22.22.2 · PostgreSQL 17.12 · OpenJDK 21.0.13.1 · commit 3e3b4e4 (the MIG-Ace commit of the build)

The sample application of `samples/spring-boot-bookshop` (1.3.0), started with `--bookshop.database=check --server.port=18100` on the database `load_small`, seeded with `tests/field/ground/seed.mjs load_small small 42`. The load program and the measure program are in `tests/field/ground/`.

| Play | What | Result |
|---|---|---|
| 1 | Six runs of the load program on the small variant: rates 10, 50, 200 requests per second, then 200, 50, 10; each 60 s after 20 s at the same rate that do not count. Before every run: stop the application, seed, start the application, wait until it answers, warm up, measure. | **Passed.** Every run: 0 failed, every answer 2xx. The numbers: |

| Run | Rate | Requests | Writes | Failed | p50 | p95 | p99 | Longest without a write |
|-----|------|----------|--------|--------|-----|-----|-----|------------------------|
| 1 | 10/s | 600 | 126 | 0 (0.0%) | 5 ms | 9 ms | 12 ms | 3005 ms |
| 2 | 50/s | 3000 | 571 | 0 (0.0%) | 3 ms | 7 ms | 8 ms | 681 ms |
| 3 | 200/s | 12000 | 2377 | 0 (0.0%) | 2 ms | 4 ms | 6 ms | 170 ms |
| 4 | 200/s | 12000 | 2383 | 0 (0.0%) | 2 ms | 6 ms | 7 ms | 173 ms |
| 5 | 50/s | 3000 | 571 | 0 (0.0%) | 3 ms | 8 ms | 10 ms | 682 ms |
| 6 | 10/s | 600 | 126 | 0 (0.0%) | 4 ms | 10 ms | 12 ms | 2998 ms |

The computer: 20 cores, 121 GB memory; it is shared with a language model that works at the same time, so the numbers move. The seed of the database is 42; the seed of the load program is 200 for the measured runs and 100 for the warm-ups. A status write came 1 of 100 writes: the positions 100, 200, … of the writes, checked in every record.

The earlier round (2026-12-30, commits c6da2b8 and 7b7692b) showed 46 and 53 answers of 500 "duplicate key" on `/orders`. That was not a characteristic of the sample: between the runs the database was seeded again and `bookshop_seq` set back to 10000 while the application was running. Hibernate takes keys in blocks of 50 and keeps the rest of a block in memory; after the reset the sequence gave the same block out again. With the order stop → seed → start → warm up → measure, every answer is 2xx.

The commands for each step are in `tests/field/ground/six-runs.sh <small|grown>`: it stops the application, seeds the database (and on the grown variant runs `vacuum analyze`, so that the first minutes do not measure the housekeeping of PostgreSQL), starts the application, waits until it answers, warms up 20 s at the same rate, measures 60 s at the rate, and measures the record. The script ends every java process itself before it seeds.

| Play | What | Result |
|---|---|---|
| 2 | The load program at 20 per second for 10 s. | **Passed.** 200 lines, one per request, every answer 2xx. |
| 3 | `kill -STOP` of the application for 5 s in a run of 20 s at 20 per second, then `kill -CONT`. | **Passed.** The p99 of the record is 4786 ms and the longest duration 4986 ms — the standstill shows in the durations. The measure program's "longest stretch without a successful write" reads 5131 ms (between the answer of the last write before the stop and the answer of the first write after the CONT), about the five seconds of the standstill, as expected. The measure program counts a gap by the time when a write was answered (start + duration), not by the time when it started; an earlier version of it read 950 ms, because it took the planned starts of the writes planned during the standstill, which fall inside the standstill. |

The grown variant, on the database `load_grown` (installed with the runner from the script of the 1.3.0 sample, seeded with `seed.mjs load_grown grown 42`, then `vacuum analyze` before every application start; records in `/workspace/scratch/load-grown/`). The same six runs, the same script (`six-runs.sh grown`), with `--ids books=50000,customers=100000,orders=250000,order-items=1000000,reviews=200000`:

| Play | What | Result |
|---|---|---|
| 4 | Six runs of the load program on the grown variant, as play 1, with `vacuum analyze` after every seed and before the application starts — without it the first minutes measure the housekeeping of PostgreSQL. | **Passed.** Every run: 0 failed, every answer 2xx. The numbers: |

| Run | Rate | Requests | Writes | Failed | p50 | p95 | p99 | Longest without a write |
|-----|------|----------|--------|--------|-----|-----|-----|------------------------|
| 1 | 10/s | 600 | 126 | 0 (0.0%) | 5 ms | 11 ms | 44 ms | 2998 ms |
| 2 | 50/s | 3000 | 571 | 0 (0.0%) | 3 ms | 9 ms | 59 ms | 683 ms |
| 3 | 200/s | 12000 | 2383 | 0 (0.0%) | 2 ms | 6 ms | 53 ms | 172 ms |
| 4 | 200/s | 12000 | 2377 | 0 (0.0%) | 2 ms | 7 ms | 52 ms | 172 ms |
| 5 | 50/s | 3000 | 571 | 0 (0.0%) | 3 ms | 9 ms | 62 ms | 681 ms |
| 6 | 10/s | 600 | 126 | 0 (0.0%) | 4 ms | 9 ms | 41 ms | 3002 ms |

What is different from the small variant, as the numbers say: the p50 and the p95 hold (2–5 ms and 4–11 ms), the p99 grows from 6–12 ms to 41–62 ms, and the longest stretch without a successful write stays where the rate puts it (about 3 s at 10/s, about 0.68 s at 50/s, about 0.17 s at 200/s). The application answers the same quickly at a hundredth of the rows; the hundred times more rows show in one kind of request: a write to `/order-items` takes a median of 51 ms on the grown variant (p95 55 ms) where it takes 4 ms on the small one, while every other read and write is within 1 or 2 ms of its small variant. The trigger `trg_order_item_total` runs `refresh_order_total()` after every write to `order_item`, which sums the items of the order, and the bookshop has no index on `order_item.order_id`: `explain select sum(quantity*price_cents) from order_item where order_id=5` on `load_grown` shows a Parallel Seq Scan over all 1 000 000 rows (18 ms alone), so each write to `/order-items` reads the whole table. For a later upgrade under load: compare the durations by kind, or this one kind hides the rest.
