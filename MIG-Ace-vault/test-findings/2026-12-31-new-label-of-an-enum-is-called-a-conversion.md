---
type: finding
date: 2026-12-31
commit: 142fc49 (product as of 5874435)
spec: T9
severity: misleads
status: in a spec
---

# A new constant of a named enum: "PostgreSQL can only add labels", and one is only added

## What I did

An entity with an enum of the database, `@JdbcTypeCode(SqlTypes.NAMED_ENUM) Cover cover`, gets a third constant: `HARD, SOFT` becomes `HARD, SOFT, LEATHER`. Hibernate writes the labels in the order of the alphabet:

```sql
create type Cover as enum ('HARD','LEATHER','SOFT');
```

Then `mig make`.

## What I expected, and why

`alter type cover add value 'LEATHER' before 'SOFT'`. PostgreSQL has it since long, and a new constant is the one change that every enum meets.

## What I saw

```yaml
- cover-change-enum:
    todo: Change the labels of cover from HARD, SOFT to HARD, LEATHER, SOFT; PostgreSQL can only add labels, so the values need a conversion
    native:
      postgresql: |
        ?
```

The reason is true for a label that goes, and wrong here. A developer who believes it writes a new type and a conversion of the whole table.

With `alter type cover add value 'LEATHER' before 'SOFT'` in place of the `?`, everything passes: `mig test`, the upgrade on PostgreSQL 18, the start of the application, a row with the new value.

## How often

Every time that the new label is not the last one of the alphabet.

## What I think the cause is

`mig make` knows a label at the end alone, I think. A list that has all old labels in their old order, with new ones between them, is a list to which labels were only added.

## The scenario as data

`tests/field/first-hour/first-hour.mjs NamedEnum`; the answer that works is in `answers.json` there.
