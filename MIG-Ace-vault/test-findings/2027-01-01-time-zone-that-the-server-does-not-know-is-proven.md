---
type: finding
date: 2027-01-01
commit: 4cb41ac (product as of d26ea15)
spec: T11
severity: breaks an upgrade
status: corrected
---

# `postgresql.time-zone: US/Eastern` is proven, and no official image of PostgreSQL knows it

## What I did

The new setting `postgresql.time-zone` with `US/Eastern`: `mig test`, `mig release`, then the upgrade of a database on PostgreSQL 18, `docker.io/library/postgres:18`. With `EST` an install. Then the names that the proof knows against those of five images.

## What I expected, and why

*Running migrations*: "The proof of `mig test` runs the same script, so it proves what a run does."

## What I saw

"Proven with 1 baseline." On the server:

```text
ERROR: time zone "US/Eastern" not recognized
```

from `status`, from the dry run and from the run. Nothing is changed, and `status` says it before, which is good. But the host cannot do anything about it, short of installing other time zones on the server, and the developer has to ship another release.

PGlite brings 598 names. I compared them with `pg_timezone_names` of the images:

| Server | Names that the proof knows and the server does not |
|---|---|
| 15, 16, 17, 18 (Debian, the official images) | **113** |
| 15.2-alpine | 1 (`America/Coyhaique`) |

They are the old names, which Debian keeps in a package of its own, `tzdata-legacy`: all `US/…`, `EST`, `GB`, `Asia/Calcutta`, `Asia/Saigon`, `America/Buenos_Aires`, `Europe/Kiev`. In the other direction a server with an old table does not know a new name; `America/Coyhaique` is one.

A name that is no zone at all, `Europe/Berlln`, is found by the first command that runs the script: `mig baseline: the install failed: the script: time zone "Europe/Berlln" not recognized`. An offset, `+02:00`, is refused with a good message.

## How often

Always with one of the 113 names on a server of that kind.

## What I think the cause is

The proof asks PGlite. `mig compile` could take only names that are no alias, or warn at one of the old names and say the new one: `US/Eastern` is `America/New_York`. One line on the page would help, too.

## The scenario as data

`tests/field/values/zones.sh`, the last part, with `EST`. The names: `select name from pg_timezone_names` in PGlite and in the image.

**Tried again on 23414e6 (repair efc77e4), 2027-01-01:** better, and not closed. I held the 598 names that the database of the proof knows against the setting and against the images `postgres:15` and `postgres:18`, which know 487.

- **Eleven names still pass and are on no such server:** `EST`, the example of this finding, `CET`, `CST6CDT`, `EET`, `EST5EDT`, `HST`, `MET`, `MST`, `MST7MDT`, `PST8PDT`, `WET`. Since version 2024b of the time zone database they are links too.
- **The case is a way past it.** `us/eastern`, `US/EASTERN` and `Us/Eastern` are accepted, and PostgreSQL does not look at the case of a zone either.
- **Names of today are refused.** 48 of the 150 refused names are on both servers, and some are no old names at all: for `Europe/Bratislava` the message says "a second name of Europe/Prague, and many servers do not have such names. Write Europe/Prague"; so for `Europe/Vatican`, `Europe/Nicosia`, `Asia/Istanbul`, `Arctic/Longyearbyen`. Nobody is stopped for long, but a team in Bratislava reads something about its zone that is not so. `backward` of the time zone database has both kinds in one list.
