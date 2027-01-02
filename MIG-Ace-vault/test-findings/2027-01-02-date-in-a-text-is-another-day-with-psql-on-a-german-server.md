---
type: finding
date: 2027-01-02
commit: 62003012 (product as of 270fec6e)
spec: T10, a scenario of my own (settings of the host)
severity: loses or damages data
status: in a spec
---

# One proven script, the same rows: on a server with a German or a British locale `psql` makes the second of January the first of February

## What I did

`book.v` is a text with dates such as `01/02/2026`, and becomes a `date`. What does not look like a date becomes empty:

```yaml
native:
  postgresql: alter table book alter column v type date using case when v ~ '^[0-9]+/[0-9]+/[0-9]+$' then v::date end
```

`mig test` is green. The release goes to databases that differ in one setting, `alter database … set datestyle = …`, each once by the runner and once by `psql`. PostgreSQL 18, and 15 for the change above.

## What I saw

Code 0 everywhere, and no word.

| The change | The setting of the database | By the runner | By `psql` |
|---|---|---|---|
| text `01/02/2026` to `date`, native or MigQL | `ISO, MDY` | 2026-01-02 | 2026-01-02 |
| | **`ISO, DMY`** or `German, DMY` | 2026-01-02 | **2026-02-01** |
| `update book set v = '03/04/2026'`, a constant in the script | **`ISO, DMY`** or `German, DMY` | 2026-03-04 | **2026-04-03** |
| the constant as `'2026-03-04'` | any | right | right |
| `date` to text | `German, DMY` | 2026-02-01 | **01.02.2026** |
| `double precision` to text | `extra_float_digits = 0` | 0.30000000000000004 | **0.3** |
| `interval` to text | `intervalstyle = iso_8601` | **P1DT2H** in place of 1 day 02:00:00 | **the same** |
| `bytea` to text | `bytea_output = escape` | **AB** in place of \x4142 | **the same** |
| `where v = null` | `transform_null_equals = on` | **finds the rows** | **the same** |

## Nobody has to choose `DMY`

`initdb` takes the order of day and month from the locale. I made three clusters with the official image:

| `initdb --locale=` | `postgresql.conf` |
|---|---|
| en_US.utf8 | `datestyle = 'iso, mdy'` |
| **de_DE.utf8** | `datestyle = 'iso, dmy'` |
| **en_GB.utf8** | `datestyle = 'iso, dmy'` |

So it is the state of an ordinary server in Germany or Britain. The proof runs with `mdy`, and so does the runner.

That the runner is right is not the script's doing: the script sets nothing here. I take it that the JDBC driver does, which sets a date style and the digits of a number for its session; I did not look into the driver.

## What I expected, and why

What a run says already about the time zone: "A run has a time zone of its own, UTC, **so that a statement means the same whoever sends the script**; the session has its own again after the run." A date in a text is the same question, and here a wrong answer is off by months, for every day up to the twelfth, while a later day such as `13/02/2026` stops the run with an error.

The settings of the proof would do for the run: `datestyle = 'ISO, MDY'`, `intervalstyle = 'postgres'`, `extra_float_digits = 1`, `bytea_output = 'hex'`, `transform_null_equals = off`, set behind the lock and given back at the end. The first two are in the list `READ_SETTINGS` already, with which MIG-Ace reads a schema.

## How often

Every time. It needs a part that reads or writes such a value as text, and `psql`, which *With psql* offers a host as an equal way. For the last three lines of the table the runner is no help either, but there an administrator has to have chosen the setting.

## The way out

For a developer: no cast from a text that is not ISO, but `to_date(v, 'MM/DD/YYYY')`, which says what it means, or `make_date`. I did not play these two. For a host: the runner.

It is the sister of [the day of a moment is the day of the run](2027-01-02-day-of-a-moment-is-the-day-of-the-run.md).

## The scenario as data

`MIG= RUNNER= node tests/field/values/what-the-settings-make-of-a-value.mjs`
