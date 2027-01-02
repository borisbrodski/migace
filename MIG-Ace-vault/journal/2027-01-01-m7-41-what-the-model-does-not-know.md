---
type: journal
date: 2027-01-01
---

# M7.41: what the model does not know

Spec: [M7.41](../specs/m7-41-what-the-model-does-not-know.md). This note grows with the criteria.

## AC-01, first half: the model knows a partition

[Finding](../test-findings/2027-01-01-new-partition-becomes-an-ordinary-table.md): a new partition for the new year became an ordinary table in the upgraded database, that was proven, and the first row of the new year was refused. The model read a partition as a table and nothing said which it was.

- **The model** has two marks on a table, `partitioned` and `partition` (`core/src/schema/model.ts`), and no more: not the parent, not the key, not the bounds. The reader sets them from the catalog (`TABLES` in `databases/postgresql/src/catalog-queries.ts`).
- **The comparison** says them as properties of the table where they hold, so a table that is a partition on one side and an ordinary table on the other is a difference: "table sale_2027: partition: expected yes, actual nothing". The text of a schema without partitions is what it was, and no golden file changed.
- **What is not compared is said:** the proof names "key of a partitioned table" and "bounds of a partition" with their tables in its line of what it does not compare.

## AC-01, second half: `mig make` leaves a partition to a person

- **A partition that comes, goes or changes** is no `create table` and no `drop table`: the change is `partition-by-hand` (`tableChanges` in `cli/src/make/changes.ts`), and its part is a `todo`, "Write this part by hand", which says what `schema/` and the database have and that MIG-Ace does not know of which table or for which rows a partition is. The part holds a statement that only stands for the one to write, so that the snippet can be read; the build does not pass with a `todo`. A table that is partitioned on one side alone is left to a person in the same way, and nothing else of it is written.
- **A partition is no candidate of a rename,** and one that is a partition on both sides changes like every table.
- **An index on a partitioned table** ([finding](../test-findings/2027-01-01-index-on-a-partitioned-table-cannot-be-built.md)) is written without `concurrently`, and its doc says why and names the three steps of PostgreSQL's manual for a large table.

**Not done:** the build of a project with rolling upgrades writes `concurrently` for every index of the phase `start`, and does not know whether the table is partitioned: a part written by hand for such a table needs `phase: finish` or native SQL there.

Page: *Generated snippets* has the row of the `todo`.

Breaks: `tools/break-series/breaks/m7-41-partitions.json`, twelve, all noticed.

## The Windows job at its limit of time

The run of `b3908bf` ended red with no test that failed: its Windows job was cancelled after 70 minutes, the limit of the build job, in the middle of a step. The three green runs before it took 42, 52 and 70 minutes on Windows. The long steps alone are 65 minutes there: 33 for the coverage run, 17 for the tests on a server, 7.5 for the Gradle plugin, 4 for the slow scenarios, 3 for the slow acceptance tests. So the job was at its limit at every run. The limit is 100 minutes now (`.github/workflows/build.yml`). That is no answer to how long the build takes: the coverage run on Windows grew from 21 to 33 minutes in a week, and wants a look of its own.

## AC-03: the whole definition of a constraint and of an index

[Finding](../test-findings/2027-01-01-options-of-a-constraint-are-lost-and-proven.md): `deferrable` of a unique constraint, `match full`, the columns of `on delete set null` and `include` were lost in an upgrade and proven, because the model had no place for them, and two of them let rows in that the rule forbids.

**The model** has a `definition` beside the parts that it had (`core/src/schema/model.ts`), read as PostgreSQL prints it:

- a primary key, a unique constraint and a foreign key: the whole text of `pg_get_constraintdef`, such as `UNIQUE (isbn) DEFERRABLE INITIALLY DEFERRED` and `FOREIGN KEY (author_id, other) REFERENCES author(id, other) MATCH FULL ON DELETE SET NULL (other)`;
- a check: that text with `…` in place of its expression, `CHECK (…) NO INHERIT`. The expression has its own place in the model, in the form in which it stays (M7.29-AC-18), and would not stay in this text;
- an index: the text of `pg_get_indexdef` from the method on, with `…` in place of its columns and without its condition, for the same reason: `USING btree (…) INCLUDE (title) WITH (fillfactor='70')`.

So every word that PostgreSQL prints of a constraint or an index is in the model once, and a word that a later version adds is there without a change of MIG-Ace.

**The comparison** has the definition as one more property of the five kinds of object, so the proof sees a difference in it. The golden files of the two bookshops got the lines.

