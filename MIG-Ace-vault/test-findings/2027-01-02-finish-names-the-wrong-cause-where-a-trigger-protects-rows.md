---
type: finding
date: 2027-01-02
commit: 6ae7842b (product as of 9ff06c15)
spec: T10 (renames)
severity: misleads
status: in a spec
---

# Where a trigger protects rows, `finish` of a rename names the wrong cause, and the way that it tells does not work

## What I did

A book that is archived may not change. The trigger gives back null, so PostgreSQL leaves the row as it is, without an error:

```sql
create function keep_archived() returns trigger language plpgsql as $$
  begin if old.archived then return null; end if; return new; end $$;
create trigger keep_archived before update on book for each row execute function keep_archived();
```

`book.isbn` becomes `code` in a rolling upgrade. One book is open, two are archived. The trigger is one of the host; a rule `do instead nothing` was played as well.

## What I saw

The proof is green, since it does not know the trigger. The copy of `start` passes the two archived rows by, and `start` ends with 0 without a word. `finish` stops, which is right:

```text
in 2 rows of the table the columns isbn and code differ. Something wrote between the phases without the trigger that keeps
them the same, as replication does and a load with the triggers off. … Make them the same in those rows and run the phase
finish again.
```

Nothing wrote between the phases. And `update book set code = isbn where code is distinct from isbn` changes no row, for the same trigger, again without an error. `finish` stops as before, and the host is in a circle.

With the trigger switched off for the update, `finish` goes, and every value is there. With the rule I tried only the switch of a trigger, which does not help there.

With the same trigger in `schema/` the proof is red with the same sentence, so the developer hears it before a customer.

## What I expected, and why

That `start` says it, where the copy happens: it knows how many rows it wanted to change and how many it changed. Or one more half sentence in the message of `finish`: "or a trigger or a rule of the table keeps these rows from being changed".

## How often

Every time.

## Beside it: a copy of one's own

In a project without rolling upgrades, `update book set code = isbn` and then `drop column isbn` lose the values of the archived rows, with a green proof, also with the trigger in `schema/`. That is the developer's own statement, and the page on moving columns says what to do: `verify-after` on the copy. I played it, and it stops in the proof and on the server. No finding, but the trigger that gives back null would be a good example for that page.

## The scenario as data

`MIG= RUNNER= node tests/field/values/rows-that-a-trigger-protects.mjs`
