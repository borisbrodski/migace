---
type: finding
date: 2026-12-31
commit: 3de5f84 (product as of 0c224df)
spec: T3
severity: disturbs a running application
status: corrected
---

# While `start` changes rows in portions, an application that changes several rows in a transaction runs into deadlocks

## What I did

A table with 20,000 or 200,000 rows, and an application with 8 or 30 sessions. Each transaction changes three rows of the table, one after the other, 2 ms apart: an order that takes three books from the stock. "Cart" means in the order in which somebody put them into the cart, "ascending" in the order of the ids.

First five seconds without a migration, as a control. Then `migace-runner start` with its default limits, under the same load:

- 1.1.0 → 2.0.0 renames `book.author`: the copy of a rename;
- 2.1.0 → 2.2.0 fills `customer.notes`: a data part with `batch: 5000`.

When `start` failed, I started it again at once, up to ten times.

## What I expected, and why

"Run it at any hour. The old version keeps working during it and after it." (*Upgrade without downtime*). So no transaction of the application fails, and `start` comes to its end.

## What I saw

Two sides lose. PostgreSQL ends one of the two sessions in a deadlock, and it can be either.

| Rows | Transactions a second | Order | Part | First `start` failed | Starts that failed | Gave up after ten | Transactions that failed during `start` |
|---|---|---|---|---|---|---|---|
| 20,000 | 3,900 | cart | rename | 3 of 3 | 30 of 30 | **3 of 3** | 59 of 39,640 |
| 20,000 | 3,900 | cart | `batch` | 3 of 3 | 30 of 30 | **3 of 3** | 54 of 43,430 |
| 20,000 | 3,850 | ascending | rename | 2 of 3 | 6 of 9 | 0 of 3 | 17 of 13,184 |
| 20,000 | 3,850 | ascending | `batch` | 0 of 3 | 0 of 3 | 0 of 3 | 0 of 4,993 |
| 20,000 | 515 | cart | rename | 3 of 3 | 17 of 20 | 0 of 3 | 29 of 4,327 |
| 20,000 | 515 | cart | `batch` | 2 of 3 | 2 of 5 | 0 of 3 | 7 of 1,174 |
| 20,000 | 515 | ascending | both | 0 of 6 | 0 of 6 | 0 of 6 | 0 of 1,281 |
| 20,000 | 138 | cart | rename | 0 of 3 | 0 of 3 | 0 of 3 | 3 of 180 |
| 20,000 | 138 | cart | `batch` | 0 of 3 | 0 of 3 | 0 of 3 | 3 of 167 |
| 20,000 | 138 | ascending | both | 0 of 6 | 0 of 6 | 0 of 6 | 0 of 333 |
| 200,000 | 515 | both | both | 0 of 12 | 0 of 12 | 0 of 12 | 0 of 7,542 |

- **The application gets `40P01 deadlock detected`,** and its transaction is lost unless it tries again itself. Even at 138 transactions a second this happened.
- **`start` fails with the same words:** `20260406-0930-fill-notes, part fill: FAILED: deadlock detected`. All 85 failed starts had this cause. The page *An upgrade failed* reads such a failure as "a row that only your database has". It is no such thing: nothing is wrong with the rows, and the same start may go through a second later.
- **With a busy table `start` never comes to its end:** ten times in a row, three times of three, for each kind of part. Each try costs the application some transactions more.
- Neither the control before nor the seconds after had one deadlock.
- An application that locks its rows in the order of the ids is safe from `batch`, which goes through the ids in the same order. It is not safe from the copy of a rename, which goes through the pages of the table: a changed row moves to another page.
- A larger table makes it rarer and not impossible. With 8 sessions, no pause and about 1,000 transactions a second: at 800,000 rows, `start` failed in 1 of 14 plays, and no transaction of the application did; at 200,000 rows, the application lost 1 of 1,533 transactions in one of two plays. These are not in the table.

## How often

The table above, on PostgreSQL 18. And every time with the small scenario below, on PostgreSQL 18 and 15.

## What I think the cause is

- A portion locks up to 5,000 rows, or those of 64 pages, and holds them until its commit.
- The function for `batch` catches `lock_not_available` and tries again. It does not catch `deadlock_detected`: that goes to `when others`, which records a failure. The copy of a rename catches nothing.
- PostgreSQL looks for a deadlock after one second of waiting (`deadlock_timeout`), and `lock_timeout` of a run is 5 seconds. So the deadlock always comes first.

**A measurement that may help:** with `--param lock_timeout=300ms`, which is below that second, the application lost nothing, 0 of 13,976 transactions at the highest load, and waited 339 ms at most. The migration gives way before PostgreSQL has to choose. The copy of the rename then failed at its lock limit, because it does not ask again: that is [a finding of its own](2026-12-31-copy-of-a-rename-fails-at-a-row-that-is-held.md). The `batch` part with this limit had not ended after 50 seconds, when I stopped the play; I did not look further.

## The scenario as data

One transaction, two rows, and both victims:

```text
node tests/field/tree/build-tree.mjs <tree>
RELEASES=<tree>/releases RUNNER=<the staged runner> node tests/field/t3/one-deadlock.mjs
```

```text
PostgreSQL 18, the application comes back after 0.3 s:
  application: committed
  start: code 1: 20260406-0930-fill-notes, part fill: FAILED: deadlock detected / Stopped. Nothing after the failed part was run.
  the same start again: code 0
PostgreSQL 18, the application comes back after 1.5 s:
  application: 40P01 deadlock detected
  start: code 0: Done: 3 steps ran.
```

The table: `PAUSE_MS=50 node tests/field/t3/deadlocks.mjs 1.1.0 2.0.0 book cart 20000 30`, and the like.

## Tried again

Tried again on 2026-12-31, commit `feb0f8b`, product as of `c0b5d4a`, with part one of M7.28. **It still holds:** both victims in the small scenario, and with 20,000 rows, 515 transactions a second, in the order of a cart: the rename failed nine times before the tenth start went through and cost the application 15 transactions; the data part failed once and cost 3.

**Tried again on b268470, 2027-01-01:** right. In the small scenario both commit now: the application after 0.3 s and after 1.5 s, and `start` with "Done: 3 steps ran." The table, eight plays with 20,000 rows, 30 sessions and about 500 transactions a second, in the order of a cart and of the ids: no deadlock, no failed transaction, every `start` and `finish` through at the first try (before: nine failed starts and 15 lost transactions). Harder ones:

| | `start` | The longest transaction of the application during `start` |
|---|---|---|
| 30 sessions without a pause, 3,850 transactions a second, order of a cart | 9.2 s and 8.3 s | 557 ms and 543 ms |
| one row, or three, that every transaction of 8 sessions changes | 0.7 s, 0.7 s, 2.5 s | 387 ms, 258 ms, 1754 ms (658 ms without a migration) |

Where eight sessions changed three rows in any order, `start` did not come through in the two minutes that I gave it. I do not count that: such an application runs into deadlocks with itself all the time.