**`mig make` after a rename.** PostgreSQL prints the names of today in a definition. The model that `mig make` reads "as if the rename had happened" rewrites the definitions now (`withRenamedColumn`, `withRenamedTable` in `cli/src/make/changes.ts`): a column in the definitions of its own table and behind `REFERENCES` in the foreign keys that point to it, a table in the foreign keys that point to it, a name in quotes where PostgreSQL prints quotes. Without that a rename dropped and added every constraint of its column. Only one of 818 slow tests noticed, because a drop and an add reach the same schema; four tests of the comparison hold it now.

**Not done here:** AC-04, what `mig make` writes for an option that MigQL has no word for, and AC-05, the table of the 53 statements. Until AC-04, `mig make` writes a constraint with such an option without it, and the proof now says so, where it said "Proven" before.

Breaks: `tools/break-series/breaks/m7-41-the-whole-definition.json`, fourteen, all noticed.

## AC-04: `mig make` writes what the definition says

With the definitions in the model, `mig make` compares what MigQL would make with what `schema/` has (`saysMore` in `cli/src/make/parts.ts`): the plain definition of a key, `UNIQUE (isbn)`, of a foreign key with its rule for a delete, of a check and of an index. Where the definition of `schema/` is that one, the part is the statement of MigQL as before. Where it says more, the part is `postgresql: <SQL>` with the definition itself: `alter table … add constraint uq UNIQUE (isbn) DEFERRABLE INITIALLY DEFERRED`, a foreign key with `MATCH FULL` or `ON DELETE SET NULL (book_id)`, a check with `NO INHERIT`, an index with `INCLUDE` and the options of `WITH`, and `nulls not distinct`. A new table has such a key or check in its own statement.

**Held against `schema/`.** `mig make` already ran its new snippets and compared the result with `schema/` before it ended ("the new snippets reach schema/"). That comparison has the definitions now, so a constraint that `mig make` writes otherwise than `schema/` has it is a failure of `mig make` itself, and no longer a second snippet at the next call.

Two cases of the round trip hold the tester's options: added to tables that exist, and in a new table.

**Not done:** the description of M7.29 does not take its options from the definitions yet, and AC-05, the table of the 53 statements, is open.

## AC-06: the options of an identity

[Finding](../test-findings/2027-01-01-options-of-an-identity-are-lost-and-proven.md): `generated … as identity (start with 1000 increment by 10)` became an identity that starts at 1 and counts by 1 in the upgraded database, and that was proven.

- **The model** has `identityOptions` on an identity column: the start, the increment, the bounds, the cache and the cycle, as a sequence has them (`IdentityOptions` in `core/src/schema/model.ts`). The reader takes them from the sequence that the database keeps behind the column.
- **The comparison** has the increment and the two bounds, and says them only where they are not the ones that PostgreSQL gives, so the text of an ordinary schema stays what it was. The start and the cache are no difference: where the numbers stand is a matter of the rows, and the cache changes none.
- **`mig make`** writes the options behind `as identity`, those that differ from what PostgreSQL gives, in a new table, in a new column and for a column that becomes an identity. Options that change are one part, `alter column … set increment by … set maxvalue …` (`identity-options`).

**A limit that the round trip showed:** PostgreSQL refuses a smallest number above the place where the identity stands. `mig make` writes the statement all the same, and the proof stops there with PostgreSQL's words; the place is the author's to set.

**Not done:** the position of an identity by M7.40-AC-15. The check of sequences knows a sequence by the default of a column or by its name, and an identity has neither; it waits for the answer to question 197, which is about that check.

Breaks: `tools/break-series/breaks/m7-41-the-options-of-an-identity.json`, nine, all noticed after one more case.

## AC-08, most of it: the comment of every kind of object

[Finding](../test-findings/2027-01-01-comments-get-lost-in-an-upgrade-and-are-proven.md): thirteen kinds of comment reached a fresh install and no upgrade, and that was proven. The model had the comment of a table, a column, a view, a materialized view and a routine.

- **The model and the reader** have the comment of a primary key, a unique constraint, a foreign key, a check, an index, a trigger, a sequence, an enum type and a domain as well. **The comparison** has it as a property of each, so the proof sees a comment that an upgrade did not bring.
- **`mig make`** writes it: a comment that differs is a change of its own, `comment-on`, and one native part, `comment on constraint ck_pages on book is '…'` or `comment on index …`, `sequence`, `type`, `domain`; a comment that goes is `is null`. The objects are compared without their comments, so that another comment does not drop and add a constraint. A comment of an object that the same run makes stands behind the part that makes it: the last part of a change says what the change has made (`made:<name>`), and the part of the comment needs that.
- **A trigger** is an object of `schema/`, which a run brings with everything that `schema/` says about it; `mig make` writes nothing for it.

