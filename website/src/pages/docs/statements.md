---
layout: ../../layouts/Doc.astro
title: Statements
description: MigQL, the language used in the do key - schema statements, update, delete, insert and expressions.
lead: The statement in a do key looks like the SQL you know. MIG-Ace reads and checks it, and then writes the exact PostgreSQL statement for you.
audience: developer
---

The language of snippets is called **MigQL**, and snippet files end in `.migql.yaml`.

## Why not plain PostgreSQL SQL?

Because MIG-Ace understands each statement, it can do more than send it to the database:

- It reports a typing mistake in the build, with file and line.
- It knows which tables a statement touches, so it knows which [test data](/docs/test-data/) to check.
- It can warn when a statement would [lock a table for a long time](/docs/zero-downtime/).
- It can run the same snippet on another database later.

When you need something only PostgreSQL offers, use [native SQL](/docs/native-sql/).

## Schema statements

Add a column:

```yaml
  - add-column:
      do: alter table customer add column loyalty_level varchar(10)
```

Make it mandatory:

```yaml
  - make-mandatory:
      do: alter table customer alter column loyalty_level set not null
```

Give a column another type. Where the database cannot convert the values on its own, say how behind `using`, with an expression over the column:

```yaml
  - quantity-in-tenths:
      do: alter table order_item alter column quantity type numeric(8, 1) using quantity / 10
```

Add a constraint. Give every constraint and index a name, so that later snippets can refer to it:

```yaml
  - price-not-negative:
      do: alter table book add constraint ck_book_price check (price_cents >= 0)
```

Create an index:

```yaml
  - index-book:
      do: create index ix_review_book on review (book_id)
```

Remove a column:

```yaml
  - drop-old-status:
      do: alter table orders drop column status
```

Remove a constraint, by its name:

```yaml
  - drop-price-check:
      do: alter table book drop constraint ck_book_price
```

## Types

Write a type the way you know it from SQL. The names of standard SQL work, and so do the short names that PostgreSQL users are used to. Both mean the same type.

| Standard name | Also accepted |
|---|---|
| `integer` | `int`, `int4` |
| `bigint` | `int8` |
| `numeric(10,2)` | `decimal(10,2)` |
| `double precision` | `float8` |
| `character varying(40)` | `varchar(40)` |
| `boolean` | `bool` |
| `timestamp without time zone` | `timestamp` |
| `timestamp with time zone` | `timestamptz` |

A number can stand where SQL puts it: `timestamp(6) with time zone`.

A name that MIG-Ace does not know is taken as a type of your own schema, such as an enumeration, exactly as written.

## When one statement is not enough

A statement under `do` runs exactly as you wrote it. For some changes that is not what you want on a table that is in use: making a column mandatory, adding a foreign key, renaming a column while an older version of the application still runs.

For these, MIG-Ace has [actions](/docs/actions/). An action says what you want, and MIG-Ace chooses the statements.

```yaml
  - make-mandatory:
      column-set-not-null: { table: customer, column: loyalty_level }
```

## Update

```yaml
  - fill-existing:
      do: update customer set loyalty_level = 'BRONZE'
```

With a condition, and a value looked up in another table:

```yaml
  - link-status:
      do: |
        update orders o
        set status_id = (select s.id from order_status s where s.code = o.status)
        where o.status_id is null
```

## Delete

```yaml
  - remove-empty-items:
      do: delete from order_item where quantity = 0
```

## Insert

In SQL form:

```yaml
  - add-unknown-status:
      do: |
        insert into order_status (id, code, label)
        values (next value for bookshop_seq, 'UNKNOWN', 'Unknown')
```

Or in YAML form, where each value stands next to its column. This is easier to read for wide tables:

```yaml
  - add-unknown-status:
      insert:
        into: order_status
        values:
          id:    next value for bookshop_seq
          code:  'UNKNOWN'
          label: 'Unknown'
```

Several rows at once:

```yaml
  - add-statuses:
      insert:
        into: order_status
        rows:
          - { id: 1, code: 'OPEN',    label: 'Open' }
          - { id: 2, code: 'PAID',    label: 'Paid' }
          - { id: 3, code: 'SHIPPED', label: 'Shipped' }
```

