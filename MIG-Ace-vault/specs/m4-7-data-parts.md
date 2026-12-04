---
type: spec
status: draft
milestone: M4.7
---

# M4.7 Data parts

**Draft.** Written by the implementation session on 29 November 2026, after M4.6, because no spec of the review existed for M4.7. Where it chooses something that no note decides, it says so and asks a question. The owner reviews it; the work starts on the parts that the website and the vault already describe.

**Reviewed on 29 November 2026.** The [review](../journal/2026-11-29-review-of-m4-4-to-m4-7.md) agrees with the four choices below and found one defect, which [M4.8](m4-8-corrections.md) corrects. The owner answered questions 72 to 74 on 4 December 2026, see [Answers after M4.7](../decisions/answers-after-m4-7.md): 72 wider than this draft, also `verify-before` and `verify-after` do not count; 73 and 74 differently. Where this spec and the answers differ, the answers hold; the changes are criteria of M4.8.

## Goal

A data part can say how many rows it may change, `expect-rows`, and a data part on a large table can run in portions, `batch`, so that other sessions wait only for one portion and an interrupted run continues where it stopped. Both behave as the website page [Data migrations](../../website/src/pages/docs/data-migrations.md) describes them.

After this spec the bookshop snippets have the keys that the website shows and that the bookshop left out until now (see the README of the bookshop).

## Non-goals

- **Triggers during a run**, question 67. A data part fires the triggers of its table as before.
- **`batch` on a native part or on `insert`.** The script must add the range of a portion to the statement, so it must understand the statement: MigQL `update` and `delete` only.
- **Several statements in one batched part.**
- **Release files and the build guard** that compare a part with a release.

## Builds on

- [Snippets](../architecture/snippets.md): `batch` and `expect-rows` are **[direction]**.
- [Execution and ledger](../architecture/execution-and-ledger.md): the table `batch` of the ledger.
- [Data migrations](../../website/src/pages/docs/data-migrations.md) on the website.
- M4.1 to M4.6, above all the steps with their tries, the limits for locks, and statements outside a transaction.
- [Answers after M4.6](../decisions/answers-after-m4-6.md): examples and tests stay portable.

## Choices of this draft

These are proposals; each has a question so that the owner can change it.

1. **Neither key counts for the checksum of a part** (question 72). They say how a part runs and when it stops, not what it changes. Adding `batch` to a part that ran elsewhere changes nothing for that database. It also lets the bookshop get the keys back without changing a line of the committed list of checksums.
2. **`expect-rows: 5` means exactly five rows** (question 73). `0..50` is a range; both ends count.
3. **`expect-rows` together with `batch`** counts the rows that the statement would change before the first portion and fails before anything changes when the number is outside the range (question 74). Without `batch`, the statement runs and is undone when the number is outside the range.
4. **The column of `batch` must be unique and not null in the table**, checked at run time before the first portion. The portions follow its order.

## Order of work

1. `expect-rows` in the plan and in the script.
2. The table `batch` of the ledger: format 3.
3. `batch` in the plan and in the script, on PGlite.
4. The bookshop gets its keys back; website status.
5. On a real server: an interrupted run, and a session that writes the table during a batch.

## Acceptance criteria

### At build time

- **M4.7-AC-01** `expect-rows` is allowed on a part with one step that is a data statement: MigQL `insert`, `update`, `delete`, `upsert`, or a native part. On any other part it is an error that names the part and says where the key is allowed.
- **M4.7-AC-02** `expect-rows: 50..0` is an error. `expect-rows: 0..50` and `expect-rows: 5` are not.
- **M4.7-AC-03** `batch` is allowed on a part whose one statement is a MigQL `update` or `delete`. On a native part, an `insert`, an `upsert`, a part with an action or a part of several steps it is an error that says why. `batch: 0 by id` is an error.
- **M4.7-AC-04** Neither key changes the checksum of a part. No line of the committed list of checksums changes.
- **M4.7-AC-05** The keys are no longer refused as "not built yet". Hover and completion describe them as before.

### `expect-rows` at run time

- **M4.7-AC-06** A part whose statement changes a number of rows inside the range is done. The try records the number of rows.
- **M4.7-AC-07** A part whose statement changes a number outside the range fails, and its change is undone. The message names the number and the range: `changed 51 rows; expect-rows allows 0..50`. The ledger has the try as failed, with the number. The next run tries the part again.
- **M4.7-AC-08** On a native part the number is the one that PostgreSQL reports for the statement.

### The ledger

- **M4.7-AC-09** The ledger gets the table `batch`: the snippet, the part, the last key of the last committed portion, the number of portions and of rows so far, when it started and when it ended. Its format is 3. A ledger of format 2 is upgraded by the next run.

### `batch` at run time

- **M4.7-AC-10** A batched part changes the rows of its statement in portions of at most the given number of rows of the table, in the order of the column, and commits after each portion together with its progress in the table `batch`.
- **M4.7-AC-11** The end result is the same as without `batch`: the same rows changed, the same values.
- **M4.7-AC-12** `verify-before` is checked before the first portion, `verify-after` after the last. When `verify-after` is false, the portions stay, the part is failed, and the next run checks it again after the portions that are left.
- **M4.7-AC-13** A run that stops after any portion (an error, a lost connection) continues on its next run after the last committed portion. No row is changed twice by the script, and the end result is the same as for a run without a stop.
- **M4.7-AC-14** Every portion waits for its locks within the limits of the run, `lock_timeout`, `lock_attempts` and `lock_pause`, like a step. `statement_timeout` holds for one portion.
- **M4.7-AC-15** A column that is not unique or may be null stops the part before the first portion, with a message that names the table and the column.
- **M4.7-AC-16** The step of a batched part is sent on its own, outside a transaction, like `create index concurrently`. A runner that sends it inside a transaction gets the error of PostgreSQL and nothing changes.
- **M4.7-AC-17** The run writes a notice after each portion with the rows so far, and the log has a line for the end of the part with the number of portions and rows.
- **M4.7-AC-18** `expect-rows` with `batch`: the rows the statement would change are counted before the first portion. Outside the range the part fails and nothing changes. A run that continues a batch does not count again.

### The bookshop and the website

- **M4.7-AC-19** The bookshop snippets get the keys that the website shows: `batch: 20000 by id` on `order-status` part `link-status` and on `orders-ship-by` part `fill-ship-by`, `expect-rows: 0..1000` on `order-status` part `default-unknown`. The table of differences in the README of the bookshop loses these rows. The bookshop installed and migrated from 1.0.0 still ends in the same schema.
- **M4.7-AC-20** The status page of the website says that `batch` and `expect-rows` are built.

### On a real server

- **M4.7-AC-21** A batch of 100,000 rows in portions of 10,000: a lost connection after any of the portions, then a second run, ends with every row changed once.
- **M4.7-AC-22** A session that updates a row of the table while a batch runs waits at most for one portion. The time of the longest wait is measured and written into the journal, with and without `batch`.

## Open points

- Question 67, triggers during a run.
- Questions 72 to 74, the choices of this draft.
