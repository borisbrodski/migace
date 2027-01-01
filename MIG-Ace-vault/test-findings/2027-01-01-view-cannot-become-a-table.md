---
type: finding
date: 2027-01-01
commit: a3dfa99
spec: T10
severity: stops a developer
status: corrected
---

# A view cannot become a table of the same name, not in one release and not in two

## What I did

`customer` is a view over `person` in the release 1.0.0. In the next one it is a table: the usual step when something that was computed gets a life of its own. Then every way out that I could think of.

## What I expected, and why

*The desired schema*: "you only keep their current definition in the schema folder, and you write no snippets for them". So the view goes because `schema/` no longer has it, and the table comes.

## What I saw

`mig make` writes `create table customer` and its own check stops:

```text
✗ 20270101-0823-customer, part customer-create-table failed on baseline 1.0.0
  ERROR: relation "customer" already exists
```

| The way out | What happens |
|---|---|
| a part `do: drop view customer` | `Expected "create", "alter", "drop", "update", "delete" or "insert", but found "drop"`, which names the word that it does not take |
| a native part with `drop view customer` | "drops the view customer. Views, functions, procedures and triggers belong in schema/: a run brings them up to date after the snippets." |
| the same in a `do` block with `execute` | the same |
| the view goes in 1.1.0, the table comes in 1.2.0 | `mig test` is red for the baseline 1.0.0. Played on PostgreSQL 18: a database that takes 1.1.0 and then 1.2.0 is fine, one that goes from 1.0.0 to 1.2.0 stops with `relation "customer" already exists` |

So the last way works only if every customer has taken 1.1.0, and if the baselines before it are given up. Or the table gets another name.

## How often

Always.

## What I think the cause is

Views are brought up to date after all snippets, also those that only go. A view that `schema/` no longer has, and whose name a snippet needs, would have to go before. At least the message could say what is the matter: the name still belongs to a view of the release before.

## The scenario as data

```sql
-- 1.0.0
create table person (id bigint primary key, name varchar(50) not null);
create view customer as select id, name from person;
-- 1.1.0
create table person (id bigint primary key, name varchar(50) not null);
create table customer (id bigint primary key, name varchar(50) not null);
```

The other direction works: a table that goes, with a view of its name that comes, is proven. But see [[2027-01-01-rename-that-leaves-a-view-is-refused]].

**Tried again on 42e6958, 2027-01-01:** right in the scenario, in one release and in two, and for a customer who goes from 1.0.0 to 1.2.0 at once. Right too: another view over it that goes or stays, a trigger on it with its function, a materialized view, a view that gets another name while the table takes the old one, and a part that copies the rows of the view into the table. `tests/field/make/view-to-table.mjs`, ten plays, two not right, each with a cause of its own: a function that returns the rows of the view, [[2027-01-01-function-that-returns-a-view-blocks-every-change-of-it]], and the table that becomes a view again, see the last lines of [[2027-01-01-rename-that-leaves-a-view-is-refused]].
