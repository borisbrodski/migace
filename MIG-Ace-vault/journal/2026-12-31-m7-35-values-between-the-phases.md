---
type: journal
date: 2026-12-31
---

# M7.35 The values that the older version writes between the phases

By the coder. Spec: [M7.35](../specs/m7-35-two-versions-of-a-hibernate-application.md), part one, AC-01 to AC-04. **The four are built; one gap is question 180.**

## AC-01 The proof writes values that it looks for afterwards

In every walk of a rolling upgrade, for each column that the release has and `schema/` has not (`droppedColumns` in `cli/src/values-between-the-phases.ts`; every column of a table that goes counts too), the proof writes four values that the database does not have (`probeValues` in `databases/postgresql/src/probe-values.ts`):

- before the phase `start`, two new rows, each with a value of its own in the column;
- after the phase `start`, as the older version: a third new row with a third value, written with the columns of the release alone, and a change of the second row to a fourth value.

After the phase `finish` it looks for the first, the third and the fourth value in every column of every table of the schema but the ledger, as texts. Where the first is found and the third or the fourth is not, the walk fails with the step `finish: <release> loses values that it writes`. The message names the column, the place where the value arrived, what did not arrive (the value of a row that was added, the value that was changed), the two ways, and the two pages. Where the first value is found nowhere, the column simply goes, and nothing is said.

**The part that read the column** is the part behind which the first value was first found in another place than its own column. The walk looks after every part of both phases, with one statement over all tables, and only while a value is not found yet. A value that the last statements of a phase carried has no part, and the message says "the upgrade carries".

**What the search follows.** A text inside a longer text. A whole number in any type of number, with decimal places, or as a text of digits. A day in a time stamp, a time stamp in a day, and both as a text that begins with the day; a time stamp is written at noon, so that a time zone of up to eleven hours leaves the day.

**What it does not follow.** A value that was computed with (a sum, cents from an amount); a text that was cut, changed in case or encoded; a number inside a longer text; a time stamp that a time zone moved to another day.

**Columns that get no value.** A type without room for a value of its own: a truth value, an enumeration, a text of fewer than seven characters, a number of fewer than three digits before the point, an array, JSON, bytes, a time of day. A column of a foreign key: its value would need a row of its own in the other table. A computed column. And a column whose row the database refuses with the value: a check that does not let a day of the year 2071 or a number above seven million in. For these the proof says nothing, as before.

**The values.** A text is `mgp000z`, a number 7310000 and up (31000 and up for a small integer), a day the first of January 2071 and the days behind it. Before it writes, the proof looks for all its values in the database and takes the next ones where one is there.

**A part that fails at such a row.** A copy can carry the value to a place whose rule refuses it. Then the failed part of the walk gets a note below it that says which rows the proof wrote and why (`probeRowsBehind`).

**Two things that the walks of the repository showed.** The rename in two phases passes without a change: its trigger carries all three values. And no walk of the bookshop, the samples or the scenarios became slower by a time that can be measured: a project without a column that goes writes nothing and searches nothing.

## AC-02 The `todo` of a move

`changesBetween` gets the setting `ha.enabled` from `mig make` and passes it to `withMoves`, which marks each move (`Move.betweenThePhases`). The `todo` of such a move has two more sentences: that the older version still writes the table between the phases, so that a copy in the phase `start` alone loses that, and the two ways. `copyProposal` is unchanged: the statement that it proposes is the first copy in both kinds of project, and the second copy is a statement of PostgreSQL (`on conflict … do update`), for which MigQL has no words yet.

## AC-03 The page

The section "While the application runs" of *Moving columns to another table* no longer says "take it in two releases". It says what is lost and when, shows the line with which `mig test` fails, and shows the three parts that are right: the copy in `start`, the copy once more in `finish`, and the drop with `phase: finish`, which has to say so itself to stand behind the second copy. Then the limit: where the new version changes a value that was copied, a trigger of `schema/` has to keep both places the same.

The acceptance test takes the parts from the page, puts them into a copy of the bookshop with rolling upgrades and proves it; then it takes the second copy out and expects the lines that the page shows. The rows that the older version writes between the phases are those of AC-01. The count of 350 is the test on a server of AC-04, which reads the same block of the page.

## AC-04 The scenario of the tester on a server

`migql/test/server/values-between-the-phases-on-server.test.ts`: 300 orders; after the phase `start` the older version moves the day of 100 orders and takes 50 new ones; then the phase `finish`.

| | right | of before the change | gone |
|---|---|---|---|
| the split, copy in `start` alone | 200 | 100 | 50 |
| the split, the parts of the page | 350 | 0 | 0 |
| another type in two releases, filled in `start` alone | 200 | 100 | 50 |
| another type in two releases, filled once more in `finish` | 350 | 0 | 0 |

The two that lose are the numbers of the tester, and the run says nothing. `cli/test/values-between-the-phases.slow.test.ts` shows that the proof refuses both: the split in the walk from the release before, and the changed type in the walk from the release before both releases.

**The gap: question 180.** The changed type in two releases loses its values in the first release, in which no column goes. The proof of that release writes no value and passes. The finding comes with the drop, one release later, and only in the walk from a release before both. I did not widen the proof by a guess: the question has three ways and my recommendation.

## Tests and breaks

- `databases/postgresql/test/probe-values.test.ts`: the values by type, and what counts as arrived.
- `cli/test/probe-values.slow.test.ts`: the rows, the search, the part, the columns that get none, on a database in memory.
- `cli/test/values-between-the-phases.test.ts`: the columns that go, the texts.
- `cli/test/values-between-the-phases.slow.test.ts`: `mig test` on the bookshop with the split, with the second copy, with a column that goes nowhere, and with the changed type in two releases.
- `tools/break-series/breaks/m7-35-values-between-the-phases.json` and `m7-35-the-todo-of-a-move.json`.

A red run on the way: run 53032666244 was red on Windows in the test of an index behind a report (M7.28-AC-02). A question of the test itself about the tries was open in the moment in which the statement looked for open transactions, and was named beside the report. The test accepts its own question now; the message was right.
