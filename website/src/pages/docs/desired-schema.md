---
layout: ../../layouts/Doc.astro
title: The desired schema
description: The schema folder, what MIG-Ace compares, and the fingerprint.
lead: The desired schema is what your database should look like. You describe it with ordinary SQL files, and Hibernate writes one of them for you.
audience: developer
---

## The schema folder

```text
schema/
  101-generated.sql     tables, keys and sequences, written by Hibernate
  102-indexes.sql       extra indexes, written by hand
  103-search.sql        PostgreSQL-specific objects, written by hand
  110-views.sql         views
  120-functions.sql     functions and triggers
```

MIG-Ace runs these files in name order on an empty database. The result is the desired schema.

It makes no difference whether a file was generated or written by hand. What counts is the database that results.

A project for one database has this one folder. A project that supports several databases has one folder per database below `schema/`, because Hibernate writes different table definitions for each, and a function for one database does not run on another.

## Getting the DDL from your entities

The file `101-generated.sql` comes from Hibernate. Schema generation is a standard feature of Jakarta Persistence, switched on with two properties:

```text
jakarta.persistence.schema-generation.scripts.action=create
jakarta.persistence.schema-generation.scripts.create-target=schema/101-generated.sql
```

Run it as part of your build, with the same Hibernate version and the same settings your application uses in production. Then the file always matches your entity classes.

## Why Hibernate alone is not enough

Hibernate creates tables, columns, keys and simple constraints. A real application needs more: an index for a slow query, an index on an expression, a view for a report, a trigger.

```sql
-- schema/102-indexes.sql
create index ix_orders_customer on orders (customer_id);
```

```sql
-- schema/103-search.sql
create index ix_book_title_lower on book (lower(title));
```

Because MIG-Ace reads the schema from a real PostgreSQL database, everything PostgreSQL can do is allowed in these files.

## What is compared

MIG-Ace reads both databases into a model and compares the models. It does not compare SQL text.

| Compared | Not compared |
|---|---|
| Tables and columns | Order of columns in a table |
| Column types, mandatory or optional, default values | Tablespaces and storage settings |
| Primary keys, foreign keys, unique and check constraints | Owners and permissions |
| Indexes, including their type and columns | |
| Sequences | The current value of a sequence |
| Views, functions and triggers | |
| Materialized views: their columns, query and indexes | The rows of a materialized view |
| Enums and domains | |
| Comments on tables and columns | |

The right-hand column lists things an administrator may tune in production. Changing them does not make the schema "wrong".

Some kinds of objects are not in the model yet: composite, range and base types, foreign tables, collations, operators with their classes and families, text search configurations and dictionaries, conversions, aggregates and window functions. They are not compared, so the proof cannot see a difference in them. `mig compile` and `mig test` say so, one line for every kind:

```text
not compared: composite type address_type
```

## Names of constraints and indexes

Give every constraint and index a name. MIG-Ace reports an unnamed one in a snippet and suggests a name.

```yaml
  - fk-book:
      constraint-add-foreign-key: { name: fk_review_book, table: review, columns: book_id, references: book }
```

If two objects have the same definition and different names, MIG-Ace reports that as a naming difference, separately from real differences.

## Views, functions and triggers

These objects hold no data. They are replaced as a whole, never altered step by step. So you only keep their current definition in the schema folder, and you write no snippets for them.

```sql
-- schema/110-views.sql
create view v_order_totals as
  select o.customer_id, count(*) as orders, sum(o.total_cents) as total_cents
  from orders o
  group by o.customer_id;
```

Every migration run replaces the ones that changed. [Views, functions and triggers](/docs/views-functions-triggers/) explains the details.

## A change is never silent

MIG-Ace keeps a readable snapshot of the desired schema in your repository. When a schema file changes, the snapshot must change with it, or the build fails.

```text
$ mig test
schema      schema/102-indexes.sql changed, the snapshot is out of date
  + index ix_orders_created_at on orders (created_at)
  Run "mig make" to update the snapshot and create a snippet.
```

This applies to the generated file and to hand-written files alike. In a code review you see the change to the schema in plain words.

## The fingerprint

The fingerprint is the digest of the migration script: `s1:` and the SHA-256 digest of the file, without the one line that carries the fingerprint. A database on which this script ran without a failure is in the state that your application expects.

- `mig compile` computes it, prints it, writes it into the script, and writes it into a small JSON file next to the script for your application.
- The [proof loop](/docs/proof-loop/) shows, in the same build, that the script produces exactly the schema of `schema/`.
- A migration run without a failure records the fingerprint in the database.
- The application checks it at start-up. See [Running migrations](/docs/running-migrations/).

Nothing is computed on the production server, and nothing depends on its version of PostgreSQL. The fingerprint changes when a snippet, a file of `schema/` or a `doc` changes, because each of them changes the script. It also changes when a new version of MIG-Ace writes the script differently; the release notes of MIG-Ace say when that happens.

## Objects your administrators add

A database administrator at one store may add an index to speed up a local report. That does not stop the application, and you do not have to declare it.

MIG-Ace changes what your snippets name, and it replaces or removes only the views, functions and triggers that it installed itself. An extra index or view of an administrator is left alone.

One case needs care: if a snippet changes or drops a column that an administrator's own view uses, PostgreSQL forces that view to go. The run reports it by name, so that the administrator can create it again.
