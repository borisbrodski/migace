---
type: finding
date: 2027-01-02
commit: 9e1d2102 (with the correction bd006598)
spec: T10 (renames), a retry
severity: stops a developer
status: corrected
---

# `updated_at`, set by a trigger, cannot get another name in a rolling upgrade: the proof asks for a value that version 1.0.0 does not keep either

## What I did

`book.updated_at` is set by a trigger for every update, `new.updated_at := now()`. Release 1.1.0 renames it to `changed_at` with `column-rename`, and the trigger with it. Since bd006598 the run itself is right: 16 of 16 on PostgreSQL 18, in one run and in two phases, the times of 2020 and 2021 stay, and no row differs.

## What I saw

`mig test` is red every time, now also with `clock_timestamp()`:

```text
✗ book.updated_at: 20280101-0900-ren, part ren carries the values of this column to book.changed_at, and the upgrade drops the column.
  The value of a row that was there before the phase start arrived. Of what an application of the release 1.0.0 wrote after the phase
  start, this did not: the value that it changed in a row.
```

| | `mig test` |
|---|---|
| the same rename without the trigger | proven |
| with the trigger, called `set_time` or `a_touch` | red |
| with the trigger on the list `ha.triggers.allowed` | red, the same |

The proof writes a value of its own into `updated_at` as version 1.0.0 would, and looks for it in `changed_at`. But the trigger of 1.0.0 puts the time in its place in the same moment. The value is lost in 1.0.0 itself, without any upgrade. Both columns have the time of the trigger afterwards, which is what the older version reads.

## What I expected, and why

A value that is not in the old column right after the write is no value that the upgrade lost. The proof can look there first.

## How often

Every time. `updated_at` with a trigger is the commonest trigger there is.

## The way out

None in a rolling upgrade that I know: the advice in the message, to read the column once more in `finish`, carries the same time. Renaming it with the application stopped, or not at all.

## The scenario as data

`MIG= RUNNER= node tests/field/values/proof-that-changes-its-mind.mjs`

**Tried again on ebe433fa, 2027-01-02:** right. `now()` and `clock_timestamp()`, the trigger called `set_time` and `a_touch`: proven 3 of 3 each, and on the server 2020 and 2021 stay, in one run and in two phases. But a neighbour of it is a new finding: where the trigger changes a value and the team copies in `start` alone, [the loss is proven](2027-01-02-proof-no-longer-sees-a-loss-behind-a-trigger-that-changes-the-value.md).
