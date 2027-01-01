---
type: finding
date: 2027-01-01
commit: 1be5f25
spec: T10
severity: loses or damages data
status: corrected
---

# From one table to joined tables: the copy that `mig make` proposes makes every payment a card and cash, and the kind is dropped before

## What I did

Another strategy of inheritance, `SINGLE_TABLE` to `JOINED`, for `Payment` with `Card` and `Cash`. `mig make`, and the two proposed statements where the two `todo` say. `mig test`, the release, the upgrade of a database with 1,200 payments on PostgreSQL 18, the application of the new release.

## What I expected, and why

A `todo` that gives a statement gives one that is right for the ordinary case, or says what it leaves out.

## What I saw

The parts of `mig make`, in this order:

```yaml
  - payment-drop-payment-dtype-check
  - payment-drop-column-dtype            # the kind of each payment goes here
  - payment-drop-column-digits           # todo: … "insert into card (id, digits) select id, digits from payment"
  - payment-drop-column-till             # todo: … "insert into cash (id, till) select id, till from payment"
```

Both followed: "Proven with 1 baseline". Then each payment has a row in `card` and one in `cash`:

```text
the new version reads what the one before wrote: Cash: a row is missing: 415 times, such as Cash#4
delete Cash: ERROR: update or delete on table "payment" violates foreign key constraint … on table "card"
```

Hibernate reads every payment as a card, and no payment can be deleted any more. Which payment was cash stood in `payment.dtype`, and that column went two parts earlier, without a `todo`. Only a backup knows it.

## How often

Always, for each hierarchy that goes from one table to joined ones. More generally, for every move where not all rows of the old table belong into the new one.

What is right is easy, once one knows it: the copies with `where dtype = 'Card'` and `where dtype = 'Cash'`, and both before the part that drops `dtype`.

## What I think the cause is

The copy is made from the names of the columns alone. Two things in the schema say more:

- a column goes from the same table in the same snippet and gets no `todo`. When one of the columns that go is moved, the others may be what decides which rows to move, and the sentence could name them: "payment also loses dtype, in a part before this one. If not every row belongs into card, choose the rows with it and put the copy before that part";
- one table loses its columns to **two** new tables with the same key. Then a copy of all rows into both is never what somebody wants.

## The scenario as data

`tests/field/first-hour/year/entity-single-table-to-joined/`, or

```sql
create table payment (id bigint primary key, dtype varchar(31) not null check (dtype in ('Card','Cash')), cents bigint, digits varchar(4), till varchar(50));
-- next release
create table payment (id bigint primary key, cents bigint);
create table card (id bigint primary key references payment, digits varchar(4));
create table cash (id bigint primary key references payment, till varchar(50));
```

**Tried again on 788737a, 2027-01-01:** right. The `todo` now says that "a copy of every row into each of them is hardly meant", and that `dtype` may tell which rows belong where, and `dtype` goes behind both copies. With that condition `entity-single-table-to-joined` is right with the application stopped, 5,166 values.
