---
type: finding
date: 2027-01-01
commit: 1be5f25
spec: T10
severity: loses or damages data
status: in a spec
---

# An entity moves to another schema: `mig make` drops the table with its rows, writes nothing for the new one, and all is proven

## What I did

`@Table(name = "customer")` becomes `@Table(name = "customer", schema = "crm")`. Hibernate then writes into `schema/`:

```sql
create schema crm;
create table crm.customer (id bigint not null, name varchar(255) not null, primary key (id));
```

`mig make`, `mig test`, `mig release 1.1.0`, the upgrade of a database with 600 customers on PostgreSQL 18, and the application of 1.1.0.

## What I expected, and why

A refusal, or at least a word. `running-migrations.md` says "A run works in one schema", so a table in another one is beyond MIG-Ace. But `schema/` is what MIG-Ace reads as the whole truth, and `desired-schema.md` promises that what the proof does not compare is named, "one line for every kind". A table is the last thing I expected to be passed over.

## What I saw

The whole snippet:

```yaml
parts:
  - customer-drop-table:
      doc: Removes the table customer and its rows.
      do: drop table customer
```

`mig make` says "drops data" and "Removed without confirmation: table customer", and then "the new snippets reach schema/". There is no `todo`, though it writes one where a table of another name takes the place of an old one. `mig test`: "Proven with 1 baseline", exit 0. `mig release` writes the release. The upgrade ends well, the 600 customers are gone, there is no `crm`, and the new application does not start:

```text
Schema validation: missing table [crm.customer]
```

The loss is not quite silent: "Removed without confirmation" is there to be read. But that line looks the same for a table that really goes, and the person here did not take a table away.

With rolling upgrades the walk fails at the drop, and its advice, `phase: finish`, leads to the same loss one step later.

The milder form: a new table in another schema, `create table crm.visit (…)`, beside the others. `mig make`: "Nothing to generate: the snippets reach schema/". `mig test`: "Proven". The table never comes.

## How often

Always.

## What I think the cause is

The schema that is built from `schema/` is read in one schema, `public`, and nobody asks whether the files made something outside it. One look at the other schemas after the build would do: if there is a table, a view, a sequence, a type or a function in them that no extension brought, `mig make`, `mig compile` and `mig test` should stop and name it.

## The scenario as data

`tests/field/first-hour/year/entity-moved-schema/`.
