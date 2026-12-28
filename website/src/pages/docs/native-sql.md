---
layout: ../../layouts/Doc.astro
title: Native SQL
description: Using PostgreSQL-specific SQL in a snippet when the statement language is not enough.
lead: The statement language covers everyday changes. For everything else you can write PostgreSQL's own SQL in a native part.
audience: developer
---

## When to use it

Use `native` when you need a feature that only PostgreSQL has, or a statement the [statement language](/docs/statements/) leaves out:

- special index types,
- an index on an expression,
- an `update` that joins several tables,
- PL/pgSQL blocks.

Extensions are not created by a snippet. An extension belongs to the whole database, while a migration works in one schema. An administrator creates it before the first run; the [schema folder](/docs/desired-schema/) names it, and a run stops before it changes anything when it is missing.

## Example: find a title whatever its case

Release 1.2.0 lets customers find a book by its title without caring about upper and lower case. The search compares `lower(title)`, and an index on that expression makes it fast. Most SQL databases know such an index, but the statement language indexes columns only.

```yaml
# migrations/20260608-1500-book-title-search.migql.yaml
migration: 20260608-1500-book-title-search
uid: 01JG3N7V4C8Q1S6W9Y2A5E0H3K
doc: Find a book by its title, whatever the case of its letters

parts:
  - title-lower-index:
      native:
        postgresql: create index ix_book_title_lower on book (lower(title))
```

The text under `postgresql:` is sent to the database as it is.

## Native parts are still proven

MIG-Ace does not need to understand a native statement. It looks at what the statement did.

- The [proof loop](/docs/proof-loop/) runs the native part on a real PostgreSQL and compares the result with the expected schema. The index above must also exist in the [schema folder](/docs/desired-schema/), or the comparison fails.
- The ledger records the part like any other.
- The other keys work as usual: `when`, `verify-before`, `verify-after`.

## The functions a native part may call

A native part may call the functions that come with PostgreSQL: `upper`, `trim`, `coalesce`, `count` and all the others. It may not call a function of your own project, a function of another schema such as `util.normalize(…)`, or one that an administrator created. The build reads every native statement with PostgreSQL's own parser, also the code of a `do` block, and refuses such a call:

```text
migrations/20260608-1500-book-title-search.migql.yaml, part "title-lower-index": calls the function normalize_title, which PostgreSQL 15 does not have. A part may call only the functions that come with PostgreSQL 15.
```

