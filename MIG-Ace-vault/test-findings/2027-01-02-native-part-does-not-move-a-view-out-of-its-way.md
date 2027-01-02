---
type: finding
date: 2027-01-02
commit: acdd7ed
spec: T14, T5
severity: stops a developer
status: corrected
---

# A native part that changes the type of a column stops at every view that reads it, and the manual says that a run drops the view

## What I did

A text becomes a number, with a conversion that MigQL does not have, so the part is native, as the message of the build asks for:

```sql
create table book (id bigint primary key, state varchar(10), price integer);
create view v as select id, state from book;
```

```yaml
  - state-type:
      native:
        postgresql: alter table book alter column state type integer using case state when 'A' then 1 else 0 end
```

ThingsBoard does this from 3.6.4 to 3.7: `attribute_kv.attribute_type` goes from `'CLIENT_SCOPE'` to 1, and two views read the table.

## What I expected, and why

*Native SQL*, "What a native part may not change": "Without `cascade`, a run drops the views of `schema/` that stand in the way of a change and creates them again."

## What I saw

```text
✗ 20270102-0900-state, part state-type failed on baseline 1.0.0
  ERROR: cannot alter type of a column used by a view or rule
```

| The view has the column | MigQL, `using cast(…)` | native `using case …` | native in a `do` block | native `drop column` |
|---|---|---|---|---|
| in its list, in its condition, in a join, by `select *`, through another view | proven | **red** | **red** | **red** |
| a function with a body in SQL reads it | proven | **red** | **red** | not played |

The developer cannot drop the view in the part either: a native part may not. So the message of PostgreSQL leads to nothing that is allowed.

**A way round**, not in the manual: first a native part that writes the new value as a text, then the type in MigQL.

```yaml
  - state-as-a-number:
      native:
        postgresql: update book set state = case state when 'A' then '1' else '0' end
  - state-type:
      do: alter table book alter column state type integer using cast(state as integer)
```

It writes each row twice, and a column that is too short for the new text needs one part more.

**It can hide.** In ThingsBoard the proof from the baseline was green, because an earlier snippet had already taken the views away for its own reasons. Only the second upgrade, from the newest release, was red. That second upgrade is worth its time.

## How often

Every time.

## What I think the cause is

The build reads the views that go from the MigQL statements. It reads native statements with the parser of PostgreSQL too, and `alter table … alter column … type` and `drop column` name their column in the clear; only for a `do` block it would need a key at the part, such as the names of the views that have to go.

## The scenario as data

`MIG= node tests/field/make/native-type-under-a-view.mjs`

**Tried again on 8a5d3ab, 2027-01-02:** right. A native `alter table … alter column … type` is proven under a view, a condition, a join, `select *`, a view over the view and a function with an SQL body, with quoted names as well (28 cases). The same statement inside a `do $$ … $$` block is still red, `cannot alter type of a column used by a view or rule`; the build cannot read that text, and the way out is to take the statement out of the block.
