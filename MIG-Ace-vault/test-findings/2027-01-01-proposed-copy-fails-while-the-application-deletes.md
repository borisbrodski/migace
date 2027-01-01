---
type: finding
date: 2027-01-01
commit: 6687ce2 (product as of c956427)
spec: T10
severity: breaks an upgrade
status: corrected
---

# The copy of a moved column stops `start` when the running version deletes a row meanwhile

## What I did

*Moving columns to another table*, the example with rolling upgrades, as the page prints it: `shipment` with a foreign key to `orders`, and in the phase `start` the copy

```sql
insert into shipment (order_id, ship_by) select id, ship_by from orders where ship_by is not null
```

`mig test` proves it. Then the release goes to a server with rows, PostgreSQL 18, while the version before deletes single orders, each in a transaction of its own. I met it first with Hibernate, `tests/field/first-hour/year/entity-secondary-table-added`, where the application did its ordinary work.

## What I expected, and why

`start` is the phase beside which the older version works. The page gives this copy for exactly that case.

## What I saw

```text
20270101-0721-shipment, part copy: FAILED: insert or update on table "shipment" violates foreign key constraint "shipment_order_id_fkey"
Stopped. Nothing after the failed part was run.
```

The message reads like wrong data, and there is none: every order that is in the table has a right row.

## How often

| Orders | Deletes a second | `start` failed | of these, a second `start` at once went through |
|---|---|---|---|
| 2,000 | 20 | 0 of 6 | |
| 100,000 | 1 | 0 of 10 | |
| 100,000 | 5 | 6 of 10 | 1 of 6 |
| 100,000 | 20 | 6 of 6 | 0 of 6 |
| 1,000,000 | 1 | 3 of 3 | 0 of 3 |

The deletes went on during the second `start`. The larger the table, the fewer deletes it takes, so a test installation does not show it and the large customer has it.

What was changed stays as it was: nothing is lost, the older version works on, and a repeated `start` in a quiet minute should go through.

## What I think the cause is

The `insert … select` reads the orders as they were when it began. The foreign key looks at each new row against the orders of now, and an order that was deleted in between is missing. That is how PostgreSQL works; the statement needs a lock on the rows that it reads:

```sql
insert into shipment (order_id, ship_by) select id, ship_by from orders where ship_by is not null for key share
```

With it `start` went through 6 of 6 times at 100,000 orders with 20 deletes a second, and 3 of 3 at a million with one. The price: a delete of an order that is already copied waits until the copy is done. I have not measured that wait.

Three places would need it: the page, the statement in the `todo` of `mig make` for a project with rolling upgrades, and MigQL, which refuses it today (`Unexpected "for". The value is complete before it.`), so that the part has to be a native one.

## The scenario as data

`tests/field/values/copy-race.mjs`; `ROWS`, `PER` (deletes a second) and `LOCK=1` (with the lock) are its options.

**Tried again on 22c694d, 2027-01-01:** right. With `for key share` no `start` failed: 0 of 42, at 100,000 and at 1,000,000 orders, with one order for each transaction and with several in any order from up to twelve sessions at once.

The price is measured now, with one order for each transaction. A delete of an order that is already copied waits for the rest of the copy:

| Orders | `start` took | The longest delete |
|---|---|---|
| 100,000 | 0.6 s | 0.3 s |
| 1,000,000 | 3.7 to 5.4 s | 3.4 to 4.7 s |

One session meets this once. The page says that such a delete waits; a number would help whoever has ten million rows.

**Where one transaction deletes several orders, the copy and the transaction can wait for each other.** The half second of a try ends that in favour of the application: the copy gives way, says "waiting for a lock", and begins again five seconds later. In five plays that kept every kind of error, 21,287 transactions, none was ended by a deadlock. At a million orders, with four sessions that delete three orders each, 6 of 22 starts needed more than one try; five of these took 9 to 12 s, and one took 32 s, which was longer than the deletes went on. With twelve sessions and five orders each, about 107 transactions a second together, 5 of 10 starts needed more than one try, and the longest took 17 s.

The example of the page still has what [[2026-12-31-new-table-stops-the-deletes-of-the-old-version]] tells: `fk_shipment_order` has no `on delete`, so between the phases the older version cannot delete an order that was copied. In this play about nine of ten deletes were refused after `start`. *Zero downtime* says it, *Moving columns* does not.
