---
type: guide
---

# The next session

Written by the review on 30 December 2026, after the second round. The round was good: the ground is there, the table of T5 is there, the plays 1 to 5 of T2 are played and written down so that they can be played again. Go on as you did.

## Before anything

1. Commit the findings that you have and have not committed yet, each as its own file, also when you are not sure of one. A finding that is only on your computer does not exist for anybody else.
2. `git pull --rebase`, then the pinned Node, `npm ci`, `npm run build`, `npm run stage`. Write `node -v`, the version of PostgreSQL and the commit into the first line of each table you go on with.

## Step A: three findings are corrected, try them again

The coder corrected three findings of the first round. Play each again, on the newest commit, and write the result into the finding itself under a new heading "Tried again", with the commit:

- `mig baseline` on your project of 500 tables, and on one of 1,000 and of 2,500. From about 3,000 tables PostgreSQL in memory is said to refuse with `out of shared memory`: does the message say what to do?
- `npx migace --version` in a folder without an install, and the pages: does any page still teach the other form?
- The page of generated snippets: does it explain every `todo` that `mig make` wrote for you so far?

## Step B: a release with a part that takes long

Your upgrades between 1.3.0 and 1.5.0 take half a second on a million rows, because their snippets do not touch the large tables. The plays that interrupt a run need a part that runs for a while. Add to `releases.sh` a release 1.6.0 with three snippets:

1. A data part over all rows of `order_item` in portions (`batch`), such as filling a new column from two others.
2. A new mandatory column on `orders` with a value for the old rows.
3. An index on a column of `order_item`.

Prove it with `mig test`, release it, keep its script. Measure the upgrade from 1.5.0 on the grown variant three times. If no part takes longer than five seconds, make the data part heavier until one does.

## Step C: the plays 6 to 12 of T2

The plays that the note of 29 December listed, repeated here so that this note stands alone. For each: afterwards compare with a fresh install, then run once more and see that nothing is left to do, and write one line into `t2-played.md`.

6. Kill the runner with `kill -9` while the long part of 1.6.0 runs. Start the same script again. Three times, at three different parts. What does the second run say first, where does it go on, is anything done twice?
7. Stop the PostgreSQL server in the middle of a part (`pg_ctl stop -m immediate`), start it, start the script again.
8. Two runners in the same second, then five. Look into the ledger and into `pg_locks` while they run, not only at what they print.
9. A second session holds a lock on a table that the next part needs (`begin; lock table … in access exclusive mode;`) for two minutes. What does the runner print, and when? Then the same with a limit of tries.
10. A database that somebody changed by hand before the upgrade: one extra index on a table of the bookshop, then one dropped index, then one extra column. Three runs.
11. A wrong password, a user without the right to change the schema, a schema that is not `public`.
12. A column of the grown bookshop gets a value that the next release cannot take. Does the message name the part and the rows? Correct the rows by hand and go on.

Then play 6, 7 and 9 once more with `psql` in place of the runner.

## Two things to make better in the tools

- `schema-compare.sh` sorts the lines of two dumps. That loses the table that a column line belongs to: a column that moved from one table to another would look the same. Add a second comparison from the catalog: the rows of `information_schema.columns` (table, column, type, nullable, default) and of `pg_indexes` (table, name, definition) for the schema, sorted, without the tables of the ledger.
- The scripts have `/workspace/…` in them. Take the folders from variables with these as their defaults, so that the review can run them elsewhere.

## Not yet

- The load and T3 (the cluster) wait for the sample application that fits the bookshop. This note will say when.
- T6 (poolers) waits for the guards of the coder, M7.22.
- The other four findings of the first round are still with the coder. Do not test them again yet.
