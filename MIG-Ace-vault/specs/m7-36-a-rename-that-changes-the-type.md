---
type: spec
status: open
---

# M7.36 A rename that changes the type

Decided by the owner on 31 December 2026 (question 177, way (b)), after the tester's play in which a changed type by hand lost what the older version wrote between the phases; see the [journal](../journal/2026-12-31-the-fourth-batch-and-the-format.md). Between the phases of a rolling upgrade the older version writes the old column and the newer one the new column. Only something that keeps both the same while both versions run is right, and the rename in two phases is that: a new column, a trigger of MIG-Ace, the copy in portions. Today it stops at another type. This spec lets it convert.

It is the way for `date` to `timestamp`, for `integer` to `bigint`, for a text that becomes a number, each under a new name of the column. A type that changes under the same name cannot be a rename, because the two versions would mean two things by one name; a longer `varchar` in place is [M7.37](m7-37-a-change-that-lets-a-database-hold-more.md). A move to another table is for after the prototype.

## Builds on

[M7.12](m7-12-the-new-version-before-finish.md) and [M7.21](m7-21-a-script-that-psql-runs.md), part two: the rename in two phases and its description under `new-column`. [M7.35](m7-35-two-versions-of-a-hibernate-application.md)-AC-01: the values that the proof looks for.

## Criteria

- **M7.36-AC-01 The two conversions.** A `column-rename` whose `new-column` adds the column with another type names two expressions (`convert` and `convert-back`; provisional): the value of the new column from the old one, and the value of the old column from the new one. Each is an expression of MigQL over the one column, or `postgresql: <SQL>`. Both are mandatory where the types differ, also where PostgreSQL would cast by itself: the author says what happens to a time stamp that becomes a date again, and to a number that does not fit. The checks refuse a rename with another type and without them, and say why.
- **M7.36-AC-02 The copy and the trigger use them.** The copy in portions fills the new column by `convert`. The trigger writes the other column by `convert` when the older version wrote, and by `convert-back` when the newer one did, as it tells the two apart today. In the plain rename, of a project without rolling upgrades and of a full run, the column changes its type with `convert` in one statement and is renamed.
- **M7.36-AC-03 A value that cannot be converted.** At `start`, a row whose value `convert` refuses fails the part as every failed part does, with the key of the row and not its value (M7.33-AC-01). Between the phases, a write of the newer version whose value `convert-back` refuses fails that write, with a message of the trigger that names the rename and says that the value cannot be shown to the release that is still running; the page says that this is meant, and what an author does who wants another behaviour: an expression that does not refuse.
- **M7.36-AC-04 The proof.** A walk writes rows of both versions between the phases, with the values of M7.35-AC-01, and holds after `finish` that each is in the new column as `convert` gives it. It tries `convert-back` on the rows of the test data and on the rows that the newer version writes in the walk. Where `convert-back` of `convert` of a test value is not the value, the walk says so in a note: the older version does not read back what it wrote.
- **M7.36-AC-05 `mig make`.** A column that goes and a column that comes in one table, with types between which a conversion is usual: the question "renamed?" as today, and with yes a rename with `new-column` and the two conversions, written where they are plain (a cast in both directions) and as `?` with a `todo` where not. A type that changes under the same name: a `todo` that says why this cannot be a rename and names the ways, a new name or, for a widening of [M7.37](m7-37-a-change-that-lets-a-database-hold-more.md), in place.
- **M7.36-AC-06 The cases.** `RENAMED_COLUMN_CASES` gets a conversion that never fails (`integer` to `bigint`), one that loses on the way back (`timestamp` to `date`), and one that can refuse (`varchar` to `integer`); every database plays them on a real server, with two sessions that write, one as each version, between the phases, and a count afterwards.
- **M7.36-AC-07** The editor checks the two expressions against the state of the part and completes the columns. The page *Upgrade without downtime* has the section, with the play as blocks that a test compares, and the finding `type-changed` of a walk names it (M7.34-AC-11).
