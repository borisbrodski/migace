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

**Tried again on 31e7490, 2027-01-02:** the loss is gone. The proof is red, `start` stops at its first step with a clear sentence, and a second booking of the same night is refused before, during and after. Where the column stands only in an expression (`int4range(room, room, '[]') with =`) or in the condition (`where (not cancelled)`) of the constraint, the new check does not see it, but PostgreSQL does: "cannot drop column … because other objects depend on it". The proof is red there too, and nothing is lost. Without rolling upgrades the rename goes as before.

Two things are left:

| | What I saw |
|---|---|
| **The good way out is closed too.** The rename, and behind it a native part of `finish` that adds the constraint again (above, under "The way out"), was proven and had the old rule in force until `finish`. | Refused now with the same sentence. What is still proven: a native part drops the constraint in `start`, and another adds it in `finish`. **Between the phases a room can then be booked twice**, and the rule cannot come back in `finish` where that happened. The sentence offers only the stop of the application. |
| **A constraint that the host added** and the developer does not know | The proof is green, the dry run of `start` says nothing, and `start` stops at the host. That it stops is right; the dry run names an index or a policy of somebody else, so it could name this. |

For the first one, a line `exclude …` under `new-column` would be the best answer. A smaller one: let the rename through where a later part of the same snippet adds an exclusion constraint to the new column. Played by `tests/field/make/rename-and-the-exclusion-again.mjs`.
