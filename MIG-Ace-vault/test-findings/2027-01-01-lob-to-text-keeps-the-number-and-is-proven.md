---
type: finding
date: 2027-01-01
commit: 1be5f25
spec: T10
severity: loses or damages data
status: corrected
---

# `@Lob String` becomes an ordinary text: each text is replaced by a number, and that is proven, while the right conversion is not

## What I did

`@Lob String notes` becomes `@Column(length = 4000) String notes`, or `text`. Many teams make this change as soon as they see that Hibernate keeps the text of an `@Lob String` outside the table on PostgreSQL, with a number of the type `oid` in the column. `mig make`, its `todo`, `mig test`, the release, the upgrade of a database with 600 customers on PostgreSQL 18, the application of the new release.

## What I expected, and why

*Generated snippets*: "Delete the `todo` line if every value converts, or write the conversion behind `using`". Every value converts: PostgreSQL makes a text of an `oid` by itself. So either the texts arrive, or something says that they do not.

## What I saw

The `todo` is the one of every change of a type: "Confirm the new type of customer.notes, oid to character varying(4000), or give the conversion with using". The line away, `mig test`: "Proven with 1 baseline". After the upgrade:

```text
Customer.notes, written by the old version: 211 times, such as "it's4" is read as "45616"
```

The texts are still in `pg_largeobject`, and only until somebody runs `vacuumlo`, which takes each large object that no `oid` column names any more.

**The right conversion fails in the proof.** As native SQL, because MigQL has no `using` ([[2026-12-31-using-is-asked-for-and-not-known]]):

```text
  ✗ 20270101-0635-customer, part customer-change-type-notes failed on baseline 1.0.0
    alter table customer alter column notes type varchar(4000) using convert_from(lo_get(notes), 'UTF8')
    ERROR: large object 1 does not exist
```

The row that `mig baseline` wrote has the number 1, and there is no such object. So the developer has tried both, and the proof speaks for the one that destroys the texts.

What is proven and right takes four parts: a new column, a native `update … where notes in (select oid from pg_largeobject_metadata)`, the drop of the old column, a rename. I found it because I knew why the row failed.

## How often

Always. `@Lob byte[]` to `byte[]` (`oid` to `bytea`) does not convert by itself, so nothing is lost there, but its right conversion, `lo_get(image)`, fails at the same row.

## What I think the cause is

`oid` to text is a cast of the number. For a column of the type `oid` the `todo` could say what stands in it, "the numbers of large objects; the cast keeps the number, not the content", with the statements that read the content. And the generated row could have a real large object, `lo_from_bytea(0, …)`, so that a conversion that reads it can be proven. The number 1 was my own advice in [[2026-12-31-first-baseline-stops-at-a-lob]], "any number does"; it was too short a thought.

## The scenario as data

`tests/field/first-hour/year/type-lob-to-string/`, or

```sql
create table customer (id bigint primary key, notes oid);
-- next release
create table customer (id bigint primary key, notes varchar(4000));
```

**Tried again on 22c694d, 2027-01-01:** right with the application stopped. `mig make` now writes the conversion that reads or writes the content, and after the `todo` line is taken away the proof passes, without a line by hand. All four lines of T10, `type-lob-to-string`, `type-lob-to-bytes`, `type-string-to-lob` and `type-bytes-to-lob`, have each of their 2,583 values. That holds where one user migrates and runs the application. With two users it does not: [[2027-01-01-large-objects-belong-to-the-user-that-migrates]].
