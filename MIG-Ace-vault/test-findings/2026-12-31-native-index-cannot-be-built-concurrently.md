---
type: finding
date: 2026-12-31
commit: bd93ee9 (product as of 5874435)
spec: T9
severity: stops a developer
status: in a spec
---

# "Write `concurrently` yourself there": an index in native SQL cannot be built that way

## What I did

A project with rolling upgrades gets three ordinary indexes in `schema/102-indexes.sql`:

```sql
create index ix_orders_open on orders (created_at) where status = 'OPEN';
create index ix_customer_mail on customer (lower(email));
create index ix_book_stock on book (stock desc nulls last);
```

`mig make` writes a native part for each, because MigQL has no words for a condition, an expression or an order in an index:

```yaml
  - orders-add-ix-orders-open:
      doc: Adds the index ix_orders_open on orders.
      native:
        postgresql: create index ix_orders_open on orders using btree (created_at) where ((status)::text = 'OPEN'::text)
```

These parts run in the phase `start`, while the application writes, and hold every write to the table up until the index is built. So I did what the manual and the editor say.

## What I expected, and why

- `zero-downtime.md`: "An index in native SQL is sent as you wrote it: **write `concurrently` yourself there**".
- The warning of the editor (`migql/src/validation/migql-validator.ts`): "Native SQL is sent as it is written. **Write "create index concurrently"**, or build a unique index that way first and let the constraint take it with "using index"."

## What I saw

With `create index concurrently ix_orders_open …` in the native part, `mig compile` builds the script without a word, and `mig test` says:

```text
✗ 20270118-0903-orders, part orders-add-ix-orders-open failed on baseline 1.0.0
  ERROR: CREATE INDEX CONCURRENTLY cannot run inside a transaction block
```

The same in each walk of the rolling upgrade, in a project without rolling upgrades, and with the runner on PostgreSQL 18. I found no word in the manual with which a native part leaves the transaction.

So for such an index there are two ways, and neither is a good one: the plain form, which holds the writes up in the phase that is made for a running application, or an index by hand, outside MIG-Ace. **`do: create index concurrently …` works**, but only for an index of plain columns.

## How often

Every time. `mig test` finds it, so no database is harmed.

How long the plain form holds writes up depends on the table: at most 1.7 s for an index on a million rows [in my plays](t3-played.md), and it grows with the table.

## What I think the cause is

A native step is always sent inside the transaction of its part. The generator knows statements outside a transaction only from its own constructs (`-- outside transaction` in the vault's note on the generation).

Partial indexes and indexes on `lower(…)` are common in Hibernate projects, because the annotations cannot express them and people add them by hand.

## The scenario as data

A copy of `examples/bookshop` with `ha.enabled` (`tests/field/conditions/build.sh <folder>` makes one, `<folder>/project-ha`), the three lines above, `mig make`, the word `concurrently` in one part, `mig test`.
