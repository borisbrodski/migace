---
type: finding
date: 2026-12-31
commit: 142fc49 (product as of 5874435)
spec: T9
severity: breaks an upgrade
status: in a spec
---

# A table of another schema is not seen, and everything says "Proven"

## What I did

A project of two entities, one of them in a schema of its own, as many projects have it for their history or for a second module:

```java
@Entity @Table(name = "book") class Book { … }
@Entity @Table(name = "change", schema = "audit") class Change { @Id … Long id; @Column(nullable = false) String what; }
```

Hibernate writes the schema file, with the standard setting `jakarta.persistence.create-database-schemas=true`:

```sql
create schema audit;
create table book ( … );
create table audit.change ( … );
```

Release 1.0.0. Then `Change` gets a new column, `String author`, Hibernate writes the file again, and I follow the pages: `mig make`, `mig test`, `mig release 1.1.0`, the upgrade with the runner, the start of the application with `ddl-auto=validate`.

## What I expected, and why

That MIG-Ace works in one schema is decided and right. I expected a word that `audit.change` is outside of it. `desired-schema.md`: "They are not compared, so the proof cannot see a difference in them. `mig compile` and `mig test` say so, one line for every kind". And a view in another schema is refused with a good message: "the view audit.v names a schema. A run puts its objects into the schema of the migration; write the name without it."

## What I saw

Not one command says anything:

```text
$ mig baseline 1.0.0      wrote baselines/1.0.0/1.0.0.sql
                            1 table, 1 row: book
$ mig make                Nothing to generate: the snippets reach schema/.
$ mig test                1.0.0      compared: A = B                 ok
                          install    compared: A = installed         ok
                          Proven with 1 baseline.
$ mig release 1.1.0       no new or changed snippet
$ migace-runner migrate   ends with code 0
```

The database has the fingerprint of the new release, so the start check passes. Then:

```text
SchemaManagementException: Schema validation: missing column [author] in table [audit.change]
```

Where every entity is in such a schema, `mig baseline` writes "0 tables, 0 rows", and an empty project is proven.

An install is worse than an upgrade in one way and better in another: it does create `audit.change`, so a new installation works, and only the customers that exist break.

## How often

Every time, on the PostgreSQL in memory, and with the runner on 18. Silent too: an index in another schema. Without the setting that creates schemas, and with `hibernate.default_schema`, the first command stops at `schema "shop" does not exist` (the name of the schema in my play). That is better, but it does not say that MIG-Ace wants names without a schema, and no page that I found says it to a developer with Hibernate.

## What I think the cause is

The reader reads the schema of the migration alone, and nothing asks whether the statements of `schema/` made something elsewhere. After `schema/` was built in the empty database in memory, every schema but the one of the migration should be as empty as before: one query of the catalog would find it.

## The scenario as data

`tests/field/first-hour/first-hour.mjs TwoSchemas OwnSchema DefaultSchema`; the smallest: `schema/101.sql` with `create schema audit; create table audit.change (id bigint not null, primary key (id));`, then `mig baseline 1.0.0`, one more column, `mig test`.
