---
type: finding
date: 2027-01-01
commit: 1be5f25
spec: T10
severity: stops a developer
status: corrected
---

# A key of two columns that begins with a foreign key gets two equal test rows: order lines, the history of Envers

## What I did

`@Audited` at an entity. Hibernate Envers writes `customer_aud` with the key `(rev, id)`, where `rev` refers to `revinfo`. Then `mig make` and `mig test`. Envers leaves no choice about this table.

Then the same by hand with the best known table of this kind:

```sql
create table orders (id bigint primary key);
-- next release
create table order_line (order_id bigint not null references orders, line int not null, amount int, primary key (order_id, line));
```

## What I expected, and why

"Proven". `test-data.md`, "A table whose key is a foreign key", says that `mig make` writes the entries itself for a table whose key is a foreign key, and for "a key of several columns that are all foreign keys". The case between the two, one column of the key refers and the other does not, is on no page.

## What I saw

`mig make` writes two entries without values, `fill: all` and `fill: required`, and `mig test`:

```text
  ✗ 20270101-0629-order-line, the test row at 20270101-0629-order-line.migql.yaml:24 failed on baseline 1.0.0
    ERROR: duplicate key value violates unique constraint "order_line_pkey"
```

Both rows refer to the same order, and have the same `line`. `mig baseline` meets it too, and then leaves the second row out and says so.

With `row: { line: 1 }` and `row: { line: 2 }` in the entries it is proven. Nothing in the message points there, and for a table that Envers made, the developer has never seen the columns.

## How often

Always. What counts is the place of the foreign key:

| Key | Result |
|---|---|
| `(order_id, line)`, `(rev, id)`, where the first refers to another table | duplicate key |
| `(id, rev)`, where the second does | proven |
| `(rev, id)` without any foreign key | proven |

An audited entity that gets a field stops in the same way, at each release with such a change.

## What I think the cause is

To make a key of two columns different, only its first column gets another value in the second row. If that one is a foreign key, it takes the row that is there, and the other column is not looked at. The value of a column that refers to nothing has to differ.

## The scenario as data

`tests/field/first-hour/year/entity-audited/` and `entity-audited-field-added/`, and the two statements above.

**Tried again on 5031f46, 2027-01-01:** right. `entity-audited` (1,722 values with the application stopped, 5,184 rolling), `entity-audited-field-added` (1,802 and 5,546) and `ref-elements-order-column-added` with the application stopped (4,305) are played to the end, and every value arrived.
