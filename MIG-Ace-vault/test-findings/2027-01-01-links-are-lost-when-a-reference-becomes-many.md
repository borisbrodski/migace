---
type: finding
date: 2027-01-01
commit: c956427
spec: T10
severity: loses or damages data
status: in a spec
---

# A `@ManyToOne` becomes a `@ManyToMany`: every link is lost, without a `todo`

## What I did

A book has one author, and from the next release on several. `@ManyToOne Author author` becomes `@ManyToMany Set<Author> authors`. Hibernate writes `book_author (book_id, authors_id)` and takes `author_id` from `book`. `mig make --batch`, `mig test`, the release, the upgrade of a database with 600 books on PostgreSQL 18, the application of the new release.

Two more of this kind: back from many to one, and a `@OneToOne` that is turned round, from `book.author_id` to `author.book_id`.

## What I expected, and why

A `todo`, as for a column of the same name that moves to another table. `mig make` writes "Copy the rows first if their values move" there.

## What I saw

Five parts, no `todo`, "Proven with 1 baseline". The only sign is "Removed without confirmation: column book.author_id". After the upgrade:

```text
Book.authors, written by the old version: 415 times, such as "#2" is read as "[]"
```

No book has an author any more.

## How often

Always, with the names that Hibernate gives. What decides is the name of the column alone:

| Old | New | `mig make` |
|---|---|---|
| `book.author_id` | `book_author (book_id, authors_id)`, as Hibernate writes it for a field `authors` | **nothing** |
| `book.author_id` | `book_author (book_id, author_id)` | `todo`: copy, with `insert into book_author (book_id, author_id) select id, author_id from book` |
| `book_author (book_id, authors_id)` | `book.author_id` | **nothing** |
| `book.author_id`, unique | `author.book_id`, unique: the same link from the other side | **nothing** |

The statement of the second row stops at the first book without an author; it needs `where author_id is not null`.

## What I think the cause is

A move is recognised by equal names and types. Here the foreign keys say it better than the names: `book.author_id` refers to `author`, it goes, and in the same `mig make` a table comes that refers to both `book` and `author`. That is a link that moves, whatever the columns are called, and the statement can be written from the two keys alone.

## The scenario as data

`tests/field/first-hour/year/ref-many-to-one-to-many/`, `ref-turned-round/`, or

```sql
create table author (id bigint primary key, name varchar(50) not null);
create table book (id bigint primary key, title varchar(50) not null, author_id bigint references author);
-- next release: book without author_id, and
create table book_author (book_id bigint not null references book, authors_id bigint not null references author, primary key (book_id, authors_id));
```

**More to it, on a3dfa99, 2027-01-01: who notices it and writes the right copy is refused.** `mig make` writes two snippets here, one that creates `book_author` and one that takes `book.author_id` away. The copy belongs into the second one, before the drop:

```yaml
  - copy-authors:
      do: insert into book_author (book_id, authors_id) select id, author_id from book where author_id is not null
```

`mig test` then stops: `duplicate key value violates unique constraint "book_author_pkey"`. The test rows that `mig make` wrote for the first snippet are a book with its author and a row of `book_author` for the same two, so the row is there before the copy comes. Nothing says so, and the copy is right: with `on conflict do nothing` it is proven, and all links are there after the upgrade. A subclass that gets a table of its own (`entity-table-per-class-to-joined`) fails in the same way.

It is a question of the names only. With `book_author (book_id, author_id)`, a column of the same name as in `book`, `mig make` writes one snippet with a `todo` that even holds the copy, and that copy is proven as it stands. Hibernate names the column after the field, `authors_id`. So the way that is there for the equal name would be right here, too: one snippet, and the question.
