---
type: finding
date: 2027-01-01
commit: 9ad59eb
spec: T12, M7.39
severity: disturbs a running application
status: in a spec
---

# No build warns of a statement that blocks a table, and `using` is a way past the refusal of a type change in a rolling upgrade

## What I did

1. A project without rolling upgrades, and the example of *Zero-downtime changes*, section "Locks": `alter table … alter column price_cents type bigint`. `mig test`.
2. A project with `ha.enabled`, and the new `using` of MigQL with a conversion that keeps the type:

   ```yaml
   - a:
       do: alter table book alter column note type varchar(50) using upper(note)
   ```

   `mig test`, then the phase `start` with the runner on PostgreSQL 17 with a million small books, while one reader asked for one row again and again.

## What I expected, and why

1. What the section prints: "For statements it cannot make safe, it warns you in the build", with

   ```text
   locks
     ! 20260914-1100-item-price, part widen
       "alter table order_item alter column price_cents type bigint"
       rewrites the whole table and blocks it meanwhile.
       Measured on release 1.2.0: 4.1 s for 2.4 million rows.
   ```

   *Statements* says it too: "It can warn when a statement would lock a table for a long time."
2. At least that warning, and rather a refusal: a change of a type is refused in both phases today, and this statement does the same to the table.

## What I saw

1. "Proven with 1 baseline.", and no word about locks, in `mig test` and `mig compile`. `status.md` does not say that the warning is missing.
2. `start: 1 snippet, 1 part; 1.0.0 still works      ok`, and "Proven with 1 baseline and 1 walk of a rolling upgrade." No warning. In the run, PostgreSQL rewrote the table (`relfilenode` 16505, then 16578). The longest read of a single row waited **661 ms**; without the run it is 2 ms. It grows with the table. `lock_timeout` does not help: it limits how long the run waits for its lock, not how long it holds it.

The one place that says it is the comment in the script, for the administrator: "a new type rewrites the table and its indexes unless the old values fit as they are". The developer who could still change it sees it only when they hover over the part.

The comparison with other tools says it as well: "Warnings about long table locks: Yes, with measured durations", in a table in which Flyway and Atlas get less for what they have, and "the lock warnings are part of the tool".

## How often

Always.

## What I think the cause is

1. The section describes the design.
2. The proof compares the type before and after, and the type is the same. What the statement does to the rows and to the lock is not looked at. Before `using` was a word of MigQL, a `native` part could do the same; now the page *Statements* shows the way.

An `update … batch` has the same result without the lock, so a refusal, or a hint with that answer, would cost nobody anything.

## The scenario as data

`node tests/field/manual/pages.mjs '^locks'` with `MIG`, and `tests/field/values/same-type.sh` with `MIG` and `RUNNER`.

**Played again on 1e43668, 2027-01-02, with `add column`** (`tests/field/make/stored-column-writes-the-table.mjs`). Nobody expects it of this statement, and *Zero downtime* has it in its table with "yes". A rolling project, `start` on PostgreSQL 18 with a million small books, and one reader of one row:

| New column | The table | The reader waited at most |
|---|---|---|
| plain; with a constant default; `generated always as (…) virtual` | stays | 0.15 s |
| `generated always as (…) stored` | written again | 2.3 s |
| `default gen_random_uuid()` | written again | 3.1 s |
| `default clock_timestamp()` | written again | 2.6 s |
| `generated always as identity` | written again | 2.6 s |

All seven are proven, and no build says a word. All of them come from `mig make` as they are. For the two defaults there is a way without the lock: the column without a default, the default, `update … batch`. An identity has none in one step, and for a computed column `virtual` is one, from PostgreSQL 18 on.
