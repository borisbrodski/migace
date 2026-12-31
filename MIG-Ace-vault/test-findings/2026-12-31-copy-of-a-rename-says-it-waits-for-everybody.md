---
type: finding
date: 2026-12-31
commit: feb0f8b (product as of c0b5d4a, with part one of M7.28)
spec: T3
severity: misleads
status: in a spec
---

# The copy of a renamed column says that it waits for every open transaction, and it does not

## What I did

A database at 1.1.0 with 1,000 books. Another session, "an unrelated report", has a transaction open that has touched only a table of its own. Then `migace-runner start` of 2.0.0, which renames `book.author`.

For comparison, the same with `start` of 1.1.0, which builds an index with `create index concurrently`.

## What I expected, and why

A message about a wait appears when something waits. M7.28 brought the sentence for statements outside a transaction, and it is right for an index: PostgreSQL lets that one wait for every older transaction.

## What I saw

```text
20260216-0900-written-by, part book-rename-column-author: this statement runs outside a transaction and
waits for every transaction of this database that began before it, also for one that never touches the
table. Open now: process 118, user postgres, application an unrelated report, since 2026-12-31 03:57:42 UTC.
It waits without a limit.
```

| Statement | The message | What happened |
|---|---|---|
| copy of the rename (2.0.0) | as above | **`start` ended after 279 ms, with the transaction still open** |
| `create index concurrently` (1.1.0) | the same | waited until the transaction ended |

The copy waits for the rows of its table and for nothing else. A host who reads the sentence on a busy database sees the name of a report that is in nobody's way, and may end it.

There is a smaller second side. When the copy really waits for a row, this sentence is the only thing it says. A data part with `batch` names the session that holds the row, and says "still waiting for a lock, for 60 seconds" after a minute. The copy said nothing more in 75 seconds, and nothing at all in two plays of 14 seconds, in which the other transaction began after the copy.

## How often

Every time I looked: once for each of the two statements, and the sentence also stood in both longer plays with a row that was held. PostgreSQL 18.

## What I think the cause is

`migace_outside_begin` writes the sentence for every statement that runs outside a transaction. The copy of a rename is one because it commits after each portion, not because it is of the kind that waits for older transactions.

## The scenario as data

`tests/field/t3/row-held-during-the-copy.mjs` shows the sentence at a row that is held. For the unrelated transaction: 1.1.0 installed, `create table other (id int)`, in one session `begin isolation level repeatable read; insert into other values (1);`, in another `migace-runner start` with 2.0.0.

## Tried again

Tried again on 2026-12-31, commit `2c6ae52`, product as of `e4461cf`, with part two of M7.28 and with M7.30, on PostgreSQL 18: it still holds.
