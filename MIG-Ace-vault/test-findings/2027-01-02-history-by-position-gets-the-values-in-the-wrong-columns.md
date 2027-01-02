---
type: finding
date: 2027-01-02
commit: e9a7e0e (product as of bcb7ebe)
spec: T10 (an idea of my own), T14
severity: loses or damages data
status: in a spec
---

# A history trigger with `select old.*` writes into the wrong columns after an upgrade, and the proof says nothing

## What I did

A release adds the language of a book, and a history of every change, with the usual trigger:

```sql
-- schema/ of 1.0.0:  book (id, author, title)
create table book (id bigint primary key, author varchar(40), language varchar(40), title varchar(40));
create table book_history (id bigint, author varchar(40), language varchar(40), title varchar(40));
create function keep_book() returns trigger language plpgsql as $$
  begin insert into book_history select old.*; return new; end $$;
create trigger keep_book after update on book for each row execute function keep_book();
```

`language` stands in the middle, since Hibernate writes the columns of a table in the order of the alphabet. `mig make`, `mig test`, and the upgrade on PostgreSQL 18, with and without rolling upgrades. Then the language is set to `en`, and after it the title is changed.

## What I saw

`mig test` is green and names nothing of it. (With rolling upgrades there is the general warning that the trigger is not on the list `ha.triggers.allowed`.)

| | The history of the book "Engines" by Ada, in English |
|---|---|
| a new installation | author Ada, language en, title Engines |
| **an upgraded one** | author Ada, **language Engines, title en** |

PostgreSQL adds a column at the end, so `book` is (id, author, title, language) after the upgrade, and `book_history`, which is new, is (id, author, language, title). `old.*` goes by position. Every change of a book writes such a row.

Where the types differ, `pages integer` in place of `language`, the application cannot change a book any more, also behind a green proof:

```text
ERROR:  column "pages" is of type integer but expression is of type character varying
```

Right in both: the column comes into both tables in the same release, so that both have it at the end.

## What I expected, and why

MIG-Ace knows that the order is another one, and leaves it out of the comparison on purpose. That is right, since no upgrade can change it. But "Proven" then says that an upgraded database behaves as a new one, and here it does not. A note would do: "the columns of `book` stand in another order than in a new installation, and `keep_book` in `schema/` writes `old.*`", with the repair: name the columns. At least for a function or trigger of `schema/` that holds `old.*`, `new.*` or `insert into <table> select` or `values` without a list of columns.

The known half of this is [a view with `select *`](2027-01-02-view-with-select-star-does-not-get-the-new-column.md), where the proof is red.

## How often

Every time, for each row that the trigger writes.

## The way out

The function names its columns: `insert into book_history (id, author, language, title) values (old.id, …)`. One has to know it before; afterwards the rows of the history are to be repaired by hand.

## The scenario as data

`MIG= RUNNER= node tests/field/values/history-by-position.mjs`. Its cases with a renamed column are right: with rolling upgrades the proof is red ("INSERT has more expressions than target columns"), since the table has one column more between the phases.
