---
type: finding
date: 2026-12-31
commit: feb0f8b (product as of c0b5d4a, with part one of M7.28)
spec: T2
severity: misleads
status: in a spec
---

# A part fails because something uses the column, and the run does not say what

## What I did

A database at 1.1.0. An administrator has a policy for rows on `book`: `create policy own_policy on book for select to reporting using (author <> 'secret')`. Then `migace-runner start` and `finish` of 2.0.0, which renames `book.author`.

The same with a generated column and with a trigger `before update of author`, and with a policy on `orders.ship_by`, which 2.0.0 drops.

## What I expected, and why

`views-functions-triggers.md` says about a rule, a policy, a trigger with `update of` and a generated column: "PostgreSQL refuses the part, **and its message names what uses the column**."

## What I saw

`start` ends well and says nothing about it. `finish` fails, when the new version already runs:

```text
20260216-0900-written-by, part book-rename-column-author: FAILED: cannot drop column author of table book because other objects depend on it
Stopped. Nothing after the failed part was run.
ERROR: 20260216-0900-written-by, part book-rename-column-author: cannot drop column author of table book because other objects depend on it
```

The name `own_policy` is nowhere in what the run printed. PostgreSQL gives it in the second line of its error, and `psql` shows it for the same statement:

```text
DETAIL:  policy own_policy on table book depends on column author of table book
```

MIG-Ace has that line. It is in the ledger, in `mig_part_run.error_detail`. The host has to know the table and ask it.

## How often

| What uses the column | Part | PostgreSQL | The run names it |
|---|---|---|---|
| a policy | rename of `book.author` | 18, 15 | no, 2 of 2 |
| a generated column | rename of `book.author` | 18 | no, 1 of 1 |
| a trigger with `update of` | rename of `book.author` | 18 | no, 1 of 1 |
| a policy | drop of `orders.ship_by` | 18, 15 | no, 2 of 2 |

Containers ran under Podman.

## What I think the cause is

`migace_fail` in `databases/postgresql/src/script.ts` writes `p_detail` into the ledger and prints `p_message` alone. So this is likely true for every error whose second line says the important thing. I tried only the ones above. A detail can hold values of rows, as for a key that exists twice; whether those may stand in the log of a run is a question for the review. I found no note in the vault that decides it.

## The scenario as data

`tests/field/t2/hung-on-a-renamed-column.mjs`, the cases "a policy for rows", "a trigger on the column" and "a generated column". For the drop: 1.1.0 installed, `create policy own_policy on orders for select to reporting using (ship_by is null)`, then `start` and `finish` of 2.0.0.

## Tried again

Tried again on 2026-12-31, commit `2c6ae52`, product as of `e4461cf`, with part two of M7.28 and with M7.30, on PostgreSQL 18: it still holds.
