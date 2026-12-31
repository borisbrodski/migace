# T9 played — what the coder has built or corrected since, tried on the day it came

Node 22.22.2 · Temurin 21 · **engine: rootless Podman 4.9.3, not Docker** · PostgreSQL from the official images, the version as named.

## M7.28, part four: a condition is decided once (AC-08 to AC-10), product as of 5874435

`tests/field/conditions/build.sh` makes two projects, one with and one without phases, each with a release whose parts were left out by their conditions, and a release after it. `decided-once.mjs` then changes the rows so that the conditions are true, and lets the runner, `psql` and the library run the same script again. PostgreSQL 18, with phases also 15.

| Play | Without phases | With phases (`migrate`, `start`, `finish`) |
|---|---|---|
| The same script again: nothing is asked, nothing runs; `status` and both dry runs say so and name the part with its day | 3 of 3 | 9 of 9 |
| With `--decide-again`, `decide_again=yes` or `migrateDecidingAgain()`: what has become true runs, also the part whose condition is "that part ran", only in its own phase, and a dry run says it before | 3 of 3 | 7 of 7 |
| With the word, and nothing has become true: the parts stay left out, the application starts | 3 of 3 | 7 of 7 |
| With the word, and the part fails; after the repair the same script goes on | 3 of 3 | **3 of 7: [a finding](2026-12-31-runner-sends-nothing-after-a-failed-run-with-phases.md)** |
| The next release asks every condition again | 1 of 1 | 1 of 1 |
| `decide_again=maybe` stops the run and leaves no mark | 1 of 1 | 1 of 1 |

So AC-08 and AC-09 hold in every play, and AC-10 but for a run that failed.

## M7.28-AC-06: columns that move to another table, product as of 5874435

`tests/field/make/moves.mjs`: the schema of the bookshop is changed, `mig make` writes the snippet, and the statement that the `todo` proposes is put before the drop word for word. `mig test` judges it; then the script runs on PostgreSQL 18 with 300 rows in every table, and the values are counted.

| Shape | The proposal | Result |
|---|---|---|
| Split, the new table has the key of the old one (the page) | works | 300 of 300 values |
| Split of a column that is a reference itself | works | 300 of 300 |
| Split to two new tables with the same column | one proposal for each, both work | 300 of 300 |
| Split, the new table has a key of its own; without a reference; with another mandatory column | leaves the column out | `mig test` stops: [a finding](2026-12-31-proposed-copy-leaves-out-the-key-of-the-new-table.md) |
| A column goes to a table that points to the old one | works | 300 of 300 |
| A column goes to the table that the old one points to, one row each | works | 300 of 300 on the server. `mig test` stops, rightly: the rows of the baseline have several for one |
| The same, with several rows for one | the same statement | the run stops, "more than one row returned by a subquery", and nothing is lost |
| A table goes, with two references between the two | has `?` in it, as the page says | the build stops at it |
| A table gets another name | no copy: `alter table … rename`, with a `todo` to decide | 300 of 300 |

**In none of the shapes is a value lost without a word.** The build waits at every `todo`, and a proposal that does not fit stops the proof.