Copy rows from another table:

```yaml
  - archive-old-orders:
      do: |
        insert into orders_archive (id, customer_id, created_at, total_cents)
        select o.id, o.customer_id, o.created_at, o.total_cents
        from orders o
        where o.created_at < date '2020-01-01'
```

## Names

A name is taken exactly as you write it. The database gets the same characters in the same case, on every database.

| You write | Name in the database |
|---|---|
| `customer` | `customer` |
| `Customer` | `Customer` |
| `"Customer"` | `Customer`, the same name as without quotes |

- `email` and `Email` are two names. A table can have both.
- A change of case is an ordinary rename: `column-rename: { table: customer, from: key, to: Key }`.
- Double quotes are needed only for a name that is a word of the language, such as `"index"`, or that contains other characters, such as `"Line Item"`. They never change the case.
- Keywords, functions and types are not case-sensitive. `ALTER TABLE` and `VARCHAR(20)` work as in SQL.

This is different from SQL, where a name without quotes is not case-sensitive and every database stores it in its own way. An application that sends its names in quotes, as Hibernate does when quoting is switched on, then finds a column on one database and not on another. With exact names it finds it everywhere.

If your application sends names without quotes, write them in lower case for PostgreSQL. A name in the wrong case is not a silent mistake: the [proof loop](/docs/proof-loop/) reports that the two names differ only in case.

## Values and expressions

| You can write | Example |
|---|---|
| Text in single quotes | `'BRONZE'` |
| Numbers and dates | `42`, `date '2026-01-31'` |
| Arithmetic and joining text | `total_cents / 100`, `name \|\| ' (old)'` |
| Comparisons | `=`, `<>`, `<`, `between`, `in (...)`, `like`, `is null` |
| Logic | `and`, `or`, `not` |
| Choices | `case when stock = 0 then 'OUT' else 'OK' end` |
| Functions | `upper`, `lower`, `trim`, `substring`, `length`, `coalesce`, `cast(x as date)`, `days(3)` |
| Other names of these functions | `ucase`, `lcase`, `substr`, `len`, `char_length`, `nvl`, `ifnull` |
| A value from another table | `(select max(id) from order_status)` |
| A check against another table | `exists (select 1 from orders o where o.customer_id = c.id)` |
| The next id | `next value for bookshop_seq` |
| The date and the time of now | `current_date`, `current_timestamp` |

Text needs single quotes. A word without quotes is a column name, so `code: OPEN` is reported as an unknown column.

A column whose name is a keyword is written in double quotes: `"current_date"` is a column, `current_date` is today.

### Other names of functions

If you know another database, you may write the name you know. `nvl(note, '')` and `ifnull(note, '')` mean `coalesce(note, '')`; `len` and `char_length` mean `length`; `substr` means `substring`; `ucase` and `lcase` mean `upper` and `lower`.

- A name is written into the database as the function that is nearest to it. PostgreSQL has `substr` and `char_length`, so they stay; the others become the function of their main name.
- For the [guard of released snippets](/docs/fixing-mistakes/) a name is what you wrote. Changing `coalesce` to `nvl` in a released part is an edit like any other.
- The editor offers these names marked as aliases.
- `mig make` writes the spelling that your snippets use most. A project that writes `nvl` gets `nvl` in generated parts.

## Your snippets keep their meaning

A snippet you write today is run by databases for years. An update of MIG-Ace therefore never changes what a released statement does: the same statement keeps producing SQL with the same effect.

MIG-Ace also keeps a checksum of every part, to notice when a released part was edited. The checksum looks only at what you wrote, not at how it is formatted: white space, comments and the case of keywords do not count. It carries the version of its rule, as in `v1:9f3e…`, and a rule is never changed afterwards. An update of MIG-Ace therefore never makes an untouched part look changed.

## What the statement language leaves out

- Joins in `update` and `delete`. Use a subquery, as in the `link-status` example.
- `select` with joins or grouping.
- Anything specific to PostgreSQL, such as special index types.

For these, use [native SQL](/docs/native-sql/). MIG-Ace tells you when a statement belongs there.
