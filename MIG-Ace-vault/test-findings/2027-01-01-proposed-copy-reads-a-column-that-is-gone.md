---
type: finding
date: 2027-01-01
commit: 1be5f25
spec: T10
severity: misleads
status: corrected
---

# The copy that a `todo` proposes reads a column that an earlier part has dropped

## What I did

An entity becomes an embedded value: `Address` with its own table goes, and `customer` gets `street` and `zip`. `mig make` writes its parts, the last with a `todo`. I put the proposed statement where the `todo` says: "A part before this one can copy them".

## What I expected, and why

That the statement runs there. *Moving columns to another table* shows this way, and for a join it is two words of work.

## What I saw

The parts that `mig make` wrote, in this order:

```yaml
  - customer-drop-column-home-id:
      do: alter table customer drop column home_id
  - address-drop-table:
      todo: … A part before this one can copy them, such as "update customer set street = (select o.street from address o where o.id = customer.home_id)". …
      do: drop table address
```

With the copy between the two:

```text
  ✗ 20270101-0637-customer, part copy-1 failed on baseline 1.0.0
    update customer set street = (select o.street from address o where o.id = customer.home_id)
    ERROR: column customer.home_id does not exist
```

The copy has to stand before `customer-drop-column-home-id`. Nothing is lost, the proof notices it; but a person who followed the sentence is told that the statement of MIG-Ace is wrong.

## How often

Each time a table is taken into the one that refers to it, which is how a reference to an address or a detail is built: the reference goes together with the table. Where the table that goes has the reference itself (`shipment.order_id`, the example of the manual), it works.

## What I think the cause is

The drop of the column and the drop of the table are ordered by what they depend on, and the copy is not thought of in that order. The `todo` belongs at the first part that takes away something that the copy reads, or the drop of the reference belongs behind the place of the copy.

## The scenario as data

`tests/field/first-hour/year/entity-entity-to-embeddable/`, or

```sql
create table address (id bigint primary key, street varchar(50));
create table customer (id bigint primary key, name varchar(50), home_id bigint unique references address);
-- next release
create table customer (id bigint primary key, name varchar(50), street varchar(50));
```

**Tried again on 788737a, 2027-01-01:** right. In `entity-entity-to-embeddable` the copy stands before the part that takes `home_id` away, and the proposal runs as it is written: `mig test` is green, and so are the upgrade and the start of the new version. Each address is at its own customer, checked by SQL for 200 customers, of which every third had none.
