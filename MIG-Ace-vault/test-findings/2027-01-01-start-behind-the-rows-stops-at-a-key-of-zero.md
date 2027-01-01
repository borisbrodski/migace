---
type: finding
date: 2027-01-01
commit: 46cdf25
spec: T9
severity: breaks an upgrade
status: corrected
---

# The part that sets a new sequence behind the rows stops the upgrade where the highest key is 0 or below

## What I did

A table `book` with a key of the application, and a release that brings `book_seq`. `mig make` writes the new part of M7.39-AC-15 by itself, without a `todo`:

```sql
select setval('book_seq', (select max(id) from book))
```

`mig test` says "Proven". Then the upgrade of a database whose only row is the one for "unknown", with the key 0, or -1.

## What I expected, and why

*Generated snippets*, "A new sequence for rows that are there": "The next number is then the one behind the highest key". Behind 0 that is 1, which is what the sequence gives when nobody touches it. And what is proven goes through.

## What I saw

```text
20270101-1011-book-seq, part book-seq-start-behind-the-rows: FAILED: setval: value 0 is out of bounds for sequence "book_seq" (1..9223372036854775807)
Stopped. Nothing after the failed part was run.
```

More keys than that one, and how the part deals with them, on PostgreSQL 17:

| Keys in `book` | `mig test` | The upgrade and the next row |
|---|---|---|
| 1 to 200, blocks of 50; an integer key; a key with another name; names in capitals; a default of the column; an identity that becomes a sequence; no row | proven | **right** |
| only 0; only -1 | **proven** | **the upgrade stops** |
| `numeric(19,0)` | red: `function setval(unknown, numeric) does not exist` | – |
| `varchar`, `uuid`, and a `book_seq` beside it | red: `function setval(unknown, text) does not exist`, `function max(uuid) does not exist` | – |
| keys that go down, `increment -1` | red: `value 9223372036854775807 is out of bounds` | – |
| a sequence with a `maxvalue` | red, the same message | – |
| `start 1000`, and the highest key is 5 | proven | works, but the next number is **6** and not 1000 |

The red ones cost only time: `mig make` wrote the part itself, and its author has to find out why it cannot work. The last line goes past what `schema/` says: somebody who wrote `start 1000` kept the numbers below for something, and a fresh installation does start at 1000.

## How often

Every time. A table with no other row than a placeholder is rare; an installation that has just been set up, or a host that does not use this part of the product, has one.

## What I think the cause is

`setval` refuses a value below the minimum of the sequence. The test rows of the proof have positive keys, so no walk sees it. A lower bound heals the placeholder and the `start 1000`, for a sequence that goes up:

```sql
select setval('book_seq', max(id)) from book having max(id) >= <start of the sequence>
```

Without a row in the result the sequence stays as it is. I tried the statement by hand, blocks of 50: highest key 0 or -1 or no row, next number 1; 5 with `start 1000`, 1000; 200, 250; 1000 with `start 1000`, 1050.

## The scenario as data

`MIG=… RUNNER=… PGPORT=… CONTAINER=… node tests/field/make/behind-the-rows.mjs [part of a name]`

**Tried again on b268470 (37bca5b), 2027-01-01:** right. A highest key of 0 or -1 goes through and the next number is 1; `numeric(19,0)` is set behind its rows; `start 1000` gives 1000 above rows with small keys; a key of text or uuid, or of two columns, gets the question of the `todo` in place of a statement that cannot work. Left are two rare ones, both red in `mig test` and not at a host: a sequence that goes down (`increment -1`), and one with a `maxvalue`, where the largest bigint of the row of the baseline is out of bounds.
