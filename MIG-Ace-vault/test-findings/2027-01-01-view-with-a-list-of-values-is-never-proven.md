---
type: finding
date: 2027-01-01
commit: 1be5f25
spec: T11
severity: stops a developer
status: in a spec
---

# A view with `status in ('OPEN', 'PAID')` on a `varchar` column: the first baseline of the project cannot be proven, and nothing helps

## What I did

I retried [[2026-12-31-dump-rewrites-in-list-and-the-proof-sees-a-difference]], which is corrected for a check and for the condition of an index. That finding named a view too. So a new project, with nothing in it but:

```sql
create table shelf (id bigint primary key, place varchar(10));
create view v as select id from shelf where place in ('HALL','CELLAR');
```

```sh
mig baseline 1.0.0
mig test
mig make --batch
```

## What I expected, and why

"Proven". The baseline is the schema of a minute ago.

## What I saw

```text
  ✗ A and B differ
    expected: schema/; actual: baseline 1.0.0 after the migration
    different   view v: definition: expected
        |  WHERE place::text = ANY (ARRAY['HALL'::character varying, 'CELLAR'::character varying]::text[]);
      actual
        |  WHERE place::text = ANY (ARRAY['HALL'::character varying::text, 'CELLAR'::character varying::text]);
Not proven: 1 of 1 baseline failed.

$ mig make --batch
Nothing to generate: the snippets reach schema/.
```

One command says that the two differ, the other that they do not, and the developer has nothing to change. It is the first hour of a project, and a view that chooses rows by their status is one of the most ordinary views there are.

## How often

Every time, each in a project of its own, without any snippet:

| Object with a list over a `varchar` column | `mig test` after `mig baseline` | `mig make` |
|---|---|---|
| a view, `in` or `not in`, also inside `case` | not proven | nothing to generate |
| a trigger with `when (new.place in ('A','B'))` | not proven | nothing to generate |
| a computed column, `case when place in ('A','B') …` | not proven | a `todo` to drop the column and add it again |
| an index on the expression `(place in ('A','B'))` | not proven | a snippet that builds the index again |
| a check, a condition of an index, a default, a function with an SQL body | proven | nothing to generate |

Lists over `text` and numbers are fine, and `place = 'HALL'`. The way out that I found: `place::text in ('HALL','CELLAR')` in `schema/`.

A moved baseline, `mig baseline 1.1.0 --release 1.1.0`, meets it in the same way, later in the life of a project.

## What I think the cause is

That of the older finding: PostgreSQL prints such a list in one form, and reads its own text back into another, which then stays. Checks and conditions of indexes are compared in the form that stays. Views, triggers, computed columns and expressions of an index are not.

A customer who moves to a new server with `pg_dump` has the second form, so a check of the schema on a customer's database would meet it as well.

## The scenario as data

The two statements above.
