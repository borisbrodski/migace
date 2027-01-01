---
type: spec
status: in work
---

# M7.41 What the model does not know

From the tester's plays of 1 January 2027; see the [journal](../journal/2027-01-01-the-sixth-batch-sorted.md). The proof compares two databases through the model of a schema. What the model does not hold, the proof does not see and `mig make` does not write: the upgraded database lacks it, and all is proven. M7.35-AC-17 asks that every kind which is not compared is named. This spec is about the kinds that should be compared, and about the ones that for now should be refused aloud.

## Partitions: said aloud now, built later

A new partition for the new year becomes an ordinary table in the upgraded database, "Proven", and the first row of the new year is refused ([finding](../test-findings/2027-01-01-new-partition-becomes-an-ordinary-table.md)). An index on a partitioned table is written with `concurrently`, which PostgreSQL refuses there ([finding](../test-findings/2027-01-01-index-on-a-partitioned-table-cannot-be-built.md)).

- **M7.41-AC-01** The model knows that a table is partitioned and that a table is a partition, and no more. `mig make` writes nothing for a table that is a partition in `schema/` and not in the database before, and nothing that changes the partitions of a table: it stops with a `todo` that says what `schema/` has and that the part is to be written by hand, as native SQL. `mig test` fails where a table is a partition on one side and an ordinary table on the other, and says in its line of what is not compared that the bounds of partitions are not. An index on a partitioned table is written without `concurrently`, with a note that says why and names the three steps of PostgreSQL's manual for a large table.
- **M7.41-AC-02** The parent, the bounds and the key in the model, the comparison of them, and `mig make` that writes `create table … partition of` and the index in three steps, are for after the prototype; the list there gets the entry with both findings. Hibernate writes no partitions, and the bookshop has none.

## The options of a constraint and of an index

`deferrable` of a unique constraint, `nulls not distinct`, `match full`, the columns of `on delete set null`, `include`: lost in an upgrade and proven, and two of them let rows in that the rule forbids ([finding](../test-findings/2027-01-01-options-of-a-constraint-are-lost-and-proven.md)).

- **M7.41-AC-03** The model holds, for every constraint and every index, the whole definition as PostgreSQL gives it, in the form in which the text stays (M7.29-AC-18), beside the parts that it has today. The proof compares that text. So nothing that PostgreSQL itself prints of a constraint or an index can differ unseen, also what a later version of PostgreSQL adds.
- **M7.41-AC-04** `mig make` writes the statement of MigQL where MigQL has every option of the definition, and `postgresql: <SQL>` from the definition where not. What it writes is held against `schema/` before the file is written, by AC-03, so that `mig make` never writes another constraint or index than `schema/` has; the second snippet that it wrote at every call for `nulls not distinct` goes with that. The description of M7.29 takes its options from the same place.
- **M7.41-AC-05** The 53 statements of the tester's play of M7.35-AC-17 and the options of this finding are one table of the tests: each is compared, or named as not compared, or refused.

## An identity

- **M7.41-AC-06** `generated … as identity (start with 1000 increment by 10)` becomes an identity that starts at 1 ([finding](../test-findings/2027-01-01-options-of-an-identity-are-lost-and-proven.md)). The model has the start, the increment, the bounds, the cache and the cycle of an identity as it has them for a sequence; `mig make` writes them, and the proof compares the increment and the bounds, and the position by M7.40-AC-15.

## Casts

- **M7.41-AC-07** An enum type that Hibernate made cannot be dropped: its two casts hold it ([finding](../test-findings/2027-01-01-enum-of-hibernate-cannot-be-dropped.md)). With M7.35-AC-18, which brings the casts of the types of a project into the model and into `mig make`: a cast that goes is dropped before its type, and the order of the parts follows what depends on what for casts as for everything else.

## Comments

Thirteen kinds of comment reach a fresh install and no upgrade ([finding](../test-findings/2027-01-01-comments-get-lost-in-an-upgrade-and-are-proven.md)), and a comment on a view that a release has cannot be shipped at all: it is no part of the checksum that decides whether a view is replaced, and a snippet that comments a view is refused ([finding](../test-findings/2027-01-01-comment-on-an-old-view-has-no-way.md)).

- **M7.41-AC-08** The model has the comment of every kind of object that it has: a table and its columns, a view and a materialized view and their columns, an index, a sequence, a constraint, a type and its columns, a function, a procedure, a trigger. `mig make` writes them, and the proof compares them. A kind whose comment is not compared stands in the line of what is not compared.
- **M7.41-AC-09** The checksum of a view, a function, a procedure and a trigger of `schema/` covers its comments and its grants, so that a new comment replaces the object at the next upgrade. MIG-Ace has no release yet, so the rule changes without a second form of the checksum; the fingerprints of the bookshop in the tests are written again.

## One name, a view and a table

