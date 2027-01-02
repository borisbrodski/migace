---
type: finding
date: 2027-01-02
commit: cd615a33 (product as of eb9c6269)
spec: T9, T14
severity: breaks an upgrade
status: corrected
---

# A column that a trigger names with `update of` or `when` can neither go nor get a wider type, and there is no way at all

## What I did

An ordinary project, **without** rolling upgrades:

```sql
create table book (id bigint primary key, price integer, title varchar(40));
create function note_it() returns trigger language plpgsql as $$ begin return new; end $$;
create trigger t_note before update of price on book for each row execute function note_it();
```

In the next release `price` goes, and the trigger in `schema/` no longer names it. Or `price` becomes a `bigint`, and the trigger stays as it is. `mig make`, `mig test`, and the upgrade on PostgreSQL 18.

## What I saw

`mig make` writes the snippet and says nothing. Then:

```text
ERROR: cannot drop column price of table book because other objects depend on it
ERROR: cannot alter type of a column used in a trigger definition
```

The proof is red, and the run on a server stops in the same way.

| What names the column | The column goes | A wider type | Another name |
|---|---|---|---|
| a view, a view over a view | goes | goes | goes |
| a function with `begin atomic` | goes | goes | goes |
| **a trigger with `update of`** | **no** | **no** | goes |
| **a trigger with `when (old.price …)`** | **no** | **no** | goes |

(With rolling upgrades the third column is "no" too: [the rename](2027-01-02-rename-of-a-column-with-a-trigger-of-its-own-is-never-proven.md). There the drop goes in two phases and the wider type does not.)

## The ways that I tried for the column that goes

The page on views, functions and triggers says: "MIG-Ace does not take those away. PostgreSQL refuses the part … **Change it with a snippet first.**" The snippet is refused too:

| Way | Result |
|---|---|
| only the change in `schema/` | red, stops |
| a native part `drop trigger t_note on book` | error: "Views, functions, procedures and triggers belong in schema/: a run brings them up to date after the snippets" |
| `drop function note_it() cascade` | the same error |
| `alter table book drop column price cascade` | error: "Leave cascade out: a run drops the views of schema/ that block a change and creates them again" |
| a `do` block that puts the statement together | error: no parser can check it |
| a release before, 1.1.0, whose trigger names no column | the proof from the baseline 1.0.0 is **red**. A customer who takes 1.1.0 and then 2.0.0 gets there; **one who goes from 1.0.0 to 2.0.0 stops** |
| the same, with a baseline added at 1.1.0 | the same |

The run brings triggers up to date behind the snippets, and the snippet needs it before.

## What I expected, and why

What happens with a view: the run takes the trigger away before the part and creates it again at its end, from `schema/`. It knows the trigger, since it installed it. Or at least the way that the page names.

## How often

Every time. `update of` and `when` are the ordinary way to keep a trigger from firing for every write, and a wider number type is one of the most ordinary changes.

## What is left for a host

`drop trigger t_note on book` by hand, before the run or after the stop. The run then goes through, makes the trigger again from `schema/`, `check` is content, and a further run ends with 0. Played with the wider type. Every host of every installation has to do it, and the message names neither the trigger nor this way.

## What I think the cause is

What a run takes away before a part is views and routines (`migace_take_away`). In PostgreSQL the trigger hangs on the column in the same catalog, `pg_depend`.

## The scenario as data

`MIG= RUNNER= node tests/field/make/trigger-names-the-column.mjs` for the seven ways, `tests/field/make/what-hangs-on-the-column.mjs` for 30 pairs of a change and an object.

**Tried again on 6dca18f0, 2027-01-02:** right. With `update of` and with `when`, the column goes and gets a wider type, in the proof and on PostgreSQL 18, and the trigger is there afterwards and works. The customer who goes from 1.0.0 to 2.0.0 at once gets there too. The ways by hand are refused as before and are no longer needed. What is left around it has a finding of its own: [The trigger stays away after a stop](2027-01-02-trigger-that-a-run-takes-away-stays-away-after-a-stop.md).
