---
type: finding
date: 2027-01-01
commit: 1be5f25
spec: T10
severity: stops a developer
status: corrected
---

# A computed column loses the parentheses around its expression: `generated always as upper(name) stored`

## What I did

`@GeneratedColumn("upper(name)")` at a field of an entity. Hibernate writes `loud varchar(300) generated always as (upper(name)) stored` into `schema/`. Then `mig make` and `mig test`.

## What I expected, and why

A snippet that PostgreSQL reads. `schema/` has the statement in the right form.

## What I saw

`mig make` ends with 0 and writes

```sql
alter table customer add column loud character varying(300) generated always as upper((name)::text) stored
```

and `mig test` and `mig compile` refuse the file that MIG-Ace wrote a moment ago:

```text
migrations/20270101-0605-customer.migql.yaml:10:101: error: PostgreSQL cannot read the native SQL: syntax error at or near "upper"
```

Whoever knows PostgreSQL adds the two parentheses by hand, and then all is proven.

## How often

Always, in `add column` and in the `create table` of a new table, for each expression that PostgreSQL itself prints without parentheses:

| Expression | Result |
|---|---|
| `upper(name)`, `lower(name)`, `length(name)`, `coalesce(price, 0)`, `nullif(qty, 0)`, `greatest(price, qty)`, `case … end`, `cast(price as bigint)`, `price` | cannot be read |
| `price * qty`, `name \|\| '!'` | proven |

## What I think the cause is

`pg_get_expr` gives `(price * qty)` with parentheses and `upper((name)::text)` without, and its text goes into the statement as it is. The parentheses of `generated always as ( … )` belong to the statement, not to the expression. A second pair does no harm.

## The scenario as data

`tests/field/first-hour/year/field-generated-added/`, or

```sql
create table customer (id bigint primary key, name varchar(50) not null);
-- next release
create table customer (id bigint primary key, name varchar(50) not null, loud varchar(60) generated always as (upper(name)) stored);
```

**Tried again on 5031f46, 2027-01-01:** right. `mig make` writes the parentheses, and `mig test` is green without a change by hand, with the application stopped and rolling. Both applications of `field-generated-added` ran.