Your own functions are brought up to date after all snippets, so a part would meet whatever version the database happens to have. See [Views, functions and triggers](/docs/views-functions-triggers/#snippets-do-not-use-them).

- Which functions come with PostgreSQL depends on the version. The build uses the lowest version your project runs on, the setting [`postgresql.version`](/docs/configuration/), so a function that is new in PostgreSQL 18 is refused for a project that still runs on 15, 16 or 17. MIG-Ace has the list of the functions of each version from 15 to 18, taken from the packages of the PostgreSQL project.
- `execute` in a `do` block runs a text. The build accepts it only for a single text in quotes, which it reads like any statement. A text that is put together while the block runs cannot be checked and is refused.
- A function that runs without being named is not a call of the part: a trigger, the default of a column, a check constraint. A native `insert` into a table with a trigger is fine.

## What a native part may not change

Views, functions, procedures and triggers live in `schema/`, and every run brings them up to date after the snippets. A native part therefore may not create, replace, change, rename, drop or comment on one of them, nor grant rights on a function. This holds for the objects of `schema/` and for any other, also in a `do` block. The build refuses such a statement and names the object:

```text
migrations/20260612-0900-book-stock.migql.yaml, part "stock-view": creates the view v_book_stock. Views, functions, procedures and triggers belong in schema/: a run brings them up to date after the snippets.
```

- A part may switch a trigger off and on again: `alter table book disable trigger …` and `enable trigger …`, for example around a large update.
- `cascade` is refused in a `drop` and in `alter table … drop column`. It drops the views and triggers that depend on the object without naming them. Without `cascade`, a run drops the views of `schema/` that stand in the way of a change and creates them again.
- Materialized views are not brought up to date by a run. A native part creates, refreshes, changes and drops them.

## A backslash in a text

PostgreSQL can read a backslash in an ordinary text in two ways. The standard of SQL takes it for a backslash: `'C:\new'` is six characters. PostgreSQL before 9.1 took it for the start of an escape, and a database can still be set to that with `standard_conforming_strings = off`: there `'C:\new'` is `C:`, a line break and `ew`. An application that grew up with the old way may run on such a database to this day.

A migration must not mean two things. So MIG-Ace does not ask the database: **your project says how its native SQL is read**, and every run reads it that way, in the [proof loop](/docs/proof-loop/), in the editor and on every database of every installation. What `mig test` proved is what runs.

```yaml
# migace.yaml
postgresql:
  native-sql:
    standard-conforming-strings: off   # the default is on, the standard
```

- The setting is for native parts alone. A `do` statement and everything that MIG-Ace itself sends are always read the standard way.
- A run switches the reading for its own session, and for a native part only while that part runs. No session of your application is touched, so a rolling upgrade is not disturbed.
- With `on`, a backslash in an ordinary text is the standard, and nothing is said about it.
- With `off`, `mig compile` and the editor warn at every ordinary text of native SQL that has a backslash:

```text
migrations/20261201-0900-book-title-trim.migql.yaml:6:5: warning: the text '\\s+$' has a backslash, which the native SQL of this project reads as an escape: postgresql.native-sql.standard-conforming-strings is off. Written with an E before it, with every backslash as the old way reads it, a text means the same with both values; when every such text is written so, the project can leave the setting alone. See https://migace.openbrod.org/docs/native-sql#a-backslash-in-a-text
```

The way out of the setting is the text with `E` before it. `E'\\s+$'` is read the same with both values, in every database and by every tool: the pattern `\s+$`. When every text with a backslash is written so, take the setting out of `migace.yaml`.

One thing the build cannot do: its reader of SQL knows the standard way alone. A text that only the old way can read, such as `'it\'s'` with a quote behind a backslash, stops `mig compile` with the message of PostgreSQL. Write it as `E'it\'s'` or as `'it''s'`.

**A pattern that found nothing.** The mistake that this guards against is quiet. A part trims the titles of the books with `regexp_replace(title, '\\s+$', '')`. Its author tried it on a database that reads the old way, where the two backslashes are one, and the pattern means "blanks at the end". Read the standard way they stay two, and the pattern means "a backslash and the letter s at the end". It finds no title, fails nowhere, and the next part, a check that no title ends with a blank, fails on the installations that have such a title. In the proof loop the same happens once a row of the [test data](/docs/test-data/) has such a title. [You shipped a mistake](/docs/shipped-a-mistake/) shows how such a release is repaired.

## What you give up

For a native part MIG-Ace cannot do what it does for a `do` statement:

- It cannot check the statement while you type. Mistakes show up when the proof loop runs it.
- It cannot tell which rows a native data statement changed. After such a part, the [test data](/docs/test-data/) of all tables is checked, not only of one.
- The part works on PostgreSQL only.

So use `do` where you can and `native` where you must.

## Moving a statement to native

If you write SQL in a `do` key that the statement language does not know, MIG-Ace says so:

```text
migrations/20260608-1500-book-title-search.migql.yaml:7
  "lower(title)" is an expression. An index of the statement language names columns only.
  Move this statement to a native part.
```

In the editor, a quick fix does the move for you.

## Supported databases in one place

`migace.yaml` lists the databases your project supports.

```yaml
# migace.yaml
dialects:
  - postgresql
```

This site covers PostgreSQL. When a project supports more than one database, every native part must provide a variant for each of them, and MIG-Ace reports a missing one.
