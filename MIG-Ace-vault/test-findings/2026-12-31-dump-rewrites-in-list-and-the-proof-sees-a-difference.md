---
type: finding
date: 2026-12-31
commit: 142fc49 (product as of 5874435)
spec: T9
severity: misleads
status: corrected
---

# After a dump, `varchar in ('A', 'B')` counts as another check: a moved baseline does not pass the proof

## What I did

A project with one table, release 1.0.0. A second table with an enum as Hibernate writes it, `mig make`, `mig test` ("Proven"), release 1.1.0. Then the baseline is moved, as `proof-loop.md` describes:

```sql
create table shelf (id bigint not null, place varchar(10) not null check ((place in ('HALL','CELLAR'))), primary key (id));
```

```text
$ mig baseline 1.1.0 --release 1.1.0
$ mig test
```

## What I expected, and why

"Proven": nothing has changed but the place where the proof starts.

## What I saw

```text
1.1.0      compared: 1 difference                           FAILED
  ✗ A and B differ
    different   check constraint shelf.shelf_place_check: expression:
      expected ((place)::text = ANY ((ARRAY['HALL'::character varying, 'CELLAR'::character varying])::text[])),
      actual   ((place)::text = ANY (ARRAY[('HALL'::character varying)::text, ('CELLAR'::character varying)::text]))
Not proven: 1 of 1 baseline failed.
```

The two are the same check. `mig make` gets the developer past it, with a snippet that drops the constraint and adds it again. That snippet goes to every customer, where it reads the whole table for nothing.

## How often

Every time, for every check with `in` or `not in` on a `varchar` column, so for every enum of a Hibernate project and for the `DTYPE` of an inheritance in one table. Not for `text`, `char`, numbers, `=`, `<>`. The bookshop has no such check.

The same happens to a baseline that is a real dump, which the page recommends.

## What I think the cause is

PostgreSQL prints the check in the first form, and reads its own text back into the second. From then on the text stays the same. So the text of a check depends on how often the database was dumped and restored. A real `pg_dump` and restore on PostgreSQL 15 and 18 does the same, to a check, to the condition of a partial index and to a view:

```text
installed: CHECK (((place)::text = ANY ((ARRAY['HALL'::character varying, 'CELLAR'::character varying])::text[])))
restored:  CHECK (((place)::text = ANY (ARRAY[('HALL'::character varying)::text, ('CELLAR'::character varying)::text])))
```

**This matters most for M7.29.** A customer who moved to a new server with `pg_dump` has the second form everywhere, and a check of the schema before a migration would report every enum of it as a difference. The journal of M7.29 measured that the text is the same on every version; it did not measure a dump. If both sides are sent through PostgreSQL once more before they are compared, as a check on an empty table, both get the second form.

## The scenario as data

The table and the commands above. `tests/field/first-hour/first-hour.mjs Enum Single` meets it with entities.

**Tried again on 1be5f25, 2027-01-01:** corrected for a check and for the condition of an index: release, `mig baseline 1.1.0 --release 1.1.0`, "Proven". Not for a view, a trigger with `when`, a computed column and an expression of an index, where already the first baseline fails: [[2027-01-01-view-with-a-list-of-values-is-never-proven]].
