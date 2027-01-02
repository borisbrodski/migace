---
type: finding
date: 2027-01-01
commit: ac82f09
spec: T7, T5
severity: rough
status: in a spec
---

# PostgreSQL 18 gives every `not null` a name; an upgraded database has another one than a new database, and the proof does not say so

## What I did

PostgreSQL 18 keeps `not null` as a constraint with a name, which one can give in `create table`: `mail varchar(90) constraint mail_needed not null`. I compared the names in an upgraded and in a new database, after changes that are proven. `tests/field/make/not-null-name.mjs`.

## What I expected, and why

*The desired schema* has a table of what is compared and what is not. The name of a `not null` is in neither column, and *Give every constraint and index a name* says that names matter.

## What I saw

| The change, as `mig make` writes it | Upgraded | New |
|---|---|---|
| a column gets another name, application stopped | `customer_mail_not_null` | `customer_email_not_null` |
| a table gets another name | `customer_mail_not_null` | `client_mail_not_null` |
| `constraint mail_needed not null` becomes `constraint mail_is_needed not null` in `schema/`: `mig make` writes nothing | `mail_needed` | `mail_is_needed` |

All three "Proven", without a line "not compared". In T7 the databases that came from 2.x to 3.x with the application stopped have `customer_email_not_null1`, those that came in two phases `customer_email_not_null`, and so has a new one.

The values are right and the column is mandatory in each. I have seen nothing fail. What could: a later native part `alter table … drop constraint customer_email_not_null`, proven on a baseline that was made from `schema/`, meets a database in which the constraint has the old name. I did not play that.

PostgreSQL renames an index of a column as little as this one, so it is the database's own way. What is missing is the line in the table of the page, and for a name that a person gave in `schema/` a word of the proof.

## How often

Every time, on PostgreSQL 18. 15 to 17 have no such names.

## The scenario as data

`MIG= RUNNER= node tests/field/make/not-null-name.mjs`, and `tests/field/tree/newer-tool.mjs` for the tree.
