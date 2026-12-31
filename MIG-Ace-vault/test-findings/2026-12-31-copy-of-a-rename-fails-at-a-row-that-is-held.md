---
type: finding
date: 2026-12-31
commit: 3de5f84 (product as of 0c224df)
spec: T3
severity: breaks an upgrade
status: corrected
---

# The copy of a renamed column gives up for good at a row that somebody holds for five seconds

## What I did

A database at 1.1.0 with 400,000 books; the release 2.0.0 renames `book.author` to `written_by`. `migace-runner start` with the limits it has by itself. While the copy goes on, another session does `begin; select … from book where id = 400000 for update` and commits after 14 seconds.

For comparison, the same with a data part with `batch` (`customer.notes` in 2.2.0).

## What I expected, and why

`start` waits, says so, and goes on when the row is free. The page *Running migrations* says of `lock_attempts`: "no limit: waiting for a lock is no failure". The page *An upgrade failed* says: "It asks for the table for a few seconds, gives up, pauses and asks again. […] By default it does this for as long as it takes."

## What I saw

The data part does this. The copy of the rename does not:

| Part | Result |
|---|---|
| data part with `batch` | "waiting for a lock. Held by another session: customer: process 154, … Each try takes at most 5s; tries: without a limit.", then done, code 0 |
| copy of the rename | **code 1 after 5 seconds of waiting, while the row was still held** |

```text
20260216-0900-written-by, part book-rename-column-author: ERROR: canceling statement due to lock timeout
  Where: while locking tuple (3637,7) in relation "book"
```

- The message does not name the session that holds the row.
- The ledger says `failed`, not `gave up at a lock`. So the phase of any other release is refused on this database from now on, as after a part that is broken.
- `start` once more goes through when the row is free. The old application was not disturbed.

A limit that a host gives does not help, it makes it worse: with `--param lock_timeout=300ms` and an application that writes to the table, `start` failed 10 of 10 times in a row, at the first row that was in use for that long.

## How often

| | Rename | Data part |
|---|---|---|
| PostgreSQL 18 | failed 2 of 2 | waited 1 of 1 |
| PostgreSQL 17, 16, 15 | failed 3 of 3 | waited 3 of 3 |

A transaction of five seconds that has changed one row of the table is enough: a slow report that writes, a session that somebody left open, a batch job of the shop.

## What I think the cause is

The copy is a `do` block of its own that commits after every 64 pages. It has no handler for `lock_not_available`, unlike `migace_step` and the function for `batch`. The other blocks of the rename that commit by themselves deserve the same look. It is related to the index build that gives up at a lock after five seconds (M7.28), and may have the same answer.

## The scenario as data

```text
node tests/field/tree/build-tree.mjs <tree>
RELEASES=<tree>/releases RUNNER=<the staged runner> node tests/field/t3/row-held-during-the-copy.mjs 14
```

## Tried again

Tried again on 2026-12-31, commit `feb0f8b`, product as of `c0b5d4a`, with part one of M7.28, which came while I wrote this. **Corrected:** the copy waits until the row is free and goes on, code 0: 14 s on PostgreSQL 18 and 15, and 75 s on 18. What it says while it waits is [another finding](2026-12-31-copy-of-a-rename-says-it-waits-for-everybody.md).
