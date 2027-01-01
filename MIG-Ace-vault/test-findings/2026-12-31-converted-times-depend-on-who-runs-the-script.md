---
type: finding
date: 2026-12-31
commit: b7063b8 (product as of b7063b8)
spec: T9
severity: loses or damages data
status: in a spec
---

# The same release turns the same time into another one, depending on the computer that runs it

## What I did

A `LocalDateTime` becomes an `OffsetDateTime`. Hibernate changes the column from `timestamp` to `timestamptz`, and `mig make` writes:

```yaml
- visit-change-type-at:
    todo: Confirm the new type of visit.at, timestamp(6) without time zone to timestamp(6) with time zone, or give the conversion with using
    do: alter table visit alter column at type timestamptz(6)
```

I took the `todo` away. Then the same script on four databases of one server, each with the one row `2027-01-01 12:00`.

## What I expected, and why

The same row in all four. *Conditions* says: "every way to run a script must come to the same result."

## What I saw

| Who ran it | The row afterwards, in UTC |
|---|---|
| the runner, on a computer in UTC | 12:00 |
| the runner, on a computer in Berlin | **11:00** |
| the runner, on a computer in New York | **17:00** |
| `psql` in the container of the server | 12:00 |

"Proven", and "Done: 1 step ran" each time. Nothing names the zone.

So an administrator at a desk and an init container in a cluster give the same customer different data. It is not seen at the upgrade, and later nobody can tell which rows were shifted.

## How often

Every time; PostgreSQL 18, once each.

## What I think the cause is

PostgreSQL converts with the time zone of the session. The JDBC driver sets it to that of its Java machine, `psql` leaves the one of the server. A script sets many things for its session, and not this one.

T4 has a play about time zones (story 4), in which the **databases** had different zones, and I agree with it that this is how PostgreSQL works. Here the databases are the same and the person differs.

Two things would help:

- **The script sets a time zone of its own**, the same for every caller, as it does for `search_path`. Then the result is at least the same everywhere, and `mig test` proves what happens.
- **The `todo` asks the question that matters:** in which zone were these times written? Only the developer knows, and the answer is `using at at time zone 'Europe/Berlin'`.

The same holds for every statement of a snippet that goes from one of the two types to the other or takes the date of a `timestamptz`. I played the change of type alone.

## The scenario as data

The project is `node tests/field/first-hour/first-hour.mjs Zoned` with `KEEP=<folder>`. Then `TZ=Europe/Berlin` and `TZ=America/New_York` before `migace-runner migrate … Zoned/1.1.0.sql`, on databases installed with `1.0.0.sql`.

**Tried again on 4cb41ac (product as of d26ea15), 2027-01-01:** corrected. `tests/field/values/zones.sh`: a server whose zone is Tokyo, and the same script from the runner on computers in UTC, Berlin and New York and from `psql` in Tokyo and New York. A `timestamp` that becomes a `timestamptz` and the other way round, a cast to a text and a literal, with times in winter, in summer, in the hour that October has twice and in the one that March does not have, and `infinity`. The five databases are equal. With `postgresql.time-zone: Europe/Berlin` the three that I played are equal too, and one hour or two away from the first five, as they should be. The run says once that the session came with another zone. The default of a `java.util.Date` that Hibernate writes as `timestamp` in the zone of the application still needs `at time zone '…'` or the setting, and the `todo` of `mig make` does not say so yet (M7.39-AC-07, open). One thing is new: [[2027-01-01-time-zone-that-the-server-does-not-know-is-proven]].

**Tried again on ac9df5f (M7.39-AC-07), 2027-01-01:** `mig make` asks for the zone, in both directions, for each column of its own, with a precision, a default and an index, and writes `using at at time zone '?'`. The script cannot be built before the question is answered, and where only the `todo` line goes and the `?` stays, `mig test` stops at `time zone "?" not recognized`. A part `do: alter table … type timestamptz` gets the warning of the build (`tests/field/make/times.sh`). That heals the finding. What is beside it:

- **`timestamptz` to `date` or to `time`, and `date` to `timestamptz`,** need a zone just as much: a visit at 00:30 in Berlin gets the day before, in `UTC`. `mig make` asks there only to "Confirm the new type", without a word about a zone, and the build says nothing at `do: … type date` and at `update visit set day = cast(at as date)`. The new section *Times and their zone* names that case itself: "or takes the day or the time of day of a moment".
- A list, `timestamp[]` to `timestamptz[]`, gets the plain "Confirm" too.
- The warning of the build comes without need where a `timestamptz(3)` becomes a `timestamptz(6)`: no time is converted there.
