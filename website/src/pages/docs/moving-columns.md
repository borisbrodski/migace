---
layout: ../../layouts/Doc.astro
title: Moving columns to another table
description: How to take columns out of a table into a new one, and how to fold a table into another, without losing the values - from mig make to a proven release.
lead: A table grows until part of it wants a table of its own. Or two tables turn out to be one. The schema changes in a minute; the values have to move with it. This page does both on the bookshop. Every command of it was run as it stands here.
audience: developer
---

`mig make` compares two schemas. It sees that a column is gone from one table and that another table has a column of the same name and type. It cannot see whether the values belong there. So it writes the parts that change the schema, **copies nothing**, and leaves a `todo` at the part that would destroy the values. The copy is yours to write. It is one statement.

## A split

In the [bookshop](/docs/bookshop/) an order has a day by which it ships, `orders.ship_by`. The shop now wants more about a shipment than a day, and gives it a table of its own, with one row for each order that ships.

You change the entity classes, and Hibernate writes the new schema. In `schema/101-generated.sql` the column is gone from `orders`:

<!-- in schema/101-generated.sql, the line "  ship_by     date," goes -->

and a new table has it:

<!-- at the end of schema/101-generated.sql -->
```sql
create table shipment (
  order_id bigint      not null,
  ship_by  date,
  carrier  varchar(50),
  primary key (order_id),
  constraint fk_shipment_order foreign key (order_id) references orders
);
```

Then you ask for the snippets:

```text
$ mig make
schema A   built from schema/                               ok
1.0.0      loaded from baselines/1.0.0/                     ok
1.0.0      migrated: 10 snippets, 22 parts                  ok

Wrote 1 snippet, one per table:
  migrations/20270111-0900-shipment.migql.yaml
    + shipment-create-table
    + shipment-add-fk-shipment-order
    - orders-drop-column-ship-by (todo)
      ! drops data

Tip: "mig make --single-snippet" writes all changes into one snippet.

Removed without confirmation: column orders.ship_by.

1 todo part:
  migrations/20270111-0900-shipment.migql.yaml, part orders-drop-column-ship-by: Copy the rows first if their values move. orders loses ship_by, and shipment gets a column of the same name and type. A part before this one can copy them, such as "insert into shipment (order_id, ship_by) select id, ship_by from orders". Then take this todo away; take it away too if nothing is to copy
  The migration script cannot be built until every todo is resolved.
```

Three things are worth a look.

- **One snippet for both tables.** `mig make` writes one snippet for each table, but the two tables of a move belong together: the test rows of a snippet are inserted behind it, and rows of `shipment` that come in between would stand in the way of your copy.
- **What creates stands before what drops.** The table is there before the column goes, so that a part between them can read the one and write the other.
- **The part that drops the column is a `todo`.** The script cannot be built while it is there. That is the point: a build that drops `ship_by` before anybody thought about its values does not exist.

The part as `mig make` wrote it:

<!-- the part orders-drop-column-ship-by of migrations/20270111-0900-shipment.migql.yaml -->
```yaml
  - orders-drop-column-ship-by:
      doc: |
        Removes the column orders.ship_by and its values. Still to decide: Copy the rows first if their values move. orders loses ship_by, and shipment gets a column of the same name and type. A part before this one can copy them, such as "insert into shipment (order_id, ship_by) select id, ship_by from orders". Then take this todo away; take it away too if nothing is to copy.
      todo: Copy the rows first if their values move. orders loses ship_by, and shipment gets a column of the same name and type. A part before this one can copy them, such as "insert into shipment (order_id, ship_by) select id, ship_by from orders". Then take this todo away; take it away too if nothing is to copy
      do: alter table orders drop column ship_by
```

The `todo` names both tables and proposes the copy. `mig make` knows that `shipment.order_id` points to `orders`, so the proposal fills that column too. Whether every order gets a shipment is not a question of the schema: here only an order with a day does. You put the copy before the drop, with that condition, and take the `todo` away:

<!-- in migrations/20270111-0900-shipment.migql.yaml, the part orders-drop-column-ship-by becomes -->
```yaml
  - shipment-copy-ship-by:
      doc: Copies the day by which an order ships into shipment, one row for each order that has such a day.
      do: insert into shipment (order_id, ship_by) select id, ship_by from orders where ship_by is not null

  - orders-drop-column-ship-by:
      doc: Removes the column orders.ship_by and its values.
      do: alter table orders drop column ship_by
```

