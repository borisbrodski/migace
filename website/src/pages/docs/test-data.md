---
layout: ../../layouts/Doc.astro
title: Test data
description: Rows that travel with a snippet so every migration is tested on tables that are not empty.
lead: A migration that works on an empty table proves little. Each snippet therefore brings rows for the tables it changes.
audience: developer
---

## Why rows belong to a snippet

Imagine the `review` table from release 1.1.0 had no rows in any test database. A later snippet adds a mandatory column to it. The statement succeeds in the build, because the table is empty, and fails at the first store that has reviews.

With test data, the table has rows from the moment it is created, in every build from then on.

## Rows for a new table

```yaml
testdata:
  - table: review
    fill: all
    row: { stars: 5, review_text: 'Could not put it down.' }
  - table: review
    fill: required
    row: { stars: 1 }
```

The proof loop inserts these rows after the snippet ran.

## Two kinds of rows

- **`fill: all`** creates a row in which every column has a value.
- **`fill: required`** creates a row in which only the mandatory columns have a value. All others are empty.

Both are needed, because they catch different mistakes:

| Later change | Caught by |
|---|---|
| A column gets a shorter type, and existing values do not fit. | the `all` row |
| A column becomes mandatory, and no value is provided for existing rows. | the `required` row |

## You write what matters, MIG-Ace fills the rest

In the example above you chose the stars and the text. MIG-Ace supplies everything else:

- an `id` from the sequence,
- a `created_at`,
- a `book_id` and a `customer_id` that point to existing rows.

Generated values respect the column type and its length. The same build always produces the same values, so a failure can be repeated.

A generated value is plain, and it differs from row to row: a text is the name of its column, repeated, and ends with the number of its row in the table, such as `titletitletitletitl3`; a number is that number; a date moves by a day, a time by a second. So the row of a baseline and the row of a later snippet are never equal in every column, and a unique constraint of a later release does not stop at rows that no customer has. A column that a check constraint names keeps one value in every row, the name of the column or 1, because MIG-Ace does not know which values the check allows. A check constraint may refuse it. Then the entry needs a value from you. [`mig make`](/docs/generated-snippets/) writes that value for you: it reads it from the check, asks an LLM, or asks you.

MIG-Ace never inserts rows on its own. A table gets test rows only where a snippet has a `testdata` entry.

## Tables that point to each other

A shelf has a top box, and every box stands on a shelf. Which row comes first? You do not have to care. MIG-Ace finds such a ring of foreign keys, also over three or more tables and for a table that points to itself:

- **A reference that may be empty** waits. The row is inserted without it, and the reference is set when the row it points to exists.
- **A mandatory reference whose foreign key is `deferrable`** waits too. The rows are inserted in one transaction, which checks the key at its end.

A ring in which every foreign key is mandatory and none is deferrable has no first row. `mig test`, `mig baseline` and `mig make` then name the tables and the foreign keys.

## Refer to other rows

To point at any existing row of the referenced table, write `any`:

```yaml
testdata:
  - table: review
    fill: all
    row: { stars: 4, book_id: any, customer_id: any }
```

To build rows that belong together, give a row a name with `as` and refer to its columns:

```yaml
testdata:
  - table: customer
    as: maria
    fill: all
    row: { name: 'Maria Example', loyalty_level: 'GOLD' }
  - table: orders
    as: first_order
    fill: all
    row: { customer_id: maria.id, status: 'SHIPPED' }
  - table: order_item
    fill: all
    row: { order_id: first_order.id, quantity: 2 }
```

### A table whose key is a foreign key

Some tables have the key of another table as their own. A profile of a customer is one row for one customer:

```sql
create table customer_profile (
  customer_id bigint not null,
  about       varchar(200),
  primary key (customer_id),
  constraint fk_profile_customer foreign key (customer_id) references customer
);
```

A test row that names no customer takes the first customer, and so does the next one: the second row is a duplicate key. Give each test row a customer of its own:

```yaml
testdata:
  - table: customer
    as: customer_1
    fill: all
  - table: customer_profile
    fill: all
    row: { customer_id: customer_1.id }
  - table: customer
    as: customer_2
    fill: required
  - table: customer_profile
    fill: required
    row: { customer_id: customer_2.id }
```

The same holds for a mandatory column with a unique constraint that is a foreign key, and for a key of several columns that are all foreign keys. [`mig make`](/docs/generated-snippets/) writes these entries itself for such a table, and `mig baseline` gives the second row of such a table a row of the parent of its own.

## Rows that must exist before the snippet runs

A data part needs rows in the old shape. The release-1.2.0 snippet that turns the free-text status into a table wants to see the untidy values that exist in real databases.

```yaml
testdata-before:
  - table: orders
    fill: all
    row: { status: 'shipped ' }
  - table: orders
    fill: all
    row: { status: 'Paid' }
```

`testdata-before` rows are inserted before the first part runs. Without such rows the test has only tidy values, and the bug described in [Fixing mistakes](/docs/fixing-mistakes/) cannot show. With them, a [`verify-after`](/docs/data-migrations/) check can say what must come out of an untidy value.

## The coverage rule

After each snippet, MIG-Ace checks the tables the snippet changed. Each must contain at least one `all` row and one `required` row.

```text
test data
  ✗ review has no row with a value in every column
    missing: review_text
    Add a testdata entry with "fill: all" to 20260309-1400-review-table.
```

Only affected tables are checked: those whose columns changed, and those that a data part wrote to. A snippet that only adds an index triggers no check.

A column that can never be empty needs no `required` row with an empty value: a column that the database computes, and a column whose domain is `not null`.

## Let the editor write the skeleton

In VS Code and IntelliJ IDEA, the quick fix on that error inserts a `testdata` entry that lists every column. You replace the values that should be meaningful and delete the rest.
