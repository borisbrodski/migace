---
type: finding
date: 2027-01-01
commit: 4cb41ac (product as of d26ea15)
spec: T11
severity: breaks an upgrade
status: new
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
