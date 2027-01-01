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
  migrations/20270111-0900-shipment.migql.yaml, part orders-drop-column-ship-by: Copy the rows first if their values move. orders loses ship_by, and shipment gets a column of the same name and type. A part before this one can copy them, such as "insert into shipment (order_id, ship_by) select id, ship_by from orders for key share". The statement holds the rows that it reads, so that a row which the application deletes meanwhile does not stop the copy; MigQL has no such clause, so write it as a native part. Then take this todo away; take it away too if nothing is to copy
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
      doc: Removes the column orders.ship_by and its values.
      todo: Copy the rows first if their values move. orders loses ship_by, and shipment gets a column of the same name and type. A part before this one can copy them, such as "insert into shipment (order_id, ship_by) select id, ship_by from orders for key share". The statement holds the rows that it reads, so that a row which the application deletes meanwhile does not stop the copy; MigQL has no such clause, so write it as a native part. Then take this todo away; take it away too if nothing is to copy
      do: alter table orders drop column ship_by
```

The `todo` names both tables and proposes the copy. `mig make` knows that `shipment.order_id` points to `orders`, so the proposal fills that column too. Whether every order gets a shipment is not a question of the schema: here only an order with a day does. You put the copy before the drop, with that condition, and take the `todo` away:

<!-- in migrations/20270111-0900-shipment.migql.yaml, the part orders-drop-column-ship-by becomes -->
```yaml
  - shipment-copy-ship-by:
      doc: Copies the day by which an order ships into shipment, one row for each order that has such a day.
      native:
        postgresql: insert into shipment (order_id, ship_by) select id, ship_by from orders where ship_by is not null for key share

  - orders-drop-column-ship-by:
      doc: Removes the column orders.ship_by and its values.
      do: alter table orders drop column ship_by
```

The copy ends with `for key share`. Each new row of `shipment` refers to an order, and the statement reads the orders as they were when it began: without the lock, an order that the application deletes meanwhile stops the copy, with a message about a foreign key that reads like wrong data. With it such a delete waits until the copy is done. MigQL has no such clause, so the part is a native one; the `todo` proposes the statement in this form.

The `todo` stands at the first part that takes away something that the proposed copy reads. Where a table is taken into the table that refers to it, that is the part which drops the reference, and the drop of the table follows it. So a copy that you put before the part with the `todo` finds every column that it names.

Where one table loses columns to several tables, such as a table of payments whose cards and cash payments get a table each, the `todo` says that a copy of every row into each of them is hardly meant. A column that leaves the table and moves nowhere goes in a part behind the copies, and the `todo` names it: it may be what tells which rows belong where. The proposal then needs a condition of yours:

```sql
insert into card (id, digits) select id, digits from payment where dtype = 'Card'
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

This page upgrades with the application stopped. In a project with [rolling upgrades](/docs/zero-downtime/) a move is more than one copy. Between the two phases the older version still runs, and it still writes the old column: it changes the day of an order, and it takes new orders. A copy in the phase `start` has run by then and sees none of it. When the phase `finish` drops the column, those values are gone, and no command of a host says so. Two releases do not help: the same rows are lost between the phases of the first one.

`mig make` says this in its `todo` when the project has rolling upgrades, and `mig test` finds it. In every walk it writes a value of its own into each column that the upgrade drops: once before the phase `start`, and twice after it, as the older version does, in a new row and in a row that was there. After the phase `finish` it looks for the three values in every table. Where the first arrived and one of the others did not, the walk fails:

```text
ha 1.2.1   finish: 1.2.1 loses values that it writes        FAILED
  ✗ orders.ship_by: 20270111-0900-shipment, part shipment-copy-ship-by carries the values of this column to shipment.ship_by, and the upgrade drops the column.
```

What is right is the copy once more in the phase `finish`, before the column goes. The second copy takes every day again, so that a day that the older version changed arrives too:

<!-- with rolling upgrades, the parts that copy and drop -->
```yaml
  - shipment-copy-ship-by:
      doc: Copies the day by which an order ships into shipment, one row for each order that has such a day.
      native:
        postgresql: insert into shipment (order_id, ship_by) select id, ship_by from orders where ship_by is not null for key share

  - shipment-copy-what-came-later:
      doc: Takes the days once more, with what the older version wrote between the phases.
      phase: finish
      native:
        postgresql: insert into shipment (order_id, ship_by) select id, ship_by from orders where ship_by is not null for key share on conflict (order_id) do update set ship_by = excluded.ship_by

  - orders-drop-column-ship-by:
      doc: Removes the column orders.ship_by and its values.
      phase: finish
      do: alter table orders drop column ship_by
```

The drop says `phase: finish` itself here, so that it stands behind the second copy.

This is right as long as the new version does not change a value that was copied. If it does, here the day in `shipment`, the second copy would put the older day over it. Then both places have to be kept the same for the time between the phases, by a trigger of `schema/` on the old table that writes each change into the new one, which a later release takes away again. [A rename of a column](/docs/zero-downtime/) is the one move for which MIG-Ace builds such a trigger itself.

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
      doc: Removes the table shipment and its rows.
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
- **A condition that asks for the column you drop.** An older snippet may have a part with a condition on this column, such as `when: exists (select 1 from orders where ship_by is null)`. After the drop that condition cannot be asked any more. A script leaves such a part out where an earlier script left it out, and `mig compile` names it as a note; see [Conditions](/docs/conditions/#when-a-later-release-takes-the-column-away).
- **Prove what arrived.** `mig test` shows that the snippet runs and reaches the schema. That the right values arrived is a claim about data: [`verify-after`](/docs/data-migrations/) on the copy says it, and [`testdata-before`](/docs/test-data/#rows-that-must-exist-before-the-snippet-runs) gives it the rows to check.
