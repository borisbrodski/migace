---
type: finding
date: 2027-01-02
commit: acdd7ed (the same on 8cfdb90)
spec: T14, T5
severity: stops a developer
status: in a spec
---

# A view with `select *` does not get the new column of its table, and `mig make` calls it a defect of its own

## What I did

The smallest change that there is, in a project that has such a view:

```sql
create table book (id bigint primary key, title varchar(40), isbn varchar(20));   -- isbn is new, at the end
create view v as select * from book;
```

`mig make`, `mig test`. ThingsBoard 3.6.4 has five views of this kind, such as `widget_type_info_view` with `select t.*`; I met it there.

## What I expected, and why

*The desired schema*: views are in `schema/`, and the script installs them after the snippets. A new database has a view with three columns, so an upgraded one gets three.

## What I saw

```text
Left to schema/: view v.
  ✗ the new snippets leave 1 difference; this is a defect of MIG-Ace. Please report it. The files stay.
    different   view v: definition: expected
        | SELECT id, title, isbn FROM book;
      actual
        | SELECT id, title FROM book;
```

`mig test` is red with the same difference. At a customer who gets that release all the same the upgrade ends with "Done", and the view lacks the column.

| The view | the new column at the end of the table | in the middle | a column goes |
|---|---|---|---|
| `select *`, `select t.*, …` | **red** | **red** | proven |
| a view over such a view | **red** | **red** | proven |
| materialized, `select *` | proven | proven | proven |
| its columns by name | proven | proven | |

A removed column is right, as the script drops the view for the time of the change and makes it again.

**What a developer can do**, and has to find out:

| | at the end | in the middle |
|---|---|---|
| a comment in the text of the view | red | red |
| another text of the same meaning, `select book.*` | proven | red |
| the columns by name | proven | proven |

*In the middle* is a second thing: PostgreSQL adds a column at the end only, so `*` has another order in an upgraded database than in a new one. The manual says "Not compared: order of columns in a table", and a view with `*` compares it after all. An `insert into … select * from v` really would go wrong there, so a red proof is right; only its message should say that the order is the difference, and that the view has to name its columns or the table has to have the column last.

## How often

Every time, and always since 8cfdb90 at the latest. With rolling upgrades too.

## What I think the cause is

Whether a view is made again is decided by its text, and the text is the same. PostgreSQL resolves the `*` when the view is made. The proof knows the difference already, so the build could take the definition that PostgreSQL gives back for the sum of a view, or make a view again when a table that it reads gets a column.

## The scenario as data

`MIG= RUNNER= node tests/field/make/star-views.mjs`

**Played again on 8a5d3ab, 2027-01-02:** the behaviour is as before, which question 201 is about. ThingsBoard, a real project, has such views, and its own upgrade makes all its views again at every version.
