---
type: spec
status: in work
---

# M7.40 The sixth batch: values that go without a word

From the tester's plays of 1 January 2027: a year of a Hibernate project (184 changes of entity classes, each with two running versions), odd input, and the manual to the letter. The coder sorted thirty-three of the findings into the questions 181 to 189 with a recommendation for each, and the review took nearly every one as recommended; see the [journal](../journal/2027-01-01-the-sixth-batch-sorted.md). This spec has what loses or damages a value, or breaks an upgrade. [M7.41](m7-41-what-the-model-does-not-know.md) has what the model does not know, [M7.42](m7-42-what-the-pages-promise.md) what the pages promise, [M8.8](m8-8-the-editor-after-its-first-day.md) the editor.

## Part one: a file that is not UTF-8

A schema file and a snippet in Latin-1, as older editors on Windows write them. `'Müller'` arrives in the database of the customer as `M�ller`, with "Proven" and "Done", and nobody can find out afterwards which letter it was ([finding](../test-findings/2027-01-01-file-that-is-not-utf-8-writes-wrong-letters.md)). The files are read as UTF-8 with a reader that puts a sign in place of what it cannot read.

- **M7.40-AC-01** Every file that a command reads as text is read strictly: `schema/`, snippets, release files, baselines, `migace.yaml` and its relatives, a file that a part points at, and a file of rows. A byte that is no UTF-8 is an error of the command with the file, the line and the column, and the sentence that the files of a project are UTF-8. One function reads them all, and a test of `tools/` fails where a command reads a text another way. A byte order mark at the start of any of these files is left out, for `schema/` as for the others. The first page of the manual says the encoding.

## Part two: two things that are one

`mig make` takes a thing that goes and a thing that comes for one only when they are equal in everything but the name. So a field that is renamed and made longer in one commit is a new column and a dropped one, and a naming strategy, one line in the settings of Hibernate, drops every table with two words in its name and creates it anew, empty, with "Proven" ([finding](../test-findings/2027-01-01-rename-with-one-more-change-is-a-drop-without-a-todo.md)). Played by the review with a column that gets another name and a longer type: an add, a fill, and a drop with the note "Removed without confirmation".

The answer to question 83 stands: a removal is nothing special. A renamed thing is: a candidate of a rename is asked about in a terminal and is a `todo` without one (M6.1). So the candidates are what changes.

- **M7.40-AC-02 Candidates of a rename.** A column that goes and a column that comes in one table are a candidate when their types are of one family (texts; whole numbers; numbers with a point; dates and times; the same type), whatever else differs. A table that goes and a table that comes are a candidate when their names are equal without underscores and capitals, or when most of their columns are candidates of each other by name or by type. Several candidates for one thing are asked as one question with the choices. The answer "one thing" gives a rename, with the other changes behind it as parts of their own, or, where the type changes, the `todo` of M7.39-AC-13 and M7.36.
- **M7.40-AC-03 Nothing that may be a rename is dropped in silence.** Without a terminal, and with `--batch`, the part that drops a candidate is a `todo` that names the other half and both readings, and the build does not pass until a person has chosen. A removal that is no candidate stays what the answer to question 83 made it.
- **M7.40-AC-04** The cases of the tester's table for a year of a Hibernate project that were "a drop and an add" are cases of the round-trip test: the two naming strategies against each other, a field with another name and another length, another name and `nullable`, another name and another type, and a renamed table with a new column.

## Part three: values that move

Four findings in the part of `mig make` that finds a move (`moves.ts`) and proposes its copy, and one about a type.

- **M7.40-AC-05 A link that moves.** A `@ManyToOne` becomes a `@ManyToMany`: the column of the foreign key goes, a table comes that refers to both tables, and every link is lost without a `todo` ([finding](../test-findings/2027-01-01-links-are-lost-when-a-reference-becomes-many.md)). A column with a foreign key that goes, while a table comes whose foreign keys point to the table of that column and to the table that it referred to, is a move, found by the two keys and not by names. `mig make` writes the `todo` with the copy. The other direction, many that become one, is a `todo` that says that a copy has to choose.
- **M7.40-AC-06 One table, two targets.** A table of a hierarchy loses columns to two new tables with its key, and the column that says the kind is dropped in a part before the copies: the proposed copy makes every payment a card and cash ([finding](../test-findings/2027-01-01-proposed-copy-makes-every-row-of-a-hierarchy-both-kinds.md)). Where one table loses columns to more than one table in a run, the `todo` says that a copy of every row into each is hardly meant, names the other columns that leave the table as what may tell the rows apart, and the parts that drop them stand behind every copy.
- **M7.40-AC-07 The copy stands before what it reads goes.** The `todo` with a proposed copy stands before the first part that takes away a column or a table that the copy reads ([finding](../test-findings/2027-01-01-proposed-copy-reads-a-column-that-is-gone.md)).
- **M7.40-AC-08 A copy while the application deletes.** `insert … select` reads the rows as they were when it began, and the foreign key of the target is checked against the rows of now: a row that the running version deletes meanwhile stops `start`, with a message that reads like wrong data ([finding](../test-findings/2027-01-01-proposed-copy-fails-while-the-application-deletes.md)). The copy that `mig make` proposes, and the one of the page *Moving columns*, hold the rows that they read (`for key share`) where the target refers to the source; play it under a session that deletes, as the tester did, and hold it with a test on a server.
- **M7.40-AC-09 A large object is not its number.** `@Lob String` becomes a text: PostgreSQL casts the `oid` as a number, each text is replaced by the number of its large object, and that is proven ([finding](../test-findings/2027-01-01-lob-to-text-keeps-the-number-and-is-proven.md)). For a column of the type `oid` whose type changes, in either direction, `mig make` writes a `todo` that says what stands in such a column and names the statements that read and write the content, and never the plain cast. The generated test row of an `oid` column holds a real large object, so that a conversion that reads it can be proven and one that casts cannot.

