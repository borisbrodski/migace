---
type: finding
date: 2027-01-01
commit: 5e95012 (product as of b268470)
spec: T11, advanced scenarios
severity: loses or damages data
status: in a spec
---

# A rolling rename of a column that a trigger of the application writes: inserts fail or values get lost, and the name of the trigger decides

## What I did

The bookshop fills `customer.sort_name` with a trigger, `before insert or update`: `new.sort_name := lower(new.name)`. Release 1.1.0 renames the column to `name_key` with `column-rename`, in a project with rolling upgrades. As *Views, functions and triggers* says, the new function has a new name, the function of before stays in `schema/`, the trigger runs the new one, and it is on the list `ha.triggers.allowed`. `mig test` proves it. Then `start`, a few writes of both versions, `finish`.

Once with the trigger called `a_fill`, once with `trg_fill`. Nothing else is different.

## What I expected, and why

*Zero-downtime changes*, "Renaming a column": "A trigger of MIG-Ace keeps both in step: a write to `mail` by version 1.2.0 also arrives in `email`, and the other way round." And: "Both columns can be mandatory. Each version inserts with its own column only, and the trigger fills the other one before the database checks the rule."

## What I saw

`mig test`: proven, with no word about the trigger. Between `start` and `finish`:

| Trigger | The column | `insert into customer (id, name) …`, old and new version | After `finish` |
|---|---|---|---|
| `a_fill` | mandatory | goes | right |
| `trg_fill` | mandatory | **fails for both versions** | a row that the old version changed has the value of before |
| `trg_fill` | optional | goes | **empty** in rows inserted between the phases, the value of before in changed ones |

```text
ERROR:  null value in column "name_key" of relation "customer" violates not-null constraint
```

The value can also differ without being empty. A trigger `trg_small_letters` writes `mail` in small letters, and `mail` is renamed to `email` (proven too):

| | The old version wrote | and reads | After `finish` |
|---|---|---|---|
| insert | `Ben@Example.com` | `ben@example.com` | `Ben@Example.com` |
| update | `Anna2@Example.com` | `anna2@example.com` | `Anna2@Example.com` |

Whether the trigger is replaced in `start` or, by `-- @migace phase finish`, in `finish` decides which column is the wrong one:

- **Replaced in `finish`:** the new column is wrong, and the old one is dropped, so the wrong value is the one that stays. That is the loss.
- **Replaced in `start`:** the old column is wrong: the old version does not find what it just wrote, and nothing is lost at the end.

With a mandatory column, the inserts fail in both forms.

The commonest trigger of all is of this kind: `new.updated_at := now()`. When `updated_at` itself is renamed, a write of the old version between the phases does not bring its time to the new column.

## How often

Every time. `trg_fill` with a mandatory column: two forms, twice on PostgreSQL 18.4 and once on 15, and once more in the first run. `a_fill` was right each time. The same rename with the application stopped is right.

## What I think the cause is

PostgreSQL fires the `before` triggers of a row in the order of their names. `mig_sync_customer_sort_name` comes before every trigger from `mig_t…` to `z…`, such as `trg_…`, `set_updated_at` or `update_…`. It compares and copies, and then the trigger of the application changes one of the two columns, which nobody carries over any more.

If the trigger of MIG-Ace fired last, it would see what the others made of the row, and as far as I see all cases above would be right. A name that sorts last would do it. Where that cannot be promised, `mig test` or `start` can look for another `before` trigger for rows on the table whose name sorts later.

The page knows that triggers fire for the copy ("Three things to know"), and decision 67 leaves them on. This is something else: it is about the writes of the application, and nothing on the page warns of it. The proof cannot see it, because a test row gives every mandatory column a value of its own.

It is near the finding of [two renames in one upgrade](2026-12-31-two-renames-in-one-upgrade-lose-values.md): there two triggers of MIG-Ace stood in the wrong order, here it is one of MIG-Ace and one of the application.

## The scenario as data

`tests/field/stories/filled.mjs`, eight forms; `NAMES=trg_fill node … mandatory` for the smallest. The small letters: `tests/field/stories/renames.mjs "own trigger"`. The time: `tests/field/stories/touched.mjs`.

**Met again on a5dc7ec5, 2027-01-02:** since 9ff06c15 `finish` stops where the trigger left the two columns different, so the wrong value is no longer kept in silence. But where the trigger sets the renamed column for every update, the copy itself makes them differ: no upgrade of such a table ends, and the old times are overwritten by then. And the proof sees it only by luck with `clock_timestamp()`: [The proof of a rename is decided by the clock](2027-01-02-proof-of-a-rename-is-decided-by-the-clock.md).

**Tried again on 9e1d2102, 2027-01-02,** with bd006598, which names the criterion M7.40-AC-16: right. `filled.mjs`: 0 of 8 forms not as expected, `trg_fill` with a mandatory column included. The small letters: both right. A trigger whose name sorts still later (`~z_small`, `übersetzt`, `имя`), of the product or of a host, stops `start` before the table has a second column, and names itself; one that a host makes between the phases stops `finish`, and no value is lost (`triggers-that-sort-behind.mjs`, 15 plays). One small rest: for such a trigger of a host the dry run of `start` ends with 0.

**And the trigger of the old name, on 9e1d2102, 2027-01-02:** one project, its release 1.1.0 built by 8cfdb908 (`mig_sync_…`) and again by this product (`~mig_sync_…`), and 1.2.0 by this one, on PostgreSQL 18 and 15. After a `start` of the old script, a whole run of 1.2.0 takes the old trigger away, and every value written in between is there. A `start` and a `finish` of two different builds are refused in both directions, as the message says, with nothing lost and no row that differs. `tests/field/search/start-old-finish-new.mjs`, eight ways.
