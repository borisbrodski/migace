---
type: finding
date: 2027-01-02
commit: 780c77a (product as of bcb7ebe)
spec: T10 (renames), T3
severity: breaks an upgrade
status: corrected
---

# With rolling upgrades a column that a trigger names cannot be renamed: the proof is red, and a run in one go stops half-way

## What I did

A history of prices, in a project with `ha.enabled`. `book.price` becomes `amount`, and `schema/` has the function and the trigger with the new name:

```sql
create trigger keep_price after update of price on book for each row execute function keep_price();   -- 1.0.0
create trigger keep_amount after update of amount on book for each row execute function keep_amount(); -- 1.1.0
```

The snippet is the one of `mig make`, a `column-rename` with its `new-column`.

## What I saw

| | |
|---|---|
| `mig test`, the walk of the rolling upgrade | proven |
| **`mig test`, the baseline** | **red**: "cannot drop column price of table book because other objects depend on it" |
| `migace-runner start`, then `finish` | right, 0 and 0 |
| **`migace-runner migrate`**, the whole upgrade in one run | **stops** with the same error, also when it is run again. The table then has both columns, and `check` of 1.0.0 ends with 1 |
| `start` and `finish` after that stop | right, 0 and 0 |
| the same project without `ha.enabled` | proven, and right on the server |

The same with `when (old.price is distinct from new.price)` in place of `update of`, and with a trigger that keeps its name.

No way that I tried is proven:

- a native part that drops the trigger first: refused, "Views, functions, procedures and triggers belong in schema/";
- `-- @migace phase finish` above the new trigger: the same red;
- the function of before left in `schema/`: the same red.

A trigger that looks at the column only in its body is proven, and goes.

## What I expected, and why

That both ways to the release go, or neither. In the phase `finish` the objects that `schema/` no longer has are dropped before the parts. In the whole run the rename drops the old column while the old trigger is still there. The developer sees a red proof for a change that their customers could make in two phases, and a customer who takes the application down and runs `migrate` stays in the middle.

## How often

Every time.

## What a host can do

`start` and then `finish`, also after the stop.

## Beside it: what the history has between the phases

Played with `start` and `finish` on PostgreSQL 18. One change by each version between the phases:

| The trigger | Change by 1.0.0 (`price`) | Change by 1.1.0 (`amount`) |
|---|---|---|
| `update of`, a new name for the new trigger | once | once |
| **`update of`, the same name** | **not at all** | once |
| `when (old.… is distinct from new.…)`, or a look in the body, a new name | **twice** | **twice** |

PostgreSQL fires `update of amount` only where the statement itself names `amount`, and the older version names `price`; that the trigger of the rename fills `amount` does not count. The warning about `ha.triggers.allowed` says that only the author knows whether a trigger is right for both, so this is no defect of the proof. But nobody guesses it. The section "Triggers" of `zero-downtime.md` could say it: in a release that renames a column, give a trigger with `update of` a new name, and both versions are in the history once.

## What I think the cause is

The plan of a whole run takes the objects that are no longer in `schema/` away behind the snippets, the plan of `finish` before its parts.

The same root without rolling upgrades, for a column that goes or gets a wider type: [no way is left](2027-01-02-column-that-a-trigger-names-cannot-go-and-no-way-is-left.md).

That the message does not name the trigger is [known](2026-12-31-failed-part-does-not-say-what-uses-the-column.md).

## The scenario as data

`MIG= RUNNER= node tests/field/values/trigger-of-one-column.mjs`

**Tried again on 6dca18f0, 2027-01-02:** right, on PostgreSQL 18 and 15. With `update of` and with `when`, the proof is green, and `migrate` in one run, `start` and then `migrate`, and `start` and then `finish` all end with 0, with the same rows, the new trigger alone, a history that goes on, and a `check` that passes. What the history has between the phases is as in the table above, for the page to say.