## Part four: a script that is sent twice

A snippet has a part that its condition leaves out. The script of 1.2.0 runs, and then once more, which `psql` does without asking: the second run takes back that the snippet is complete, from `skipped` to `pending`. After the next `mig archive` the database is "too old" for every later release, and the release that the message names is the one it has ([finding](../test-findings/2027-01-01-script-sent-twice-locks-out-of-the-release-after-an-archive.md)). In the project itself `mig test` is red after the archive, because the proof sends a script twice.

- **M7.40-AC-10** A run that leaves a part out by a condition which was decided before (M7.28, part four) ends the snippet in the state that the first decision gave it. A test holds, for every state of a snippet and every kind of run (the same script again, with `--always`, by `psql`, with `decide_again`, a dry run), that a second run of the same script changes no state of the ledger. The tester's story is a scenario of `tests/mistakes/`.
- **M7.40-AC-11** `status` and a dry run say the refusal "too old" that the run would give, with the release to install first, and end with its error code; today they say "1 part would run" ([finding](../test-findings/2027-01-01-dry-run-does-not-see-a-database-that-is-too-old.md)). The list of refusals of M7.32-AC-02 gets the column: said by a dry run, yes for each.

## Part five: two histories that do not meet

The script of one product, sent into the database of another that is at a release: "Nothing to do", and the owner of the database does not start any more ([finding](../test-findings/2027-01-01-script-of-another-product-says-nothing-to-do-and-locks-the-owner-out.md)). The script knows a stranger by snippets that it does not have, and here there are none.

- **M7.40-AC-12** This is [M7.38](m7-38-the-history-of-a-build.md)-AC-07: a run whose script knows no release of the database, and whose releases the database does not name either, is refused as two histories that do not meet, before it stores anything. And the script writes the `name` of its project into the meta table and refuses a database with another name where both have one, so that the message can say which product the database belongs to. The name alone is no proof, it can change and be missing; it makes the message plain.

## Part six: a statement that rewrites a table

A change of a type is refused in both phases of a rolling upgrade. `alter table book alter column note type varchar(50) using upper(note)` keeps the type and does the same to the table: PostgreSQL writes it again under a lock, a read of one row waited 661 ms with a million small books, and the walk says "1.0.0 still works" ([finding](../test-findings/2027-01-01-warning-about-long-locks-does-not-exist.md)).

- **M7.40-AC-13** In a project with `ha.enabled`, a statement of MigQL with `using` is judged as a change of the type, whatever the type is afterwards, in both phases; the message names `update … batch` as the way that holds no lock. `mig compile` warns at a native part of the phase `start` whose text changes a type with `using`, as the editor warns at an index that holds writes up.
- **M7.40-AC-14** The warning about long locks "with measured durations", which two pages and the comparison with other tools show, is not built and is for after the prototype; M7.42-AC-06 takes it from the pages until then. What a build says today by the kind of a statement stays: the rules of the proof for a rolling upgrade, and the warnings of the editor.

## Part seven: a sequence and the rows of the proof

The answer of the review to question 188: **(b)**. The criterion M7.39-AC-16 as written asked a sequence for its next number, and the rows of a proof have keys that count down from the largest number of their type, so it would have found nothing and would have failed where an author did it right.

- **M7.40-AC-15** For each sequence that feeds a key by the rules of M7.39-AC-15, the proof compares the number that the sequence would give next, read from its state without asking for it, with the keys of the rows that were there before the upgrade: a key at or above that number fails, and the message names the part that M7.39-AC-15 writes. Rows that a walk writes after the upgrade do not count. M7.39-AC-17, the five kinds of the tester as cases of the round trip, is built with this comparison in place of the inserted row. The same for an identity whose options M7.41-AC-06 brings.
