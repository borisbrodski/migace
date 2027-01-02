---
type: finding
date: 2027-01-02
commit: 0ad5a5de (product as of 9ff06c15)
spec: T10 (renames)
severity: rough
status: in a spec
---

# Two renames in one rolling upgrade get the same trigger name: `order_item.price` and `order.item_price`, and names in Cyrillic

## What I did

A project with rolling upgrades. One release renames `order_item.price`, and `item_price` in the table `order`, each with a `column-rename`.

## What I saw

The proof is red in the walk, and `start` on a server stops the same way:

```text
ERROR: function "mig_sync_order_item_price" already exists with same argument types
```

The name is the prefix, the table and the column with a `_` between them, and both renames come to the same one.

**The same with names that are not long, in a script whose letters take two bytes.** One table, two columns renamed in one release:

| Table | Columns | Name of the trigger |
|---|---|---|
| `заказ_клиента` | `адрес_доставки_первый`, `адрес_доставки_второй` | both `mig_sync_заказ_клиента_адрес_доставки_` |
| `история_адресов_доставки_клиента` | `улица_и_дом_первый`, `улица_и_дом_второй` | both `mig_sync_история_адресов_доставки_кли` |

In the first the name has 44 characters, so it gets no checksum, and PostgreSQL cuts it at 63 bytes. In the second it gets one, which PostgreSQL cuts off. One such column alone goes, and is right at the end.

## What I expected, and why

Two names, or a sentence that says which two renames meet. The message names a function that the developer never wrote. Nothing is lost, and the proof says it before a customer meets it.

## How often

Every time for such a pair. The one with `order` is rare; in Cyrillic or Greek two columns with the same beginning are enough, and a script with three bytes for a letter gets there sooner. I did not play the two renames in two releases that one customer takes in one `start`; the same is likely there, and then the first release is out already.

## What is right

Names that PostgreSQL would cut off at 63 bytes end with a checksum, so they stay apart. Right on PostgreSQL 18, with writes of both versions between the phases and nothing left afterwards: a long table with two columns, two long columns that differ only in their last character, two long tables that differ at their end, umlauts at the place of the cut, and new names of 63 bytes.

## What I think the cause is

`syncName` in `migql/generators/postgresql/rename-in-phases.ts` takes the checksum only for a name that is too long. It counts characters (`full.length <= 56`, `slice(0, 47)`), and PostgreSQL counts bytes. Counted in bytes, and with the checksum where another rename of the plan has the same name, they stay apart.

## The scenario as data

`MIG= RUNNER= node tests/field/values/two-renames-with-long-names.mjs`
