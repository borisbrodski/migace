---
type: finding
date: 2026-12-31
commit: b7063b8 (product as of b7063b8)
spec: T9
severity: breaks an upgrade
status: in a spec
---

# A new sequence for old rows starts at 1: the new release cannot write, and all was proven

## What I did

Five ordinary changes of a Hibernate project, each from the entity classes to the running application (`tests/field/first-hour`):

| Kind | The change |
|---|---|
| `HibernateSix` | the move from Hibernate 5 to 6: every entity took its number from `hibernate_sequence`, and now each has a sequence of its own, `author_seq` and `book_seq` |
| `TableRenamed` | `@Table(name = "customer")` becomes `client`, so Hibernate asks for `client_seq` |
| `SequenceRenamed` | another `sequenceName` |
| `IdentityToSequence`, `SequenceToIdentity` | another `GenerationType` |

`mig make`, the answer to its `todo` where there was one, `mig test`, the release, the upgrade of a database with rows, and the application of the new release, which saves one entity.

## What I expected, and why

That it saves it. `mig make` is there so that nobody has to know what a change of an annotation means for a database with rows.

## What I saw

`mig make` writes, for the renamed table:

```sql
create sequence client_seq … start with 1 …
alter table customer rename to client
drop sequence customer_seq
```

`mig test` says "Proven". The upgrade ends well. `mig make` finds nothing more. The first row that the application saves:

```text
ERROR: duplicate key value violates unique constraint "client_pkey"
```

The highest id of my table was 2500 and the next number 1. No `todo`, no warning and no word of `mig test` spoke of it, in any of the five. For the renamed table there is a `todo`, about the table alone.

**With rolling upgrades the new version fails right after `start`**, next to the old one, and still after `finish`.

A database does not heal by trying again: each try takes one number, or fifty. Where rows were deleted, I expect something worse, which I did not play: a free number is given out again, and what still names the old row by its number then means the new one.

## How often

Five of five kinds on PostgreSQL 18. `HibernateSix` and `TableRenamed` on 15 too; `HibernateSix`, `SequenceRenamed` and `IdentityToSequence` with rolling upgrades on 18.

## What I think the cause is

The proof compares the schema, and the position of a sequence is no part of it. The test rows bring their own numbers, so no step of the proof ever asks the sequence for one. And `mig make` treats a new sequence as something without a past.

**The cure is one statement, and the obvious form of it is wrong.** I set `author_seq` in five ways, with 200 rows in the table, and started the application of Hibernate 6:

| Statement | The application |
|---|---|
| none | fails |
| `setval('author_seq', (select max(id) + 1 from author), false)` | **fails too** |
| `setval('author_seq', (select max(id) from author))` | works, the next row gets 201 |
| `setval('author_seq', (select max(id) + 1 from author))` | works, 202 |
| `setval('author_seq', (select max(id) + 50 from author), false)` | works, 201 |

Hibernate takes numbers in blocks of 50 (`allocationSize`) and counts back from the number that it gets.

So `mig make` could write that part itself. It knows the table where the sequence is called `<table>_seq` and the key is a number; elsewhere a `todo` can ask which table takes its numbers there. For the renamed table, `alter sequence customer_seq rename to client_seq` keeps the position. And `mig test` could ask each new sequence for a number after the upgrade and look whether a row has it.

With rolling upgrades the part has to run while the old version goes on taking numbers from the old sequence, so the two would meet a little later. I have no way to offer for that.

## The scenario as data

`node tests/field/first-hour/first-hour.mjs HibernateSix TableRenamed SequenceRenamed IdentityToSequence SequenceToIdentity`, with `HA=1` for rolling upgrades.
