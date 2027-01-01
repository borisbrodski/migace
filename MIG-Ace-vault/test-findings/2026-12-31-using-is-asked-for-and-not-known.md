---
type: finding
date: 2026-12-31
commit: b7063b8 (product as of b7063b8)
spec: T9
severity: stops a developer
status: in a spec
---

# `mig make` and the manual ask for `using`, and MigQL does not know it

## What I did

A column gets a type to which PostgreSQL does not convert every value: `varchar(255)` to `varchar(40)`, or an enum that was stored as a number and is stored as a string now, `smallint` to `varchar(255)`. `mig make` writes:

```text
todo: Confirm the new type of country.code, character varying(255) to character varying(40), or give the conversion with using
do: alter table country alter column code type varchar(40)
```

*Generated snippets* says the same: "write the conversion behind `using` in the statement first". I did that.

## What I expected, and why

That it is accepted, since two places tell me to write it.

## What I saw

```text
error: Unexpected "using". The value is complete before it.
```

For `using code`, `using substring(code, 1, 40)`, `using (substring(code, 1, 40))` and `using substring(code from 1 for 40)`.

Native SQL works: the same statement under `native: postgresql:` is proven, for both changes, and the application of the new release starts and writes. Neither the message, the `todo` nor the page says so. For the enum there is no way without `using`, since every row has to change.

## How often

Every time.

## What I think the cause is

The text of the `todo` was written for the SQL of PostgreSQL, and the grammar of MigQL has no `using` behind `alter column … type`. Either the grammar learns it, or `mig make` writes this part as native SQL with a `using` to fill in, and the page shows that form.

## The scenario as data

`node tests/field/first-hour/first-hour.mjs Shorter OrdinalToString`; `answers.json` has the native form that works.
