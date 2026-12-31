---
type: finding
date: 2026-12-31
commit: c06d3fe (product as of c53057b)
spec: T7
severity: misleads
status: new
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

## How often

6 of 6 kinds. The first tester met it too, and left a note in `tests/field/ground/releases2.sh`.

## What I think the cause is

The sentence of the page is ahead of the program. Either the sentence goes until the line is written, or `mig make` writes it: it knows the kind of each part, and the table "Which changes are safe" is the rule.

## The scenario as data

```json
{ "project": "examples/bookshop", "ha": true, "change": "check on order_item.quantity", "then": ["mig make --batch --no-llm", "mig test"] }
```
