---
type: finding
date: 2026-12-31
commit: 0bb042b (product as of 0bb042b)
spec: T7
severity: loses or damages data
status: in a spec
---

# A rename does not carry a value that PostgreSQL calls equal to the one before, and fails for `json`

## What I did

A `column-rename` in a rolling upgrade, `customer.mail` to `customer.email`, with several types of the column. Between the phases the old version updates one row and inserts another, the new version does the same, then `finish`.

## What I expected, and why

*Zero-downtime changes*: "A trigger of MIG-Ace keeps both in step: a write to `mail` by version 1.2.0 also arrives in `email`".

## What I saw

| Type | The old version changes | `mig test` | After `finish` |
|---|---|---|---|
| `numeric` without a scale | `1.0` to `1.00` | **Proven** | **`1.0`** |
| `citext` | `anna@example.org` to `Anna@example.org` | not played, see below | **`anna@example.org`** |
| `text` with a collation that ignores case | the same | not played, see below | **`anna@example.org`** |
| `varchar`, `jsonb` | `a` to `b` | Proven | right |
| `json` | anything | not proven: `operator does not exist: json = json` | `start` stops |

**The two lines that ignore case I played with the trigger alone:** its text from the script, by hand, on such a table on PostgreSQL 18. No project of MIG-Ace had such a column.

An address or a name whose letters somebody corrects during the upgrade is the case that a user would notice. The numbers differ in their scale only, and columns that Hibernate makes for a `BigDecimal` have a fixed scale, so they are not concerned.

**With `json` the old version suffers too.** `start` stops at the copy, and the trigger is there already: from then on every update of the old version ends with `operator does not exist: json = json`. The proof stops a developer before that, with the same words, which do not say that the type cannot be renamed this way. The page lists the "Columns that it refuses", and `json` is not among them. Hibernate makes `jsonb` on PostgreSQL, so this is rare.

## How often

Every time: `numeric` and `json` on PostgreSQL 18 and 15; the case on 18, once each.

## What I think the cause is

The trigger and the copy ask `is distinct from`, which uses the equality of the type. Two values can be equal there and not the same, and `json` has no equality.

`*<>` on a row (`row(new.email) *<> row(old.email)`) compares the stored bytes and works for each type. For the trigger that is what is wanted: it has to know whether something was written, not whether it means something else. I have not tried it.

## The scenario as data

`node tests/field/values/both-write.mjs rename-numeric-scale rename-json rename-jsonb rename`. The trigger with `citext`: a table with `mail` and `email` as `citext`, the function `mig_sync_…` of any script with a rename, one update that changes a letter from small to capital.