The test rows that `mig make` wrote need no change. `shipment` has the key of `orders` as its own, so each of its two test rows got an order of its own; [Test data](/docs/test-data/#a-table-whose-key-is-a-foreign-key) says why.

Now the proof. It runs the snippet on the baseline with all the snippets before it, and once more on the release before:

```text
$ mig test
schema A   built from schema/                               ok
1.0.0      loaded from baselines/1.0.0/                     ok
1.0.0      migrated: 11 snippets, 26 parts                  ok
1.0.0      test data: customer, order_status, orders, revi… ok
  test data: customer, order_status, orders, review, shipment
1.0.0      compared: A = B                                  ok
1.0.0      run again: nothing left to do                    ok
at 1.2.1   the release 1.2.1 on baseline 1.0.0              ok
at 1.2.1   migrated: 2 snippets, 5 parts                    ok
at 1.2.1   test data: orders, shipment                      ok
at 1.2.1   compared: A = B                                  ok
at 1.2.1   run again: nothing left to do                    ok
install    installed on an empty database                   ok
install    compared: A = installed                          ok
install    run again: nothing left to do                    ok

Proven with 1 baseline.
```

And the release:

```text
$ mig release 1.3.0
wrote releases/1.3.0.yaml
  fingerprint s1:…
  builds on 1.2.1
  2 new snippets
    20260907-1000-customer-email, 1 part
    20270111-0900-shipment, 4 parts
```

### If nothing is to copy

Sometimes a column of the same name in another table is a coincidence, and the values of the old column may go. Then delete the `todo` line, and with it the sentence in the `doc` that repeats it. Nothing else is needed.

### While the application runs

This page upgrades with the application stopped. In a project with [rolling upgrades](/docs/zero-downtime/) a move is more than a copy: between the two phases the older version still writes the old column, and the newer one reads the new table. Take it in two releases: the first adds the table and writes both places, the second drops the column.

## A join

A join is the same move the other way round: a table goes, and another table gets its columns. Say the bookshop finds, a release later, that the table of its own was one table too many, and takes the day back into the order.

In `schema/101-generated.sql` the table goes:

<!-- in schema/101-generated.sql, the lines from "create table shipment (" to ");" go -->

and `orders` has its column again:

<!-- in schema/101-generated.sql, "  status_id   bigint        not null," becomes -->
```sql
  status_id   bigint        not null,
  ship_by     date,
```

```text
$ mig make
schema A   built from schema/                               ok
1.0.0      loaded from baselines/1.0.0/                     ok
1.0.0      migrated: 11 snippets, 26 parts                  ok

Wrote 1 snippet, one per table:
  migrations/20270118-0900-orders.migql.yaml
    + orders-add-column-ship-by
    - shipment-drop-table (todo)
      ! drops data

Tip: "mig make --single-snippet" writes all changes into one snippet.

Removed without confirmation: table shipment.

1 todo part:
  migrations/20270118-0900-orders.migql.yaml, part shipment-drop-table: Copy the rows first if their values move. shipment goes with ship_by, and orders gets a column of the same name and type. A part before this one can copy them, such as "update orders set ship_by = (select o.ship_by from shipment o where o.order_id = orders.id)". Then take this todo away; take it away too if nothing is to copy
  The migration script cannot be built until every todo is resolved.
```

This time the part with the `todo` drops a table:

<!-- the part shipment-drop-table of migrations/20270118-0900-orders.migql.yaml -->
```yaml
  - shipment-drop-table:
      doc: |
        Removes the table shipment and its rows. Still to decide: Copy the rows first if their values move. shipment goes with ship_by, and orders gets a column of the same name and type. A part before this one can copy them, such as "update orders set ship_by = (select o.ship_by from shipment o where o.order_id = orders.id)". Then take this todo away; take it away too if nothing is to copy.
      todo: Copy the rows first if their values move. shipment goes with ship_by, and orders gets a column of the same name and type. A part before this one can copy them, such as "update orders set ship_by = (select o.ship_by from shipment o where o.order_id = orders.id)". Then take this todo away; take it away too if nothing is to copy
      do: drop table shipment
```

The rows of `orders` exist already, so the proposal is an `update`: each order takes the day from the shipment that points to it. An order without a shipment gets none, which is what you want here. Where `mig make` finds no foreign key between the two tables, or more than one, it writes `?` at the place of the columns that join the rows, and you fill them in.

<!-- in migrations/20270118-0900-orders.migql.yaml, the part shipment-drop-table becomes -->
```yaml
  - orders-copy-ship-by:
      doc: Copies the day by which an order ships from shipment back into orders.
      do: update orders set ship_by = (select o.ship_by from shipment o where o.order_id = orders.id)

  - shipment-drop-table:
      doc: Removes the table shipment and its rows.
      do: drop table shipment
```

```text
$ mig test
schema A   built from schema/                               ok
1.0.0      loaded from baselines/1.0.0/                     ok
1.0.0      migrated: 12 snippets, 29 parts                  ok
1.0.0      test data: customer, order_status, orders, revi… ok
  test data: customer, order_status, orders, review, shipment
1.0.0      compared: A = B                                  ok
1.0.0      run again: nothing left to do                    ok
at 1.3.0   the release 1.3.0 on baseline 1.0.0              ok
at 1.3.0   migrated: 1 snippet, 3 parts                     ok
at 1.3.0   test data: orders                                ok
at 1.3.0   compared: A = B                                  ok
at 1.3.0   run again: nothing left to do                    ok
install    installed on an empty database                   ok
install    compared: A = installed                          ok
install    run again: nothing left to do                    ok

Proven with 1 baseline.
```

```text
$ mig release 1.4.0
wrote releases/1.4.0.yaml
  fingerprint s1:…
  builds on 1.3.0
  1 new snippet
    20270118-0900-orders, 3 parts
```

## What to keep in mind

- **`mig make` never copies.** It proposes, at the part that would lose the values, and the build waits for you.
- **It sees a move by names and types.** A column that leaves a table, and a column of the same name and type that another table gets in the same `mig make`. A column of a primary key does not count: nearly every table has an `id`. A move that also renames the column, or changes its type, gets no `todo`: write the copy before the drop all the same.
- **The copy belongs before the drop, in the same snippet.** Both are in the file that `mig make` wrote, in that order.
- **Prove what arrived.** `mig test` shows that the snippet runs and reaches the schema. That the right values arrived is a claim about data: [`verify-after`](/docs/data-migrations/) on the copy says it, and [`testdata-before`](/docs/test-data/#rows-that-must-exist-before-the-snippet-runs) gives it the rows to check.
