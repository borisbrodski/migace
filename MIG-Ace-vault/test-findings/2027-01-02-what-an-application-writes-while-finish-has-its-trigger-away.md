---
type: finding
date: 2027-01-02
commit: d38c2620 (with the correction dc83d951)
spec: T10, a retry with more around it
severity: loses or damages data
status: in a spec
---

# A proven rolling upgrade: `finish` takes a trigger away while the application writes, and what the trigger had to do for these writes is missing for good

## What I did

A bookshop with `ha.enabled` keeps every price in `price_history`, by a trigger. Release 1.1.0 drops `book.isbn` in the phase `finish`. The trigger named both columns and names one afterwards, and it changes in `finish`, as *Zero-downtime changes* offers it:

```sql
-- 1.0.0
create trigger keep_price after update of price, isbn on book for each row execute function keep_price();
-- 1.1.0
-- @migace phase finish
create trigger keep_price after update of price on book for each row execute function keep_price();
```

```yaml
  - gone:
      phase: finish
      do: alter table book drop column isbn
  - titles:
      phase: finish
      do: update book set title = upper(title) where title is not null
      batch: 2000 by id
```

200,000 books. `mig test` is **green**. `start`, then `finish`, while the application changes the price of one book again and again, each change a transaction of its own that also notes the price in a table `written`. At the end I look for every noted price in the history.

## What I saw

| | Prices written | Not in the history |
|---|---|---|
| with the part `titles` behind the drop, seven runs on PostgreSQL 18 and 15 | 180 to 320 | **32 to 140, in every run** |
| the drop alone, seven runs | 160 | 0 in six runs, **1** in one |
| a trigger that names no column (`after update on book`), four runs | 160 to 220 | 0 |
| the trigger without the line for `finish`, so that `start` replaces it, two runs | 160 and 180 | 0 |

`finish` ends with 0. No write of the application fails. The run says:

```text
part gone: the trigger keep_price on book names a column that this part changes. It goes for a time, and the one of schema/ is created
again at the end of the run.
trigger keep_price on book: created
```

It does not say that the writes in between went without it, and nobody can tell afterwards which ones they were.

## What I expected, and why

In a rolling upgrade the application runs during both phases; that is their purpose. So a trigger may not be away in a moment that others can see. The part that needs it away runs in a transaction: the trigger can go, the column can go, and the trigger of `schema/` can come back before the same transaction ends. The lock that the part takes keeps every writer out until then. For a trigger of 1.1.0 that fits the table right after the part, as here, nothing stands against it.

Where that does not go, a red proof, or a stop, is better than this. So it is with a view and with a function in the form `begin atomic` that reads `isbn`: I tried both with the same drop, and the proof is red, "has another definition than in the release 1.0.0".

## How often

With a part behind it that takes half a second: every time. The gap is as long as everything between the part and the end of the run: a large index or a copy makes it minutes or hours.

It needs a trigger that names the column in `finish`, which means the line `-- @migace phase finish`. Without rolling upgrades the application stands still, and there is no gap, unless the run stops: see [The trigger stays away after a stop](2027-01-02-trigger-that-a-run-takes-away-stays-away-after-a-stop.md).

Here it is a history. Where the trigger checks a rule or keeps a sum, the same gap leaves wrong rows.

## Before the correction

By [the finding that it corrects](2027-01-02-column-that-a-trigger-names-cannot-go-and-no-way-is-left.md) a part that met such a trigger stopped. I did not play this scenario with the product of before.

## The way out

Leave the line out, so that the trigger changes in `start`. Then nothing was lost of what the new version writes; what the old version writes to `isbn` between the phases no longer fires it.

## The scenario as data

`TAG=yes MIG= RUNNER= node tests/field/values/written-while-the-trigger-is-away.mjs`; without `TAG` for the way out. `CHANGE=wider` is a wider type in `finish`: the same gap, but the proof refuses that change.
