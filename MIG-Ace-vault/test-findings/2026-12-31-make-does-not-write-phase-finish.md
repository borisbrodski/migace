---
type: finding
date: 2026-12-31
commit: c06d3fe (product as of c53057b)
spec: T7
severity: misleads
status: in a spec
---

# `mig make` never writes `phase: finish`, and the page on rolling upgrades says that it does

## What I did

A copy of the bookshop with a baseline and the release 1.0.0, rolling upgrades switched on with `mig ha enable`. Then one change of `schema/` at a time, `mig make --batch --no-llm`, `mig test`, and everything back.

## What I expected, and why

`zero-downtime.md`, "Parts for the finish phase": "It runs only in the finish phase, when the old version is gone. **`mig make` writes this line itself when it generates such a part.**"

`status.md` has the same thing as "Designed", which is the truth. A developer who builds a rolling upgrade reads the first page.

## What I saw

| Change of `schema/` | `phase: finish` written | `mig test` right after |
|---|---|---|
| a check on a table that exists | no | fails: an application of the release 1.0.0 no longer works |
| a wider `varchar` | no | fails |
| an optional column becomes mandatory | no | fails |
| a unique constraint | no | fails |
| a foreign key | no | fails |
| a unique index | no | fails |
| control: an optional column added | not needed | proven |

The proof catches every one, and its message says what to do: `add "phase: finish" to it`. So nothing wrong can be shipped this way. What costs time is the promise: one looks for one's own mistake first.

**Doing what the message says can lead to a second error.** A new column with a check and an index: `mig make` writes the parts in the order column, check, index. The proof asks for `phase: finish` at the check. With it, `mig test` ends before it proves anything:

```text
migrations/20260610-0900-discount-code.migql.yaml:17:5: error: The part "orders-add-ix-orders-discount-code" is in the phase start and stands after the part "orders-add-ck-orders-discount-code" of the phase finish. Inside a snippet the start parts come first: …
```

So the author also moves parts around in a file that `mig make` wrote a minute ago. It happened twice in the tree of T7: here, and where `customer.email` became mandatory with a default (rule, then default). If `mig make` wrote the phase, it could write the order too.

## How often

6 of 6 kinds. The first tester met it too, and left a note in `tests/field/ground/releases2.sh`.

## What I think the cause is

The sentence of the page is ahead of the program. Either the sentence goes until the line is written, or `mig make` writes it: it knows the kind of each part, and the table "Which changes are safe" is the rule.

## The scenario as data

```json
{ "project": "examples/bookshop", "ha": true, "change": "check on order_item.quantity", "then": ["mig make --batch --no-llm", "mig test"] }
```
