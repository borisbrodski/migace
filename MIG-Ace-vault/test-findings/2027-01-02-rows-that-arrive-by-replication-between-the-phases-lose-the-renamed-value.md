---
type: finding
date: 2027-01-02
commit: 1008808 (product as of 23f15b5)
spec: T10 (renames), T3
severity: loses or damages data
status: in a spec
---

# Rows that arrive by replication between the phases of a rename lose the value, and `finish` says nothing

## What I did

The bookshop with rolling upgrades, `book.isbn` becomes `code`, the snippet of `mig make`, "Proven". A branch gets its books from the head office by logical replication (PostgreSQL 18, a real publication and subscription). Between `start` and `finish` the head office adds the book 3 and corrects the number of book 1:

```sql
insert into book (id, isbn) values (3, 'c');
update book set isbn = 'a2' where id = 1;
```

## What I saw

| Written between the phases by | `isbn` / `code` before `finish` | `finish`, `check` | `code` afterwards |
|---|---|---|---|
| an ordinary session (the measure) | 1 = a2 / a2, 3 = c / c | 0, 0 | 1 = a2, 3 = c |
| **logical replication** | 1 = a2 / **a**, 3 = c / **empty** | 0, 0 | **1 = a, 3 = empty** |
| **a load with `session_replication_role = replica`** | the same | 0, 0 | **the same** |
| **a load between `disable trigger user` and `enable trigger user`** | the same | 0, 0 | **the same** |

The old column goes in `finish`, so the values `a2` and `c` are gone for good. The dry run of `finish` says nothing.

Where the column is mandatory nothing goes wrong in silence: the row is refused, "null value in column "code" of relation "book" violates not-null constraint". But then the replication of this database stands still from `start` on.

**The same by a trigger of the host that corrects a value.** PostgreSQL fires the triggers of a table in the order of their names. A host has one that writes `isbn` in small letters, `new.isbn := lower(new.isbn)`. The older version writes `A2` between the phases:

| Name of the trigger | `isbn` / `code` before `finish` | `code` afterwards |
|---|---|---|
| `book_clean`, before `mig_sync_…` | a2 / a2 | a2 |
| **`tidy`, behind it** | a2 / **A2** | **A2** |

The corrected value goes with the old column, and the dry run of `start` does not name the trigger. Triggers of the application in `schema/` that treat both names are right under either name.

## What I expected, and why

"What is written is what arrives" (Zero downtime). PostgreSQL does not fire an ordinary trigger for a row that a subscription applies, and the trigger of the rename is an ordinary one. The host does not know that there is a trigger, and the developer does not know that there is a subscription. In the state before `finish` everything needed is still there: both columns, with two different values.

## How often

Every time, for every row that is written so between the two phases. They can lie days apart.

## The way out

`alter table book enable always trigger mig_sync_…` between `start` and the first such write. Then nothing is lost, and a mandatory column is filled too. I played this with `session_replication_role = replica`, which is the role that a subscription works in, and not once more with the subscription itself. It does not help where a load switches the triggers off.

## What I think the cause is

`migql/generators/postgresql/rename-in-phases.ts`: `create trigger … before insert or update`, without `enable always`, and the step of `finish` drops the old column without a look whether the two columns are still the same.

The look is the one that helps in every case: `finish` counts the rows in which the two differ, and where there are any it stops before it drops something, and names how many. Which value is the right one it cannot know, since each version may have written. `enable always` at `start` would let the difference not arise for replication.

## The scenario as data

`MIG= RUNNER= node tests/field/values/rows-that-pass-the-trigger.mjs` and `tests/field/values/trigger-behind-the-mirror.mjs`

**Tried again on 0b0a33b7 (with 9ff06c15), 2027-01-02:** right where the writes have ended before `finish`. With logical replication, both kinds of load and the trigger of the host, `finish` stops, says in how many rows the columns differ, and keeps both. A host who follows the sentence (`update book set code = isbn where code is distinct from isbn`) gets through with the next `finish`, and every value is there. The look costs nothing that an application notices: with 1,000,000 rows `finish` took 0.85 s in all, and the longest write during it was 205 ms against 255 ms before it, one play.

**One gap is left, and it loses the value as before.** The step counts first and takes the lock of the table after that. A replicated transaction that is open during the count is not seen by it. `finish` then waits for the table, the transaction commits, and the step drops the column:

| The replicated write | `finish` | `code` afterwards | |
|---|---|---|---|
| commits three seconds later | 1, "the columns … differ" | nothing dropped | 5 of 5 |
| **commits while `finish` waits for the table** | **0** | **1 = a, 3 = empty** in place of a2 and c | **5 of 5** |

In the first line the step gets no lock in half a second, and its next try counts again. So what matters is a transaction that ends within that half second, which is what the short ones of a replication do. Here the write ends at the worst moment on purpose; how often it happens by itself I did not measure. Taking the lock before the count closes it: the step needs the lock anyway, and the count of a million rows took about 0.2 s.

The dry run of `finish` still says "1 part would run" where the run will stop.

Played by `tests/field/values/written-while-finish-looks.mjs` and `tests/field/values/finish-looks-at-every-row.mjs`.
