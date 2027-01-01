---
type: finding
date: 2027-01-01
commit: a455563 (product as of a455563)
spec: T5
severity: stops a developer
status: corrected
---

# A comment on a column of a view stops the install

## What I did

`schema/110-views.sql`, in the order in which everybody writes it:

```sql
create view v as select id, a from book;
comment on column v.a is 'the a';
```

`mig make`, `mig test`.

## What I expected, and why

That it runs: PostgreSQL takes the file, and so does MIG-Ace where it builds `schema/` ("built from schema/ ok").

## What I saw

```text
install    installed: stopped                               FAILED
✗ install, part 110-views.sql failed on an empty database
ERROR: relation "v" does not exist
Not proven: the install failed.
```

A `comment on view` in the same place works. So the script of the install takes the comment on a column for one of a table and runs it before the view is made. The message names the file and not the line, and nothing in the file is wrong.

## How often

Every time.

## The scenario as data

`node tests/field/odd/odd.mjs 'small: a comment of a column of a view'`

**Tried again on c956427, 2027-01-01:** corrected, for a view with names in quotes and for the column of a materialized view too, and after the view has changed.