- **M7.41-AC-10** A table gets a new name and leaves a view under the old one, as a team does it for the older version: the snippet that `mig make` wrote is refused, because the check that a snippet uses no view of `schema/` looks the name up among the views of the new `schema/` ([finding](../test-findings/2027-01-01-rename-that-leaves-a-view-is-refused.md)). The check asks the state that the snippets reach, which M8.2 builds for the names of a part, and says nothing where the name is a table there. The review agrees that this is the place to ask.
- **M7.41-AC-11** A view cannot become a table of the same name, in one release or in two, because views that `schema/` no longer has are dropped after all snippets ([finding](../test-findings/2027-01-01-view-cannot-become-a-table.md)). A view that `schema/` no longer has and whose name a part creates goes before that part, by the function that takes a view away before a part that changes its columns. The other direction, a table that becomes a view, is played too.
- **M7.41-AC-12** With both, a walk of a rolling upgrade can prove a renamed table with a view of the old name for the older version. The tester's table names "a table cannot get another name in a rolling upgrade" as the second wall of a team after the types; the page *Upgrade without downtime* gets the way as a section, with a play as blocks that a test holds, and says what the older version can and cannot do through such a view.

## Names that MigQL cannot read

- **M7.41-AC-13** `mig make` writes snippets for names that MigQL then refuses: a double quote inside a name, and a name with `{`, a comma or `#` inside `{ name: … }` ([finding](../test-findings/2027-01-01-make-writes-names-that-migql-does-not-know.md)). `mig make` and `mig baseline` stop before they write, with the sentence that MigQL has for such a name, and the writer of a snippet puts a value that YAML would read differently into quotes of YAML, by one function for every value that it writes.

## A made-up row of a baseline

- **M7.41-AC-14** From Hibernate 5 to 7 every enum gets a check, and `mig test` stops at a row that `mig baseline` made up itself, which leads an author to a data part that is shipped to every customer for a row that only the baseline has ([finding](../test-findings/2027-01-01-new-enum-check-fails-at-a-made-up-row-of-the-baseline.md)). Where a part fails at a generated row of a baseline, the message says that the row is MIG-Ace's own, with the table, the column and the value, as a walk says it for a test row (M7.32-AC-21), and names the way. The way, by the owner's answer to question 192: `mig make` changes no baseline, and the author opens the rows of the baseline again ([M7.43](m7-43-the-rows-of-a-first-baseline.md)-AC-08); the message tells a made-up row from a row of a dump by the note of M7.43-AC-09.

## The coverage rule and a check over two columns

- **M7.41-AC-15 The coverage rule in its new words.** A table with a check such as "email or phone" cannot be changed any more: the coverage rule asked for one row with every optional column empty, and the check forbids that row ([finding](../test-findings/2027-01-01-no-way-through-the-proof-for-email-or-phone.md)). The owner's answer to question 191, on 1 January 2027: in the test data of a changed table every optional column is filled in some row and empty in some row.
  - A column that a check forbids to be empty alone (`x is not null`, also as one side of an `and`) counts as mandatory. Whether a set of columns may be empty together is asked of the database of the proof, as `checksThatHoldWhenEmpty` does it, not read from the text of the check.
  - `fill: required` and the generated rows of `mig make` and `mig baseline`: where the checks allow it, one row with every optional column empty and one with every one filled, as before, so nothing gets weaker for a table without such a check. Where they do not, as few rows as the checks allow, found by trying in the database, and a note that names the table, the check and the rows.
  - The message of a table whose rows do not cover a column names the column and the kind of row that is missing, and for a column that no row can have empty it says nothing.
  - The pages of the test data and of the proof loop say the rule in its new words. Tests: the tester's table, a check over three columns, a check that forbids two columns to be filled together, and a table whose only optional columns are held by a check.
- **M7.41-AC-16 A generated value differs from row to row.** The owner's answer to question 194, way (a), from the tester's play ([finding](../test-findings/2027-01-01-unique-constraint-stops-at-the-rows-that-the-tool-wrote-before.md)): the value of a `fill: all` row followed from the name and the length of its column alone, so the generated row of a baseline and that of a later snippet were equal in every column that is no key, and a unique constraint of a later release stopped at rows that no customer has.
  - A generated text ends with the number of its row in its table, as the value of a key does, within the length of the column; a generated number, date or time moves by that number. The values are made when a row is inserted, so the rows of the release files that exist are healed, and no committed file changes. A value that an author wrote in `row:` is never touched.
  - A column whose check allows a list of values, or a boolean, cannot differ in every row: it takes the values in turn. Where a unique rule cannot be kept for that reason, the row is named as M7.34-AC-02 names a row that cannot be made.
  - The message of a part that fails at a unique constraint or a unique index, in the proof: the rows with the equal value, which of them are generated and which an author wrote, and the snippet, the baseline or the release file that each comes from (`testRowsBehind`). It says the two ways: other values in the test data, or, where customers can have two such rows, a part before it in the same snippet that removes or renames them.
  - `mig make`, at a unique constraint or unique index on columns that were there before, says one note, not a `todo`: the part stops at a customer with two equal rows, and a part before it is the place for that.
  - The expected texts of the tests and of the pages that show a generated value change once, in one commit, with nothing else in it.
  - Tests: the tester's three releases, proven as `mig make` wrote them; its chains of two changes of one column, the three that were red; and a table of one row more than a check list has values.
