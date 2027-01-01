---
type: finding
date: 2026-12-31
commit: 142fc49 (product as of 5874435)
spec: T9
severity: stops a developer
status: corrected
---

# `mig baseline` stops at a mandatory `@Lob`, and no entry can give the value

## What I did

`@Lob @Column(nullable = false) byte[] image`, the ordinary way to keep a picture. Hibernate writes `image oid not null`. A new project with this table, and `mig baseline 1.0.0`.

## What I expected, and why

`proof-loop.md`: "The first baseline of a project is made by `mig baseline <name>`: an install of the schema of now, with rows."

## What I saw

```text
mig baseline: a row of picture cannot be inserted: The column image of picture has the type oid, for which no value is generated. Give a value in the entry.
```

Code 1, no baseline, and there is no entry in a project without a snippet. It is the brother of [the enum](2026-12-31-first-baseline-stops-at-an-enum.md), and the cure of that one does not reach it: M7.34-AC-01 reads checks, and here there is none. `--rows` of AC-02 would help, if the message names it.

Later, when a snippet adds a mandatory column of this type to a table, `mig make` writes the row without a word and `mig test` stops with the same message. There the entry exists, and `row: { image: 1 }` is enough.

## How often

Every time. Of the types that Hibernate wrote for my entities, `oid` was the only one without a generated value; uuid, bytea, numeric, intervals as numbers, times with and without zone, arrays, jsonb and enums of the database have one.

## What I think the cause is

The generator of values has no case for `oid`. Any number does: no key refers to a large object.

## The scenario as data

`create table picture (id bigint not null, image oid not null, primary key (id));`, an empty `migrations/`, `mig baseline 1.0.0`. With entities: `tests/field/first-hour/first-hour.mjs Lob`.

**Tried again on 1be5f25, 2027-01-01:** corrected: the baseline has the number 1. That number, which I proposed, stands in the way later, when the large object becomes a text: [[2027-01-01-lob-to-text-keeps-the-number-and-is-proven]].
