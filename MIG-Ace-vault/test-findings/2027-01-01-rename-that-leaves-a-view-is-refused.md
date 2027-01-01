---
type: finding
date: 2027-01-01
commit: a3dfa99
spec: T10
severity: stops a developer
status: in a spec
---

# A table that gets a new name and leaves a view under the old one is refused, in the snippet that `mig make` wrote

## What I did

`customer` becomes `client`, and a view `customer` stays for the reports that still read the old name:

```sql
-- 1.0.0
create table customer (id bigint primary key, name varchar(50) not null);
-- 1.1.0
create table client (id bigint primary key, name varchar(50) not null);
create view customer as select id, name from client;
```

`mig make --batch`, the `todo` confirmed, `mig test`. No rolling upgrades.

## What I expected, and why

A proven release. `mig make` asks the right question, "Decide whether the table customer is renamed to client", and its own check takes the snippet.

## What I saw

`mig test` and `mig compile` refuse what `mig make` wrote:

```text
migrations/20270101-0823-client.migql.yaml:7:5: error: uses the view customer of schema/. Views of schema/ are installed after the snippets, so a snippet cannot use them.
```

The line is `alter table customer rename to client`. It means the table of the release before; the view does not exist yet at that moment.

`do: alter table customer rename to client` is no way out, MigQL renames columns only. What gets through is a statement that the check cannot read: `do $$ begin execute 'alter table customer rename to client'; end $$`. With that it is "Proven with 1 baseline", so nothing but the check is in the way.

**In a rolling upgrade** there is no way for a renamed table at all, and no page says so. In `start`: "an application of the release 1.0.0 no longer works after this part". In `finish`: "schema/ does not fit the database after the phase start". The view under the old name would be the answer, if it came in the same part as the rename. *Columns that it refuses* in *Zero-downtime changes* names a column of a key, and not a table. `@Table(name = …)` on an entity is one of the ordinary changes of T10.

## How often

Always.

## What I think the cause is

The check looks a name up among the views of the new `schema/` and does not ask whether the release before had a table of that name.

## The scenario as data

The three statements above. The rolling upgrade: `tests/field/first-hour/year/entity-renamed/`.

**Played again on 42e6958, 2027-01-01, in another shape:** the same check refuses a snippet that is released already. 1.1.0 creates the table `customer`, in 1.2.0 it becomes a view. `mig make` stops at the snippet of 1.1.0, `create table customer`, with "uses the view customer of schema/", and a released snippet is not to be changed. A table that stands in the baseline can become a view, that is proven.
