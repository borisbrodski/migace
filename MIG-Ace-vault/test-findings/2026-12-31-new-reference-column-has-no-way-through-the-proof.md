---
type: finding
date: 2026-12-31
commit: d3cff79 (product as of c53057b)
spec: T7
severity: breaks an upgrade
status: corrected
---

# A new optional column with a foreign key: the proof of a rolling upgrade asks for `phase: finish`, and then fails because of it

## What I did

The most ordinary change of a Hibernate project: a new entity `Supplier`, and a new optional `@ManyToOne` to it in `Book`. A copy of the bookshop with the release 1.0.0 and rolling upgrades switched on.

```sql
create table supplier (id bigint not null, name varchar(100) not null, primary key (id));
-- in book:
supplier_id bigint references supplier,
-- in the file of the indexes:
create index ix_book_supplier on book (supplier_id);
```

```sh
mig make --batch --no-llm     # two snippets, no todo
mig test                      # 1: fails
# phase: finish at the part, as the message says
mig test                      # 2: fails
```

## What I expected, and why

That what `mig make` writes for this change is proven as it is. The release 1.0.0 does not know the column. It never writes it, the column stays empty in its rows, and an empty value passes a foreign key. If not that, then that following the advice of the message ends in a proof.

## What I saw

1. The proof of what `mig make` wrote:

```text
ha 1.0.0   start: 1.0.0 no longer works                     FAILED
  ✗ 20260112-0901-book, part book-add-book-supplier-id-fkey: an application of the release 1.0.0 no longer works after this part
      new-constraint: The table book has the new foreign key book_supplier_id_fkey. A write of the application may break it.
    … add "phase: finish" to it.
```

2. With `phase: finish` at this part, and nothing else changed:

```text
ha 1.0.0   start: the new version works; test data: book, … ok
ha 1.0.0   finish: stopped                                  FAILED
  ✗ 20260112-0901-book, part book-add-book-supplier-id-fkey failed in the walk from the release 1.0.0
    alter table book validate constraint book_supplier_id_fkey
    ERROR: insert or update on table "book" violates foreign key constraint "book_supplier_id_fkey"
```

The row that violates it is the one that MIG-Ace made itself for `- table: book, fill: all`. Between the phases the foreign key is not there, so nothing tells MIG-Ace that `supplier_id` must name a supplier. The message does not say that the row is a test row of its own.

What else I tried:

| Way | Result |
|---|---|
| the column and the key in one statement, `add column supplier_id bigint references supplier` | fails like 1 |
| without the row `fill: all` | fails: "book has no row with a value in every column" |
| `row: { supplier_id: any }` | fails: "the column supplier_id of book has no foreign key" |
| a supplier row with `as: shop` and `row: { supplier_id: shop.id }` | **proven** |

So there is one way, and no message leads to it.

**It comes back with every later change of the table.** 1.1.0 was proven in this way and released. The next line renames `book.author`; `mig make` writes its rows for `book`, again with `fill: all`, and `mig test` fails once more in the walk from 1.0.0. The message names the part of the released snippet `20260112-0901-book`, which nobody touched and nobody may touch, and not the new snippet whose row is the cause:

```text
  ✗ 20260112-0901-book, part book-add-book-supplier-id-fkey failed in the walk from the release 1.0.0
    ERROR: insert or update on table "book" violates foreign key constraint "book_supplier_id_fkey"
```

**At the second reference there is no way left but to give up rolling upgrades.** Later `book` gets `publisher_id references publisher`, in the same way. The new snippet has its named rows, and the proof fails in every walk from a release before 2.0.0:

```text
ha 1.3.0   finish: stopped                                  FAILED
  ✗ 20260525-0900-publisher, part book-add-book-publisher-id-fkey failed in the walk from the release 1.3.0
    ERROR: insert or update on table "book" violates foreign key constraint "book_publisher_id_fkey"
```

The row comes from `20260216-0900-written-by`, released in 2.0.0. A walk writes the rows of all later snippets with the columns of `schema/`, so this row gets a made-up `publisher_id`. What I tried:

| Way | Result |
|---|---|
| `publisher_id: null` in the row of the released snippet | fails: "The table book has no column publisher_id after the snippet ran" |
| a named `publisher` row in the released snippet | fails: "The table publisher does not exist after the snippet ran" |
| the full rows of `book` taken out of the released snippets | fails: "book has no row with a value in every column" |
| `mig ha-baseline 2.0.0` | **proven**, and no installation on 1.x can take this release in a rolling upgrade any more |

A database would have had no trouble: every real row has an empty `publisher_id`.

Every way leads through a price that the developer does not see: between `start` and `finish` the new version writes `supplier_id` without the protection of the key. A row with a wrong value then stops `finish` on a real database in the way it stopped the proof.

## How often

Every time; the proof has no chance in it.

## What I think the cause is

Two things:

- The rule `new-constraint` looks at the table and not at the columns. A foreign key, a check or a unique constraint whose columns the older release does not have, and which may be empty or have a default that passes, cannot be broken by a write of that release. It could stay in `start`, where it protects the new version from its first write on.
- The generated row takes any number for a column whose foreign key is of the phase `finish`. The key is known: it stands in `schema/` and in the snippet.

## The scenario as data

```json
{ "project": "examples/bookshop", "ha": true, "change": "book.supplier_id references a new table supplier", "then": ["mig make --batch --no-llm", "mig test", "phase: finish at the foreign key", "mig test"] }
```

**Tried again on 1be5f25, 2027-01-01:** corrected. Four releases in a row, a reference to a supplier, a plain column, a reference to a publisher, a reference of the book to itself, each as `mig make` wrote it: proven, with one to four walks. When the reference to the publisher becomes unique afterwards, the proof asks for what real data needs as well, a clean-up of the duplicates in `finish` before the constraint, and then it is proven.
