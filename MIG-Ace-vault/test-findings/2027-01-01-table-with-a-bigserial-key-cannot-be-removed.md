---
type: finding
date: 2027-01-01
commit: 493834c (product as of 417b7e4)
spec: T14, Mastodon 4.2.29 to 4.3.23 and 4.3.23 to 4.4.33
severity: stops a developer
status: corrected
---

# A table or a column with a bigserial cannot be removed: the sequence is dropped a second time

## What I did

Took a table with a `bigserial` key out of `schema/`, `mig make`, `mig test`. In T14 it came twice: Mastodon 4.3 removes `devices`, `one_time_keys` and `system_keys`, 4.4 removes `imports`.

## What I expected, and why

One part, `drop table device`. PostgreSQL drops a sequence together with the column that owns it, and a `bigserial` owns its sequence.

## What I saw

`mig make` writes a second snippet, `device-id-seq-drop-sequence`, behind the first:

```text
ERROR: sequence "device_id_seq" does not exist
```

| The table that goes | |
|---|---|
| `id bigserial primary key` | red |
| two such tables, one refers to the other | red, for both sequences |
| as `pg_dump` writes it: `create sequence`, `alter sequence … owned by`, `set default nextval` | red |
| only a column `nr bigserial` goes, the table stays | red: `sequence "device_nr_seq" does not exist` |
| a sequence that nobody owns, used in a default | proven, and there the drop is needed |

`mig make` finds it in its own check and ends with code 1. The way out is to delete the second snippet by hand. Nothing in the message says so, and the file looks as if it was needed.

## How often

Every time, on 417b7e4 and on the older 8cfdb90.

## What I think the cause is

The sequence is compared as an object of its own, and who owns it is not asked when it goes. `pg_depend` has it (`deptype = 'a'`).

## The scenario as data

`node tests/field/make/drop-serial.mjs`

**Tried again on 90394fb, 2027-01-01:** right, all seven plays, each with one part. Right too: a table with a bigserial that gets another name, and a bigserial that becomes a plain number. A sequence that a second table uses: [[2027-01-01-sequence-that-another-table-uses-stops-the-drop-of-its-owner]].
