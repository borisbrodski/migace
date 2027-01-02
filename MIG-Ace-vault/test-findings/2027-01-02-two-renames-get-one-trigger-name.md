---
type: finding
date: 2027-01-02
commit: 0ad5a5de (product as of 9ff06c15)
spec: T10 (renames)
severity: rough
status: new
---

# Two renames in one rolling upgrade get the same trigger name where table and column meet: `order_item.price` and `order.item_price`

## What I did

A project with rolling upgrades. One release renames `order_item.price`, and `item_price` in the table `order`, each with a `column-rename`.

## What I saw

The proof is red in the walk, and `start` on a server stops the same way:

```text
ERROR: function "mig_sync_order_item_price" already exists with same argument types
```

The name is the prefix, the table and the column with a `_` between them, and both renames come to the same one.

## What I expected, and why

Two names, or a sentence that says which two renames meet. The message names a function that the developer never wrote. Nothing is lost, and the proof says it before a customer meets it.

## How often

Every time for such a pair, and a pair like this is rare. I did not play the two renames in two releases that one customer takes in one `start`; the same is likely there, and then the first release is out already.

## What is right

Names that PostgreSQL would cut off at 63 bytes end with a checksum, so they stay apart. Right on PostgreSQL 18, with writes of both versions between the phases and nothing left afterwards: a long table with two columns, two long columns that differ only in their last character, two long tables that differ at their end, umlauts at the place of the cut, and new names of 63 bytes.

## What I think the cause is

`syncName` in `migql/generators/postgresql/rename-in-phases.ts` takes the checksum only for a name that is too long. With it in every name, or where another rename of the plan has the same one, the two stay apart.

## The scenario as data

`MIG= RUNNER= node tests/field/values/two-renames-with-long-names.mjs`
