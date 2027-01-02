---
type: finding
date: 2027-01-02
commit: ed52a4aa (product as of cbb2bd7)
spec: T10 (renames), T9
severity: loses or damages data
status: corrected
---

# A rename in a rolling upgrade takes an exclusion constraint away, and that is proven: a room can be booked twice

## What I did

The rule of PostgreSQL that no room is booked twice, in a project with rolling upgrades:

```sql
create table booking (
  id bigint primary key,
  days int4range not null,                       -- next release: nights
  constraint no_room_twice exclude using gist (days with &&)
);
```

The column gets another name. The snippet is the one of `mig make`, with its `todo` confirmed:

```yaml
- booking-rename-column-days:
    column-rename: { table: booking, from: days, to: nights }
    new-column:
      - alter table booking add column nights int4range not null
```

## What I saw

`mig make` does not say that the rule is missing from the list. `mig test`: **"Proven with 1 baseline and 1 walk of a rolling upgrade."**, without a warning. On a server with PostgreSQL 18:

| | A second booking of the same night |
|---|---|
| before | refused |
| between `start` and `finish` | refused |
| after `finish` | **taken** |

The constraint is gone with the old column. `schema/` still has it, so a new installation refuses what an upgraded one takes. Without rolling upgrades the rename is one statement of PostgreSQL, and the rule stays.

## What I expected, and why

That a rename takes along what the column had, or says what it cannot take. For unique rules, checks, foreign keys and indexes `mig make` writes the line. That the proof [does not compare exclusion constraints](2026-12-31-proof-is-silent-about-objects-it-does-not-compare.md) is known and in a spec. This is more than a difference that nobody sees: a protection that the customer has goes, by a part that MIG-Ace wrote.

## How often

Every time.

## The way out

It is proven, and the server has the rule afterwards: a part behind the rename,

```yaml
- rule:
    phase: finish
    native:
      postgresql: alter table booking add constraint no_room_twice exclude using gist (nights with &&)
```

Under `new-column` such a line is an error. But one has to know that the rule is lost.

## What I think the cause is

`mig make` writes the list from the model, and the model has no exclusion constraints. Until it has them, `column-rename` could ask `pg_constraint` at the start of the run, in the proof as at a customer, for a constraint of the type `x` on the old column, and stop, as it does for a foreign key of another table.

## Beside it: a column that a computed one is made of

`twice integer generated always as (price * 2) stored`, and `price` becomes `cents`. `mig make` writes the rename and a second part with a `todo`: "PostgreSQL cannot change in place how book.twice is computed … remove the column and add it again".

- With the application stopped this part is not needed. PostgreSQL changes the expression with the rename, and without the part the proof is green. Who follows the `todo` writes the whole table again for nothing.
- In a rolling upgrade the rename cannot drop `price` in `finish`, as `twice` depends on it. What goes: `twice` is dropped in `finish` in a snippet of its own in front, and added again behind the rename. In one snippet it does not go, since the parts of the phase start must stand first.

## The scenario as data

`MIG= RUNNER= node tests/field/make/rename-loses-the-exclusion.mjs`, and `tests/field/make/rename-of-a-special-column.mjs` for 24 kinds of a column that is renamed, both ways.
