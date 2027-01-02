---
layout: ../../layouts/Doc.astro
title: Generated snippets
description: How mig make writes snippets for you from the difference between the expected schema and your migrations.
lead: For most changes you do not write the migration. You change an entity class, run one command, and MIG-Ace writes the snippet.
audience: developer
---

## One command

```text
$ mig make
```

`mig make` runs the same comparison as the [proof loop](/docs/proof-loop/). It builds the schema your application expects, migrates an older release with your existing snippets, and compares the two. Then it writes snippets for every difference.

Because the expected schema comes from a real PostgreSQL database, `mig make` sees everything: the tables Hibernate generates from your entities and the indexes, constraints and views you wrote by hand in the [schema folder](/docs/desired-schema/).

## What is generated

| You changed | MIG-Ace writes |
|---|---|
| A new entity | `create table`, its keys, foreign keys and indexes |
| A new optional field | `alter table … add column` |
| A new mandatory field | Add the column, fill existing rows, then make it mandatory |
| A longer `length` | A statement that widens the column |
| `nullable = false` on an existing field | Fill empty rows, then the action `column-set-not-null` |
| A new `@ManyToOne` | The column, the action `constraint-add-foreign-key` and an index |
| A new index or constraint in the schema folder | `create index` or `add constraint`, with its name |
| A removed field | `alter table … drop column` |

`mig make` cannot see whether a table has rows, so it always assumes that it has. Where an [action](/docs/actions/) exists for a change, it writes the action and not the plain statement.

Every generated constraint and index gets a name, so later snippets can refer to it.

