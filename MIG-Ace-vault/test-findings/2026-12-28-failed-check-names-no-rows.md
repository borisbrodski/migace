---
type: finding
date: 2026-12-28
commit: b77c49f
spec: t4-mistakes-and-repairs
severity: misleads
status: in a spec
---

# A failed check does not say which rows are wrong, as the manual promises

## What I did

The bookshop at 1.0.0 with one book at a negative price, then the script of the newest release. The part `price-not-negative` has `verify-before: none: book.price_cents < 0`.

## What I expected, and why

`data-migrations.md`: "When a check fails, MIG-Ace reports how many rows are wrong and shows the ids of a few of them." The doc of the part says it too: "Fails, naming the books".

## What I saw

```text
20260601-0900-book-price-check, part price-not-negative: FAILED: verify-before is not true: none: book.price_cents < 0
```

No number and no id, neither in the output nor in `mig_part_run` or `mig_log`. The host has to search for the row.

## How often

Every time.
