---
type: finding
date: 2027-01-01
commit: ac82f09
spec: T14, the sample of JHipster
severity: rough
status: corrected
---

# A schema that `pg_dump` wrote is taken as it is, but for the two lines `\restrict` that every `pg_dump` of today writes

## What I did

A project that exists has its schema in a database and not in a file. So `pg_dump --schema-only` into `schema/101-schema.sql`, and `mig baseline 1.0.0`.

## What I expected, and why

*The desired schema*: "everything PostgreSQL can do is allowed in these files". `pg_dump` is the tool of PostgreSQL for such a file, and the first step of every team that comes with a database.

## What I saw

```text
schema/101-schema.sql:5:1: error: PostgreSQL cannot read this file: syntax error at or near "\"
```

Line 5 is `\restrict GwDgeOnE…`, and the last line is `\unrestrict …`. They are commands of `psql`, and since August 2025 each `pg_dump` writes them, in all supported versions. Without the two lines the rest goes through as it is: ten tables with `SET`, `set_config('search_path', '')`, `public.` in front of the names, `ALTER TABLE ONLY` and identities. "Proven."

Either `mig` leaves them out, as it knows what they are, or the message says that the file has commands of `psql`, and that `\restrict` and `\unrestrict` can go. No page of the manual names `pg_dump` as the way to the first `schema/`.

## How often

Every time with a current `pg_dump`. Seen with 18.7.

**Tried again on eab04e0, 2027-01-01:** right. The files of `pg_dump` 18.7 for v2.20.0 and v10 of the sample of JHipster go into `schema/` as they are, one after the other, with Windows line ends too. Another command of `psql`, such as `\connect` of `pg_dump --create`, is refused as before, at its line. Inside a text the line goes too: [[2027-01-01-restrict-is-cut-out-of-a-text-too]].
