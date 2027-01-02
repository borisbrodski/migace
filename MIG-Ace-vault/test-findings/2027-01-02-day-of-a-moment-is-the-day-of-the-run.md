---
type: finding
date: 2027-01-02
commit: 72067b70 (product as of b5db15b)
spec: T10 (types), T9
severity: loses or damages data
status: in a spec
---

# A moment becomes a day: a shop in Berlin gets the day before, and neither `mig make` nor a build asks for the zone

## What I did

`sale.at` is a `timestamptz`, and the next release wants the day only. Four ways, each proven, on a server whose database has `timezone = 'Europe/Berlin'`, with one sale of 2 January 2026 at 00:30 in Berlin.

| | The shop saw | After the upgrade | What was said of a zone |
|---|---|---|---|
| `at` becomes a `date`, the snippet of `mig make` | 2026-01-02 | **2026-01-01** | nothing |
| `update sale set day = cast(at as date)` | 2026-01-02 | **2026-01-01** | nothing |
| the same with `batch` | 2026-01-02 | **2026-01-01** | nothing |
| the first ten letters of `cast(at as varchar(40))` | 2026-01-02 | **2026-01-01** | nothing |

With the first way the time of day is gone as well, so nobody can correct it later.

The `todo` of `mig make` is

```text
Confirm the new type of sale.at, timestamp with time zone to date, or give the conversion behind the type, as "using <expression>"
```

## What I expected, and why

What its sister has. Between `timestamp` and `timestamptz` `mig make` writes "Say in which time zone the times of …", and a build warns of a part without a conversion. *Data migrations* knows that it is the same question: "Where a statement turns one into the other, **or takes the day or the time of day of a moment**, PostgreSQL needs a zone, and takes the one of the session."

## How often

Every time, for each row between midnight and the distance to UTC: an hour or two of a day in Berlin, and eight hours in Los Angeles. `timestamptz` to `time` is the same with every row.

## Two small things beside it

- The warning comes where there is no question: `timestamp` to `timestamp(3)` and `timestamptz` to `timestamptz(3)` say "the part says no conversion … say so in a native part". No zone plays a part there.
- Where PostgreSQL rounds, the `todo` does not say so: `numeric(12,4)` to `numeric(12,2)` makes 10.125 to 10.13, `numeric` to `integer` 10.50 to 11, `time` to `time(0)` 23:59:59.9 to 24:00:00. It asks in each case ("Confirm the new type"), which is the main thing. "Values are rounded" would be what to confirm.

## What I think the cause is

The question looks for a change between the two types of a time, and a `date` or `time` is not among them. For an `update` the build would need the type of the column in `cast(<column> as date)`, which it has.

## The scenario as data

`MIG= RUNNER= node tests/field/values/the-day-of-a-moment.mjs`, and `tests/field/values/smaller-types.mjs` for 23 types that hold less.
