---
type: finding
date: 2027-01-02
commit: 7bdb998e (product as of 5bfc8dd); the same on 8cfdb90
spec: T9 (an idea of my own), T14
severity: stops a developer
status: corrected
---

# `mig baseline` never ends where a hash, an enum or a `jsonb` is unique, and says nothing

## What I did

A table as an application with a login has it:

```sql
create table t (
  id bigint primary key,
  note varchar(40),
  token_hash bytea not null,
  constraint u unique (token_hash)
);
```

`mig baseline 1.0.0 --no-llm`.

## What I saw

Nothing. The command takes one core and 600 MB and has no end; I stopped it after 25 seconds, one `mig test` after more than two minutes. The measure, the same table with a unique `varchar`, takes 2 seconds. No line says what it is at.

| A unique column, or the whole key, of the type | `mig baseline` | `mig test` with a generated test row |
|---|---|---|
| `bytea` | no end | no end, where the column may be empty and the baseline came through |
| an enum (`kind in mail, sms, post`) | no end | – |
| `jsonb` | no end | – |
| a reference and an enum together, `primary key (book_id, kind)` | no end | – |
| `boolean` (one row that is the default) | goes | no end |
| `varchar`, `char(1)`, numbers, dates, `uuid` | goes | goes |
| `inet`, `interval`, a range | goes | an error that says what to do: "for which no value is generated. Give a value in the entry." |

With `--rows`, a file that gives both rows their value, it has no end either. So a project with such a table gets no first baseline, and I found no way for it.

## What I expected, and why

The sentence that there is for `inet`: no second value can be generated, give one in the entry. For an enum the values are known, so the second row can take the second one, and only behind the last there is nothing left. And with `--rows` the rows that the file gives should be enough.

## How often

Every time, as soon as a second row with a value in this column is made. `mig baseline` makes two rows for a table that has any column that may be empty, so nearly for each table. Hibernate writes such a table for `@NaturalId` or `@Column(unique = true)` on an enum with `@JdbcTypeCode(SqlTypes.NAMED_ENUM)`, for a `byte[]`, and for a join table with an enum in its key.

## What I think the cause is

`databases/postgresql/src/test-rows.ts:183`, `unique`: `for (let count = …; ; count++)` asks for the next value until the table does not have it. `plainValue` gives the same value for each `count` where the type is an enum, `bytea`, `boolean` or `jsonb`. So the same question is asked for ever. A loop that stops when `value(count)` is equal to `value(count - 1)`, with the sentence above, would be the smallest repair.

## The scenario as data

`MIG= node tests/field/make/baseline-never-ends.mjs`: four tables, `--rows`, and a snippet behind it. `MIG= node tests/field/make/test-row-never-ends.mjs`: 21 kinds of a key. Both stop a command after 15 and 25 seconds.

**Tried again on a9e0aae, 2027-01-02:** right. Every command comes to an end, 2 to 3 seconds each, for the four tables and the 21 kinds of a key. `bytea` and `jsonb` get another value in each row. For an enum and a `boolean` `mig baseline` writes the first row, names the table and the column of the one it leaves out, and says how `--rows` gives it; with `--rows` it goes. A generated test row is refused with the sentence, and goes with the value in the entry.

Two things beside it. `mig make` still writes two rows without a value for a new table with a unique enum, or with a key of a reference and an enum, and says "ok"; `mig test` is then red, with the sentence, and the developer writes the values. They are known: the second row could take the second one. And `batch`, which this had kept from me, visits every row once by an enum, a `boolean` and a `bytea` too (`batch-by-odd-keys.mjs`).
