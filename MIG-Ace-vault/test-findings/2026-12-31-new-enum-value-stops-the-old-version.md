---
type: finding
date: 2026-12-31
commit: a79fb45 (product as of 5874435)
spec: T7
severity: misleads
status: in a spec
---

# "Add a value to an enum: the old version keeps working" is not so with Hibernate

## What I did

A project with rolling upgrades and one entity with an enum, two constants in release 1.0.0 and a third in 1.1.0. By the pages: `mig make`, `phase: finish` where the proof asks for it, `mig test` ("Proven with 1 baseline and 1 walk of a rolling upgrade"), release. Then on PostgreSQL 18, with real applications of both releases (Hibernate 7.4.18, `ddl-auto=validate`; each start writes one row of every entity and reads all rows):

1. `start` of 1.1.0;
2. the application of 1.0.0: writes and reads, fine;
3. the application of 1.1.0: writes a row with the new constant, fine;
4. the application of 1.0.0 once more.

## What I expected, and why

`zero-downtime.md`, "Which changes are safe", the column "Old version keeps working?": "Add a value to an enum | **yes**". The row before it has its condition written beside it ("yes, when the old version survives a prepared statement whose result changes"); this one has none.

## What I saw

Step 4, in all four ways in which Hibernate stores such a thing:

| Mapping | The old application, at its next query of the table |
|---|---|
| `@Enumerated(STRING)`, a `varchar` with a check | `IllegalArgumentException: No enum constant Enum1.Place.WINDOW` |
| ordinal, a `smallint` with a check | `ArrayIndexOutOfBoundsException: Index 2 out of bounds for length 2` |
| `NAMED_ENUM`, an enum of the database | `IllegalArgumentException: No enum constant NamedEnum1.Cover.LEATHER` |
| a new class in an inheritance in one table (`DTYPE`) | `HibernateException: Unknown discriminator value for Single1$Payment` |

**One row is enough for every list in which it is.** It is not the new row alone that the old version cannot show: the whole query fails, so the page with all shelves is gone for every user of an old pod, from the first new row to the end of the roll-out. And after a rollback of the application, which stays possible until `finish`, it is gone for good, until somebody changes the row.

No value is lost, and the database is right.

## How often

Every time, 4 of 4 mappings.

## What I think the cause is

The proof compares schemas, and the schema is fine: the old version never writes the value. It reads it. MIG-Ace cannot see that in a schema, so this is a matter of the page, and perhaps of a word from `mig make` or of the walk when a list of a check gets longer.

The way that works is one release more: the first one knows the constant and never writes it, the next one writes it.

## The scenario as data

`HA=1 node tests/field/first-hour/first-hour.mjs Enum Ordinal NamedEnum Single`, the step "and 1 once more".
