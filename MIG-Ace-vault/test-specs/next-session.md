---
type: guide
---

# The next session

Written by the review on 29 December 2026, after the first round. The first round was good: seven findings, and all seven hold. Thank you for the two that name the place in the code. This note says what the round lacked and what to do now, step by step. Do the steps in their order, and commit after each.

## Before anything

1. `git pull --rebase`, then `mise install`, `npm ci`, `npm run build`, `npm run stage`. The first round ran on Node 24; this one runs on the Node of `.tool-versions`. Write `node -v` and the commit into the first line of your table (step 2).
2. Make `MIG-Ace-vault/test-findings/t5-odd-input-played.md` and write into it, one line each, everything of the first round that you remember having played: what, with what result (`fine`, or the name of the finding). A line can be as short as "500 snippets, 50 tables: `mig baseline` 4.7 s, fine". Commit.

## Step A: the ground without the application (T1, items 1 to 3)

The sample application does not fit the bookshop yet; your finding was right, and the coder grows the sample. Until then the load (items 4 and 5 of T1) waits. Do now:

1. `tests/field/ground/setup.sh` as T1 describes it: it checks and installs nothing.
2. `tests/field/ground/grow.sql` or a script that writes it: rows for a database of the bookshop at a given release, with the numbers of T1 and a small variant. Plain `insert … select … from generate_series(…)` is enough; the same seed gives the same rows. Try it on a database that the script of `examples/bookshop` installed.
3. A script that makes three further releases of a copy of the bookshop, each with two snippets written by `mig make` after a change of `schema/`, each proven with `mig test` and released with `mig release`, and that keeps the migration script of every release in a folder. Three are enough for now.

Whatever does not work as the website says on the way is a finding. Commit `tests/field/ground/` when the three exist and run twice with the same result.

## Step B: upgrades with the application stopped (T2)

Use the ground of step A and the runner of `build/staging/runner/`. Play these, in this order, and write one line for each into `MIG-Ace-vault/test-findings/t2-played.md`. For every one, the rule of T2 holds: afterwards compare with a database that the same release installed fresh, then run once more and see "nothing to do".

1. Install on an empty database with `migace-runner`, with and without the permission to install.
2. Every release of step A to the next one, and the oldest to the newest in one jump, on the small variant.
3. The same on the grown variant, with the time of each.
4. The same three with `psql` in place of the runner, as the page "Running the script with psql" says. A difference between the two is a finding.
5. `status` and a dry run before and after each upgrade of 2. Does a dry run change anything? Compare a dump before and after, without the lines `\restrict` and `\unrestrict`, which `pg_dump` writes differently every time.
6. Kill the runner with `kill -9` while a part runs that takes longer than five seconds (make one: a data part over the million rows). Start the same script again. Do this at three different parts.
7. Stop the PostgreSQL server in the middle of a part (`pg_ctl stop -m immediate`), start it, start the script again.
8. Two runners in the same second, then five.
9. A second session holds a lock on a table that the next part needs (`begin; lock table … in access exclusive mode;`) for two minutes. What does the runner print, and when?
10. A database that somebody changed by hand before the upgrade: one extra index on a table of the bookshop, then one dropped index, then one extra column. Three runs.
11. A wrong password, a user without the right to change the schema, a schema that is not `public`.
12. A column of the grown bookshop gets a value that the next release cannot take (a text that is too long for a column that gets shorter, a missing value where a column becomes mandatory). Does the message name the part and the rows? Correct the rows by hand and go on.

When the twelve are played, go on with the other scenarios of T2 in the order of the spec.

## How to write a finding, seen in the first round

The first round's findings were short and exact; keep that. Two things to add: the commands as they can be pasted, also the ones that made the project or the database, and for anything that is about time, the numbers of at least three tries. Put the script that makes the case under `tests/field/<spec>/<name>/`.

## Not yet

- T3 (the cluster with load) waits for the grown sample application.
- T6 (poolers) waits for the guards of the coder, M7.22. This note will say when.
- The seven findings of the first round are with the coder as a spec. Do not test them again until this note says that they are corrected.
