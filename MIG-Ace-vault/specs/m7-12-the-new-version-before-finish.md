---
type: spec
status: done
milestone: M7.12
---

# M7.12 The new version before `finish`

## Goal

Between `start` and `finish` both versions of the application work, and the proof shows it: the old one after every part, the new one when `start` has ended, with rows. A rename and a drop of a column are written once and become the right steps in the two phases.

## Builds on

- [M7.11](m7-11-releases-keep-what-they-shipped.md): a walk has the real state of its release.
- [Upgrade phases](../architecture/upgrade-phases.md) and [Answers after M7.5](../decisions/answers-after-m7-5.md): the comparison for the new version (the owner's `>=`), a rename as several actions, the trigger with both columns mandatory and its own test for every database, test rows after `start`, the status of every release, the message for a database older than the baseline. **[decided]**

## Choices of this spec

Each is **[direction]**.

1. **The trigger and its function belong to MIG-Ace.** Their names start with the prefix of the ledger, they are in no `schema/`, the tracking of triggers and the comparisons leave them out, and `finish` removes them.
2. **The comparisons know a pair of columns that a trigger keeps the same:** for `old <= now` and for `schema/ <= started`, a mandatory column of such a pair does not count as "a mandatory column that the other side does not know".
3. **A change of a type** is not an action of its own yet. The author adds a column, and the guide shows how. The message of the proof for a changed type says so.

## Acceptance criteria

The proof:

- **M7.12-AC-01** At the end of the first pass of a walk, the proof compares `schema/ <= started` with the rules of `stillWorks`. A failure names the release of the walk, the object and the rule, and says that the new version cannot work before `finish`.
- **M7.12-AC-02** In a walk, the snippets up to the release of the walk insert their test rows, and the rule of coverage is checked after each, as in the proof without phases.
- **M7.12-AC-03** At the end of the first pass, the test rows of the later snippets are inserted, in the order of the snippets. A row that the database refuses is a failure of the proof: it names the snippet, the table and the message of the database, and says that the new version could not write this row before `finish`.
- **M7.12-AC-04** A plain drop of a mandatory column without a default in `phase: finish` fails by M7.12-AC-03 when a later test row leaves the column out, and passes with the drop of M7.12-AC-07.

A rename and a drop with HA:

- **M7.12-AC-05** With `ha.enabled`, `rename column` generates, for `start`: the new column, a copy of the values in batches, the mandatory rule when the old column has it, and a trigger that fires before a row is written and fills the one column from the other; on an update it follows the column that changed. For `finish`: the trigger and its function go, then the old column. Indexes and constraints of the old column are made on the new one at `start`; the names are settled in the journal.
- **M7.12-AC-06** Without `ha.enabled`, `rename column` generates what it does today, byte for byte.
- **M7.12-AC-07** With `ha.enabled`, `drop column` of a mandatory column lifts the mandatory rule at `start` and drops the column at `finish`.
- **M7.12-AC-08** The proof passes for a snippet with such a rename between two releases of a test project: `<=` after every part, `schema/ <= started`, the test rows of both versions, `==` after `finish`. With HA, a `rename column` written as `phase: finish` is an error that says to leave the phase out.
- **M7.12-AC-09** **The test for every database.** A list of cases in a form that does not name a database, run on a real server: the old version inserts with the old column only; the new version with the new one only; each updates its own column; both columns are mandatory; a value is set to empty where the column accepts it; two sessions write the same row; the copy runs while both write. After each case both columns hold the same value. The PostgreSQL package runs the list in the server stage. A test in `tools/` fails when a database package has no run of this list.

Corrections:

- **M7.12-AC-10** With `ha.enabled`, a release file without `ha-relevant` stops `mig compile`, `mig test` and `mig release`, whether or not an HA baseline is set. A project with no release, or with none that is relevant, goes on without an HA baseline. (Question 111.)
- **M7.12-AC-11** The stop for a database that is older than the baseline explains it: this database is older than the oldest version that this version of the application can upgrade; install an older version of the application first, the message names the release of the baseline, upgrade to it, then install this one again. The same text is in the guide.
- **M7.12-AC-12** In the phase `finish`, a view, function or procedure that `schema/` no longer has is dropped before the `finish` parts run. A test on a real PostgreSQL: the older release has a view on a column; the newer one has neither. `start` leaves both, `finish` removes both and ends.

- **M7.12-AC-13** From question 121: the guide for rolling upgrades describes the three cures for a prepared statement that fails after `start` adds a column, each with its cost: `autosave=conservative`, recommended first; `prepareThreshold=0`; keys from a sequence. The page of safe changes has the condition in its table, in the row of "add a column". The start check does not look at the settings of the connection.

## What to write down

What the copy of a rename does to a large table: time and locks, measured on a real server with a million rows, in the journal.
