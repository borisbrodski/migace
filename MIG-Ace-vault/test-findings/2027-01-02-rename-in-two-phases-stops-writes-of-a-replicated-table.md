---
type: finding
date: 2027-01-02
commit: dd237ea (product as of cbb2bd7)
spec: T10 (renames), and a scenario of my own (what a host sets up)
severity: disturbs a running application
status: corrected
---

# After a rename in two phases a replicated table takes no update and no delete any more

## What I did

The bookshop with rolling upgrades. `book.isbn` is mandatory and unique, and gets the name `code`; the snippet is the one of `mig make`. A host copies the table to another server by logical replication, and lets PostgreSQL find the rows by the unique rule:

```sql
alter table book replica identity using index book_isbn_key;
create publication p for table book;
```

The developer knows nothing of it, and it is in no `schema/`.

## What I saw

`mig test` is green, `start` and `finish` end with 0, and `check` is content. Then the application is refused every update and every delete in this table:

```text
ERROR:  cannot update table "book" because it does not have a replica identity and publishes updates
ERROR:  cannot delete from table "book" because it does not have a replica identity and publishes deletes
```

Inserts work. Up to `finish` everything works, for both versions. The index that the identity names goes with the old column, and the new one does not get the mark. The dry runs of `start` and of `finish` say nothing about it.

What else a host can set, on PostgreSQL 18, each with writes of both versions:

| The host has | With rolling upgrades | With the application stopped |
|---|---|---|
| a publication of the table, of the schema, of all tables | right | right |
| `replica identity full` | right | right |
| **`replica identity using index`** of the column | **updates and deletes refused after `finish`** | right |
| **a publication with a list of columns**, or with a condition, that names the column | **`finish` stops**: "cannot drop column isbn of table book because other objects depend on it" | right |
| `cluster on` the index of the column | the mark is gone, without a word | right |
| `fillfactor` of that index | gone, without a word | right |
| `fillfactor` and autovacuum of the table, an event trigger that keeps a log | right | right |

## What I expected, and why

That a dry run says it before, as it does for a policy or an index of somebody else, and that `finish` gives the new index the mark of the old one. The new column already gets what hangs on the old one and no description says: rights, statistics, storage. This hangs on its index.

For the publication a stop is right, since only the host can decide about it. But `start` and the dry run of `finish` could say so, and the message does not name the publication.

## How often

Every time.

## The way out

- **Identity, before `finish`:** `alter table book replica identity using index mig_n_…_book_isbn_key`. The mark stays through `finish`. One has to find the name of the index first.
- **Identity, after `finish`:** `alter table book replica identity using index book_isbn_key`. Updates work again at once.
- **Publication:** `alter publication p set table book (id, code)` between the phases, or after the stop; then `finish` goes through.

## What I think the cause is

`finish` drops the old column with its index and gives the new index the name, and nothing reads `indisreplident` and `indisclustered` of `pg_index` or `reloptions` of the index. The look before a run asks for policies, triggers, indexes and checks, not for `pg_publication_rel`.

## The scenario as data

`MIG= RUNNER= node tests/field/search/the-host-replicates.mjs`

**Tried again on d7323187, 2027-01-02:** right for the writes. After `finish` the new index has the mark of the replica identity, and updates and deletes go; `cluster on` stays too. A host who moves the mark by hand between the phases is not disturbed by it. Played on PostgreSQL 18 with an index of this one column.

As before, and smaller: a publication with a list of columns or a condition that names the column stops `finish`, and neither the dry run of `start` nor that of `finish` says it, though the publication can be seen from the first moment (the host changes its list, and `finish` goes). And the `fillfactor` of the index is lost without a word.
