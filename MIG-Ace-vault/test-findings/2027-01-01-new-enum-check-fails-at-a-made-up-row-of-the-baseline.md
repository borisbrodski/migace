---
type: finding
date: 2027-01-01
commit: 6687ce2 (product as of c956427)
spec: T10
severity: stops a developer
status: in a spec
---

# From Hibernate 5 to 7, every enum stops `mig test` at a row that MIG-Ace made up itself

## What I did

A project with Hibernate 5.6 makes its first baseline and its first release. Then it moves to Hibernate 7; the entity classes stay as they are. `mig make`, `mig test`.

Hibernate 5 wrote `cover varchar(10)` for an `@Enumerated(EnumType.STRING)`. Hibernate 7 writes `cover varchar(10) check (cover in ('HARD','SOFT'))`.

## What I expected, and why

A proof. Both schemas are Hibernate's own, every row that the application wrote has a value of the enum, and `mig make` wrote the right part.

## What I saw

```text
check      migrated: stopped                                FAILED
  ✗ 20270101-0736-book, part book-add-book-cover-check failed on baseline 1.0.0
    alter table book validate constraint book_cover_check
    ERROR: check constraint "book_cover_check" of relation "book" is violated by some row

The new snippets fail on the baseline. Correct them, then run mig test.
```

The snippet is right and cannot be corrected. The row is one that `mig baseline` made when there was no check yet: `('covercover')`. Nothing says so. What a developer tries next is a data part that "repairs" the rows, such as `update book set cover = null where cover not in ('HARD','SOFT')`. That part is then shipped to every customer, for a row that only the baseline has.

Two ways work, and the message names neither:

- `mig baseline 1.0.0 --replace --rows <file>` with `row: { cover: 'HARD' }`, for each enum of the project, if the release of the baseline can still be built;
- the word in `baselines/1.0.0/1.0.0.sql` changed by hand. Then it is proven at once.

## How often

Always, for each column that gets a check which a generated value does not pass. Played with Hibernate 5.6.15 to 7.4.18, and with the two statements below.

## What I think the cause is

The baseline does not know what the schema of a later release will ask of its rows. But `mig make` knows the check, and that the rows of a baseline of `mig baseline` are generated. It can read a list of values already, as it does for the new test row. So it could name the table, the column and the value, and say that the row is its own; or offer to put a value of the list into the rows that it made.

For a walk of a rolling upgrade there is such a sentence already: "it is about a test row, not about the rows of an installation". Here it is missing.

## The scenario as data

`tests/field/first-hour/year/project-hibernate-5-to-7/` without the key `rows` of its `change.json`, or

```sql
create table book (id bigint primary key, cover varchar(10));
-- next release
create table book (id bigint primary key, cover varchar(10) check (cover in ('HARD','SOFT')));
```