**Not done of AC-08:** the comments of the columns of a view and of a materialized view, and of a composite type, which the model does not have; they are not yet named in the line of what is not compared. And AC-09, the checksum of a view or a function that covers its comments, is open.

**A rename in two phases** builds the indexes and constraints of its new column under other names and gives them their names at `finish`. Their comments are not carried over, and the proof says so now where a project has such a comment.

Breaks: `tools/break-series/breaks/m7-41-comments.json`, eighteen.

## AC-09: the checksum of an object covers its comments and its grants

[Finding](../test-findings/2027-01-01-comment-on-an-old-view-has-no-way.md): a comment on a view that a release has could not be shipped. A run replaces a view, a function, a procedure or a trigger of `schema/` when its checksum is another one, and the checksum was that of the statement alone; a snippet that comments a view is refused, because the view belongs to `schema/`.

The checksum of an object is now that of its statement with every comment and grant that `schema/` has for it, in their order (`readSchemaText` in `migql/generators/postgresql/schema-folder.ts`). An object without any keeps the checksum of its statement, so nothing changes for it. The rule is still "v1": MIG-Ace has no release, as the criterion says.

A test of the script holds the whole way: a schema with another comment on a view, run on a database that has the view, brings the comment, and leaves the objects alone whose comments stayed.

**The bookshop** has comments on its views, so its plan, its script, two of its release files, those of the sample and the fingerprint in `tools/fingerprint/` are written again.

Breaks: `tools/break-series/breaks/m7-41-the-checksum-of-an-object.json`, two, both noticed after one more case.

## A note on the workflow: macOS

From the afternoon on, most runs ended red with macOS jobs that were cancelled exactly fifteen minutes after they were made, with no runner and no step; no test failed in them. Each run asks for four macOS jobs, and the coder pushed every quarter of an hour to half an hour, so several runs waited at once. One run became green when its cancelled job was started again in a quiet moment. From here on the steps are committed one by one and pushed in groups.

## AC-10 is a question

The check that a snippet uses no view of `schema/` is an error of the build, made from the texts of the project. AC-10 wants it to ask the state that the snippets reach, and `mig compile` has none. What `mig compile` says then is question 198, with three ways; AC-11 is built meanwhile.

## AC-11: a view becomes a table of the same name

[Finding](../test-findings/2027-01-01-view-cannot-become-a-table.md): `customer` was a view of `schema/` and becomes a table. A run drops the views that `schema/` no longer has after all snippets, so the part that creates the table met the view: "relation customer already exists", in one release and in two.