Every generated part gets a `doc` of one sentence that says what it changes, such as `Adds the column customer.phone.` What the statement does to the database, its lock and what a failure leaves behind, is not repeated in every part: the [migration script](/docs/running-migrations/#the-migration-script) adds that text for the administrator. If you want it in the snippet, to adapt it, run `mig make --doc full` or set [`make.doc: full`](/docs/configuration/) for the project or for yourself.

## It asks what it cannot know

Some changes need a decision. `mig make` asks in the terminal.

**A new mandatory column.** MIG-Ace always assumes that the table has rows, because production data is not visible at build time:

```text
$ mig make

  + column customer.loyalty_level varchar(10), mandatory

The new column is mandatory. Rows that already exist need a value.
Which value should they get? (an expression, or empty to decide later)
> 'BRONZE'
```

**A column that may have been renamed:**

```text
  - column customer.mail  varchar(255)
  + column customer.email varchar(255)

Is this a rename of customer.mail to customer.email? [y/N]
> y
```

Without the question, a rename would look like "drop one column and add another", and the e-mail addresses would be lost.

A column that goes and a column that comes in one table are asked about when their types are of one family: texts, whole numbers, numbers with a point, dates and times, or the same type. So a field that got another name and a longer type in one commit is still one column. A table that goes and a table that comes are asked about when their names are equal without underscores and capitals, or when most of their columns fit each other. That is what a naming strategy of Hibernate changes: `orderline` becomes `order_line`, and every row stays.

The rename comes first, and what else changed follows as parts of their own: the longer type, the mandatory rule, a new column of the renamed table. Without a terminal the rename is a `todo`, and the build does not pass until you have chosen.

One rename `mig make` cannot see: a field gets another name, and a new field takes the old name in the same release. The old column is still there under its name, so nothing goes and nothing is asked, and the values would stay under the name that now means something else. Write that rename by hand, or make the two changes in two releases.

**A test row that a check constraint refuses.** `mig make` tries every test row before it writes a file. Where a check refuses the generated value, it reads a value from the check: the first value of a list, a number at the bound of a range, a text of the needed length.

```yaml
testdata:
  - table: book
    fill: all
    row: { format: 'PAPER' }     # from: check (format in ('PAPER', 'EBOOK'))
```

A check that tells no value, such as `code = upper(code)`, is a question:

```text
A test row of book (fill: all) does not pass the check ck_book_code: (code = upper(code)).
Value for code in the test row (empty: stop):
> 'B-1'
```

Without a terminal there is nobody to ask. Then `mig make` stops, names the check, and writes no file: a `todo` cannot stand in a test row.

## When nobody can answer: TODO

In a script, in CI, or with `--batch`, there is no one to ask. MIG-Ace then writes the snippet with a `todo` and tells you.

```text
$ mig make --batch

Wrote migrations/20260302-0900-customer-loyalty.migql.yaml
  ! 1 TODO: part "fill-existing" needs a value for existing rows.
    The migration script cannot be built until every TODO is resolved.
```

```yaml
  - fill-existing:
      todo: Choose a value for existing customers
      do: update customer set loyalty_level = ?
```

A `todo` can never reach production by accident. `mig test` and `mig compile` both fail while one is left:

```text
$ mig compile
✗ 20260302-0900-customer-loyalty, part fill-existing
  TODO: Choose a value for existing customers
No migration script was written.
```

Replace the `?`, delete the `todo` line, and the build passes.

### A new sequence for rows that are there

A sequence that is new starts at its first number. Where it is to feed the key of a table that has rows already, the first row that the application saves would get a key that exists. That happens with ordinary changes of a Hibernate project: a sequence for each entity in place of one for all, another `sequenceName`, a key that was an identity.

So `mig make` writes a second part behind `create sequence`, for a sequence that a column has as its default or that is named after its table, `<table>_seq`:

```yaml
  - book-seq-start-behind-the-rows:
      native:
        postgresql: select setval('book_seq', max(id)::bigint) from book having max(id) >= 1
```

The next number is then the one behind the highest key, by the increment of the sequence, which is what an application that takes its numbers in blocks needs. A table without rows, and one whose keys are all below the first number of the sequence, such as a single row with the key 0, leave the sequence as it is. A sequence that only got another name is renamed and keeps its position.

### Every kind of `todo`

A value for existing rows is one kind. `mig make` writes these, each when it could not ask you:

| The `todo` starts with | What `mig make` met | What to do |
|---|---|---|
| `Choose a value for the rows of …` | A new mandatory column without a default, in a table that has rows. | Replace the `?` in the `update` with the value for the rows that exist, and delete the `todo` line. Where the column is part of a unique constraint or a unique index, the `todo` names it: empty values are never equal, so two rows that differ only in this column could both exist while it was empty, and one value for all of them makes them equal. The proof has no such rows. Choose values that differ, or remove such rows in a part before. |
| `Say which key takes its numbers from …` | A new sequence, in a database that has tables, and no table says that it takes its numbers there: neither a default of a column nor the name `<table>_seq`. | Write the column and the table in place of each `?` in `select setval('…', max(?)::bigint) from ? having max(?) >= 1`, so that the sequence starts behind the keys that the rows have. Delete the part if no table with rows takes its numbers there. Then delete the `todo` line. |
| `Decide whether the sequence …` | One sequence is gone and another one with the same properties is new: a rename, or a drop and a create. A new sequence starts at its first number, also for a table that has rows. | Keep the part if it is the same sequence under a new name: it keeps the number that it has reached. If it is not, replace the part with a `create sequence` and a `drop sequence`, and delete the `todo` line. |
| `Decide whether the table …` | One table is gone and another one is new, and their names or most of their columns fit: a rename, or a drop and a create. | Keep the part if it is a rename. If it is not, replace the part with a `create table` and a `drop table`, and delete the `todo` line. |
| `Decide whether …` | One column of a table is gone and another one with a type of the same family is new: a rename, or a drop and an add. | Keep the `column-rename` if it is a rename. If it is not, write `add column` and `drop column` in its place, and delete the `todo` line. |
| `Decide whether the …` | A table, a column or another object with data is no longer in `schema/`, and nobody confirmed that its data may go. | Keep the statement and delete the `todo` line if the data may go. If it may not, delete the part and put the object back into `schema/`. |
| `Say in which time zone the times of …` | A column changes between a time without a zone, `timestamp`, and a time with one, `timestamptz`. PostgreSQL would convert with the time zone of the session. | Write the zone in which the application wrote the times in place of the `?` in `using <column> at time zone '?'`, such as `Europe/Berlin`, and delete the `todo` line. |
| `Confirm the new type of …` | A column got a type to which PostgreSQL does not convert every value on its own. | Delete the `todo` line if every value converts, or write the conversion behind the type first: `alter table customer alter column mail type integer using length(mail)`. An expression that MigQL does not have makes the part a `native` one. |
| `PostgreSQL cannot change in place how …` | The expression of a computed column changed. | Write the statements in place of the `?`: remove the column and add it again with the new expression, and delete the `todo` line. |
| `Change the type of the domain …` | A domain got another type while columns use it. | Write the native statements in place of the `?`: a new domain, the columns moved to it, the old one dropped; then delete the `todo` line. |
| `Change the labels of …` | The labels of an enum changed in another way than by new labels at the end. | Write the native statements in place of the `?`: a new enum, the columns converted to it, the old one dropped; then delete the `todo` line. |
| `Write this part by hand …` | A table is a partition, or partitioned, in `schema/` or in the database, and not in the other: a new partition for the new year, one that goes, a table that becomes partitioned. MIG-Ace knows that a table is a partition, and not of which table or for which rows. | Write the statement as native SQL in place of the one that is there, such as `create table … partition of … for values …`, and delete the `todo` line. |
| `Say whether …` | The type of a column changes from or to `oid`. Such a column holds the number of a large object where Hibernate wrote a field with `@Lob`, and a plain change of the type would keep the number and lose the content. The part is native SQL that reads the content with `lo_get`, or writes a large object with `lo_from_bytea`. | Delete the `todo` line if the column holds large objects. If it holds plain numbers, take the `using` away and delete the line. |
| `Copy the links first if they stay …` | A column that refers to another table goes, and a new table of the same `mig make` refers to both tables: one reference becomes many, as when a book gets several authors. The names of the columns do not matter. | If the links stay, write a part before this one that copies them; the `todo` proposes its statement. Then delete the `todo` line. If nothing is to copy, delete the line alone. See [Moving columns to another table](/docs/moving-columns/). |
| `Choose which link stays if the links move …` | A table that refers to two tables goes, and one of the two gets a column that refers to the other: many references become one. A row can keep only one of its links. | Write a part before this one that copies the link you choose; the `todo` proposes a statement that takes the smallest. Then delete the `todo` line. If nothing is to copy, delete the line alone. |
| `Copy the rows first if their values move …` | A table loses columns, or goes, and another table of the same `mig make` gets columns of the same names and types: perhaps the values move. | If they move, write a part before this one that copies them; the `todo` proposes its statement. Then delete the `todo` line. If nothing moves, delete the line alone. See [Moving columns to another table](/docs/moving-columns/). |
| `write the parts` | A snippet for which `mig make` found no part to write. | Write the parts of the snippet by hand, or delete the file if nothing is to do. |

## One snippet or several

A single change to your entities can touch several tables. Without further settings, MIG-Ace writes one snippet per table and tells you about the alternative:

```text
$ mig make

Wrote 2 snippets, one per table:
  migrations/20260518-1000-order-status.migql.yaml
  migrations/20260518-1001-orders.migql.yaml

Tip: "mig make --single-snippet" writes all changes into one snippet.
```

The snippets are ordered by what they need: the snippet of a new table comes before the snippet of a table that points to it. Tables that point to each other, directly or in a ring over other tables, go into one snippet, also when a later change touches them together. When such tables are removed, their foreign keys go first.

You can also give the name yourself. Then everything goes into that one snippet:

```text
$ mig make order-status
```

## Let an LLM do the naming

Grouping changes and finding good names is a task for a language model. If you configure one, `mig make` uses it for three things:

- It decides how many snippets a change deserves.
- It names each snippet and writes its `doc` line.
- It names the parts and writes their descriptions for the administrators who run the script on production: what the part changes, which lock it takes and for how long, whether data is at risk, and what to look at when it fails.

```text
$ mig make

Wrote 1 snippet:
  migrations/20260518-1000-order-status.migql.yaml
    "The order status moves from free text into the table order_status"
    + create-status-table
    + add-status-id
    ~ fill-status-id
    ~ status-mandatory
    + status-fk
```

Compare the part names. Without an LLM:

```yaml
  - orders-add-column-status-id:
  - orders-add-fk-orders-status:
```

With an LLM:

```yaml
  - add-status-id:
  - status-fk:
```

The LLM never writes a statement. The statements come from the comparison, so they are the same with and without it.

```yaml
# migace.yaml
llm:
  endpoint: https://llm.example.internal/v1   # any OpenAI-compatible endpoint
  model: your-model
```

The key does not belong into the project file. Each developer sets it in the user file or in the variable `MIGACE_LLM_API_KEY`. See [Configuration](/docs/configuration/).

- **Your endpoint.** You can use a model your company hosts.
- **Only the schema and facts about the parts are sent.** The schema is sent as text: tables, columns, keys, checks and comments, as much as `llm.context-length` allows. For each part: the kind of change, such as `add column`, its table, the names of its objects, the parts it comes after, and the text of MIG-Ace on what PostgreSQL does for it. Never a statement, a row of a database, or a value that you typed in an answer.
- **A wrong answer costs nothing.** If a part is missing, a name is not a slug, or the answer cannot be read, `mig make` warns and writes the snippets with plain names. A description that is empty or too long is replaced by the one of MIG-Ace.
- **Optional.** Without the setting, MIG-Ace uses plain names and one snippet per table.
- **Names are chosen once.** After a snippet is written, nothing renames it.

## Realistic test data from the LLM

A generated snippet has [test data](/docs/test-data/) entries for every table whose shape it changes. Without an LLM they have no values, and the proof fills every column with a plain value such as `namenamename`. With an LLM, `mig make` asks one more question for each snippet, and the entries get values that a reviewer can read:

```yaml
testdata:
  - table: order_status
    fill: all
    row: { code: 'RETURNED', label: 'Returned to the shop' }
  - table: orders
    fill: required
    row: { status: 'OPEN', created_at: '2026-05-21 09:03:00', total_cents: 990 }
```

- **MIG-Ace keeps the structure.** The tables, `fill` and the order of the entries are the same with and without an LLM. The LLM gives values for plain columns only. Keys, foreign keys and computed columns stay with the proof.
- **Every row is tried first.** Before the files are written, `mig make` inserts each row into a database with your schema. A row that PostgreSQL refuses, for example because of a check, loses its values, and `mig make` warns.
- **The report counts.** `Test data: values of the LLM in 3 of 4 rows, 9 of 11 values.`
- **Not while a `todo` is left.** Values cannot be tried before the snippets compile. Answer the questions of `mig make` in the terminal, and the LLM is asked.

## A generated snippet is a draft

`mig make` gives you the structure. You add what only you know:

- [Data parts](/docs/data-migrations/) that go beyond a single value, such as converting old values.
- [Test data](/docs/test-data/) for the cases that matter to you: the old values that a data part converts, the row that once broke production.
- [Conditions](/docs/conditions/), in the rare cases where they are needed.

Then `mig test` proves the result. A generated snippet goes through exactly the same proof as a hand-written one.

## When there is nothing to generate

For a change that touches only data, there is no difference in the schema. Create an empty snippet and write the parts yourself:

```text
$ mig make fix-order-totals --empty
```
