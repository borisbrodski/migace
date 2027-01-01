---
type: finding
date: 2026-12-31
commit: 0bb042b (product as of 0bb042b)
spec: T7
severity: disturbs a running application
status: in a spec
---

# A new table that refers to an old one stops the old version from deleting, and all is proven

## What I did

A table `shipment` comes with a release. Its foreign key points to `orders`, which was there before. Then a rolling upgrade, in two forms:

1. The split of the page *Moving columns to another table*: `start` copies a row into `shipment` for each order.
2. No copy: the new version writes the first shipment itself.

Between the phases the old version deletes an order, as it always could: `delete from orders where id = 1`.

## What I expected, and why

*Zero-downtime changes*, "Which changes are safe", first line of the table: "Add a table | yes", the old version keeps working.

## What I saw

`mig test` says "Proven", in both forms. The old version gets:

```text
ERROR: update or delete on table "orders" violates foreign key constraint "fk_shipment_order" on table "shipment"
```

- **After the copy, no order at all can be deleted** by the old version, from `start` until its last instance is gone.
- Without the copy it is every order for which the new version has written a shipment.

The old version does not know the table and cannot delete the row there first.

| What I tried | Result |
|---|---|
| The reference with `on delete cascade`, in `schema/` and in the part | **works**: proven, and the order goes with its shipment |
| The reference added in `finish` | **worse**: proven, the delete goes through, its shipment is left alone, and then **`finish` stops** at `insert or update on table "shipment" violates foreign key constraint`, when the old version is gone already |

## How often

Every time: PostgreSQL 18 and 15.

## What I think the cause is

The comparison asks whether the old version can still insert and update. It has no question about a delete. A foreign key of a **new** table to a table of the old release, with `no action` or `restrict`, takes something from the old version, and the comparison sees such a key: it is the shape of the schema, no play is needed.

An error would be too much, since many applications never delete such a row. A warning at the part, with `on delete cascade` as the cure, would have told me. The first line of the table on the page needs the same condition.

## The scenario as data

`node tests/field/values/both-write.mjs split-and-the-old-version-deletes new-table-and-the-old-version-deletes split-and-deletes-cascade split-and-deletes-reference-in-finish`