- **A step says which table it creates** (`PlanStep.creates`; `tablesCreatedBy` in `migql/generators/postgresql/plan.ts`, which asks PostgreSQL's parser, so a statement of MigQL and native SQL are read alike).
- **The run clears the name before that step,** by the function that takes a view away before a part that changes its columns (`migace_in_the_way` in `databases/postgresql/src/script.ts`): a view of that name goes where the ledger has it as a view that MIG-Ace installed and the schema of the script no longer has it, with every view and function that is built on it. Those of `schema/` come back at the end of the run, over the table. The notice says "the view customer has the name of a table that this part creates", and a dry run says it before.
- **A view of that name that MIG-Ace did not install stays,** and the part stops with PostgreSQL's words: a run does not take away what it does not know.
- **The other direction** works as the tester saw, and a test holds it: a part drops the table, and the view of `schema/` comes at the end of the run.

The text of the script changed: the expected files and the fingerprints of the bookshop are written again.

Breaks: `tools/break-series/breaks/m7-41-a-view-that-becomes-a-table.json`, six, all noticed.

## AC-13: names that MigQL cannot read

[Finding](../test-findings/2027-01-01-make-writes-names-that-migql-does-not-know.md): `mig make` wrote a snippet for a table with a double quote in its name and ended well, and `mig test` then found up to thirty errors in the files that led elsewhere. A name with a brace, a comma and a number sign, which MigQL takes, broke the snippet in the same way.

- **A double quote** is the one thing that MigQL refuses in a name. `mig make` and `mig baseline` stop before they write, with the sentence that MigQL has for it, for a table, a column, a constraint, an index, a sequence and a type (`namesMigqlCannotRead` in `cli/src/make/names-migql-cannot-read.ts`; the sentence is one constant of the lexer now).
- **The signs of YAML.** The writer of a snippet put a name in quotes on the line of its key, and into a flow map, whatever stood between the quotes. A brace, a bracket, a comma, a number sign or a colon there is read by YAML. Such a name stands in the block form now, which is what MigQL's own message tells an author to write; it is the one function that decides for every value (`fitsOnLine` and `QUOTED_NAME` in `cli/src/make/files.ts`), and the table of a test row goes through it too.

A test writes one change of every kind for such names, in every place where a name stands, and the snippets load and compile.

**Not done:** a column with such a name as the key of a test row; the generated rows name no column.

Breaks: `tools/break-series/breaks/m7-41-names-that-migql-cannot-read.json`, five, all noticed.

## AC-16, first part: a generated value differs from row to row

The owner's answer to question 194, way (a). [Finding](../test-findings/2027-01-01-unique-constraint-stops-at-the-rows-that-the-tool-wrote-before.md): the value of a generated row followed from the name and the length of its column alone, so the row of a baseline and the row of a later snippet were equal in every column that is no key, and a unique constraint of a later release stopped at rows that no customer has.

A generated value carries the number of its row in its table now (`plainValue` in `databases/postgresql/src/test-rows.ts`). The number is asked of the database when the row is inserted, "how many rows has the table", so it goes on where the table is, whoever wrote the rows before: a baseline, an earlier snippet, a person. No committed file changes, and a row of a release file that exists is healed, because its values are made at that moment.

- a text ends with the number, within the length of its column: `mailmailmailmailmai1`; in a row with the mandatory columns alone it is one letter and the number, `n1`;
- a whole number, a number with a point and a floating number are the number itself;
- a date moves by days, a time and a moment by seconds;
- a `uuid` has the number in its last block, where it had the count of its writer, which began anew with every writer;
- a value that an entry gives in `row:` is never touched, and the column that makes a key another one in each row counts as before.

Six older expectations of the tests got the new values.

**A column that a check names does not move.** The first version moved every column, and the slow stage showed why that is wrong: the sixth row of `review` got `stars = 6`, which the check `stars between 1 and 5` forbids. A column that a check constraint of its table names keeps the value of before now, the name of the column or 1 (`TableFacts.checked`). That is the value with which the rows of every project have passed their checks so far, so no project gets a refused row from this change. The criterion asks for more, values in turn for a list; that is the part still to do.

**A scenario lived from a coincidence.** `foreign-key-language` of `tests/mistakes/` has a list of languages with `la`, Latin, and the generated value of `language varchar(2)` was `la` too, the first letters of the name of the column. With the number of the row it is `l3`, which is on no list, and the proof of the release with the mistake failed where the story says that it passed. The test row of the story says `language: 'la'` in words now (`tests/mistakes/project.ts`).

A project whose later snippet relied on a generated value in the same way sees the same: its proof fails at a foreign key or a check of a later part, and the row needs its value in `row:`. The page *Test data* says how a value is made.

**Still to do of AC-16:** a boolean and a column whose check allows a list of values, which take their values in turn; the row that cannot keep a unique rule for that reason; and the message of a part that fails at a unique constraint in the proof, with the rows, which of them are generated, and where each comes from.

## AC-16, the message of a unique rule that stops at test rows

A part that fails in the proof at a unique index or a unique constraint ends with other words now (`testRowsBehind` in `cli/src/test-rows-behind.ts`): that two rows have the same value, and the two ways, another value under `row:` of a test row, or, where a customer can have two such rows, a part before it in the same snippet that removes or renames them. The rows that the proof wrote into the table are listed as before, each with its snippet, its file and line and the columns that MIG-Ace generated.

A plain upgrade of `mig test` did not name its written rows at all, only a walk of a rolling upgrade did: `advance` passes them now, so every part that fails in a table with test rows says so, not only at a unique rule.

**Not built of this sentence of the criterion:** the rows of the baseline. The message says that they count and are not listed. To name them, and to say which of them are made up, it needs the note of M7.43-AC-09, which is not built. The message names the rows of the table and not only those with the equal value; which value repeats is in the detail of PostgreSQL, which the failure of a run does not carry for a unique index that cannot be built.

**Still to do of AC-16:** a boolean and a column whose check allows a list take their values in turn, and the row that cannot keep a unique rule for that reason.

## The words below a failed part no longer say what the proof cannot know

[Finding](../test-findings/2027-01-02-proof-calls-a-real-mistake-one-of-its-test-rows.md) of the tester, a day after the message of M7.32-AC-21 reached every upgrade: the words said "it is about a test row, not about the rows of an installation" below every failure in a table with test rows, also below a fill that makes rows equal at a customer and below a column that does not exist. Who believes it changes the test row until the proof is green, and ships the mistake.

The words leave it open now: the statement may have failed at a test row or at a row that an installation can have as well; where an installation can have such a row the part is wrong, where none can, the test row gets other values. Below a name that PostgreSQL does not know and below a syntax error they say nothing, because no row has anything to do with either (`NEVER_A_ROW` in `cli/src/test-rows-behind.ts`). A failure of a run carries the message and not the class of the error, so the two are told by the words of PostgreSQL.
