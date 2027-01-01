---
type: finding
date: 2027-01-01
commit: 1be5f25
spec: T10, T12
severity: disturbs a running application
status: in a spec
---

# A table that goes stops the deletes of the new version until `finish`

## What I did

The brother of [[2026-12-31-new-table-stops-the-deletes-of-the-old-version]], the other way round. An entity loses a collection: `@ElementCollection Set<String> tags`, and in a second play a `@ManyToMany`. `mig make` writes one part, `drop table book_tags`, and the proof asks for `phase: finish` there. With it: proven. Then a real rolling upgrade on PostgreSQL 18 (product as of a455563), both versions of a Hibernate application writing and deleting side by side. The proof I repeated on 1be5f25.

## What I expected, and why

*Zero-downtime changes*, on the new version after `start`: "A column, a table or an index that `schema/` no longer has is still there, and nothing forces a write to know it: yes".

## What I saw

The new version deletes a book. It knows nothing of `book_tags`, and the old rows, and those that the old version goes on writing, refer to the book:

```text
delete Book: ERROR: update or delete on table "book" violates foreign key constraint "fkpx8kuejqh11av9qv7r6q4p9k" on table "book_tags"
  Detail: Key (id)=(…) is still referenced from table "book_tags".
```

27 times beside the old version and 12 times during `finish`. With the `@ManyToMany` 31 and 129 times. After `finish` it works. `mig test` is "Proven" and says nothing.

## How often

Always, when a table that goes refers to one that stays, and the new version deletes rows there. The same when two entities become one, and with a `@SecondaryTable` whose field comes back into the entity.

## What I think the cause is

The sentence of the page has its condition, "nothing forces a write to know it", and here something does: the foreign key. The proof looks at inserts of the new version, and not at a delete.

A cure that I did not play: drop the foreign keys of the table that goes in `start`, and the table itself in `finish`. `mig make` could write it in a project with rolling upgrades, and the line of the page could name it.

## The scenario as data

`tests/field/first-hour/year/ref-elements-removed/`, `ref-many-to-many-removed/`, `entity-joined-up/`, `entity-secondary-table-removed/`.
