---
type: journal
date: 2027-01-01
---

# M7.40: values that go without a word

Spec: [M7.40](../specs/m7-40-the-sixth-batch-values-that-go-without-a-word.md). This note grows with the parts.

## Part one: a file that is not UTF-8 (AC-01)

[Finding](../test-findings/2027-01-01-file-that-is-not-utf-8-writes-wrong-letters.md): a schema file or a snippet in Latin-1 was read with the sign for "not readable" in place of every letter that is no UTF-8, and that sign went into the script and into the rows of a customer, with every command saying that all is well. The proof could not see it, because both sides read the file in the same wrong way.

**One function reads them all:** `readText(file, name)` and `textOf(bytes, name)` in `core/src/text-file.ts`. It checks the bytes itself, by the rules of the standard: a short form of a letter and a half of a pair are refused, and the sign U+FFFD written in valid UTF-8 is taken. A byte that is no part of a letter throws `NotUtf8`, whose message names the file, the line and the column in letters, the number of the byte and its value, and says "The files of a project are UTF-8" and "Save the file as UTF-8." A command ends with the code 2 and that one line (`failed` in `cli/src/runner.ts`, which knows the error by its name, so that the start of a command loads nothing for it). The language server shows it as a refusal of the project.

**Read so:** the files of `schema/`, the snippets, the release files, the baselines, the file of rows of `mig baseline --rows`, `migace.yaml` and its relatives, the schemas of `mig schemas`, the answers kept for the LLM, and what the language server reads from the disk. A part has no way to point at a file, so there is nothing to read for that.

**A byte order mark** at the start of any of these files is left out by the same function. A schema file that began with one was a syntax error at a word that looked right ([finding](../test-findings/2027-01-01-small-things-of-the-states-of-a-project.md)).

**The rule as a test:** `tools/text-files/strict-reading.test.ts` fails where the code of a package reads a file with an encoding of Node. Four places are exceptions with a reason, all files of MIG-Ace itself: two notes of the catalogue, a grammar, and the package file that the start reads. `mig release` and `mig ha enable` keep the files that they may have to take back as bytes, which is more exact than before.

**The page:** *Getting started* says with the layout of a project that every file is UTF-8, shows the message, and says that a byte order mark is left out (`tools/website/the-encoding-of-the-files.test.ts`).

**Not read so:** what an author types in an editor, which the editor gives as a text.

Breaks: `tools/break-series/breaks/t5-a-file-that-is-not-utf-8.json`, fourteen, all noticed. Six entries of older files named lines that changed and were written again.

## A red run on Windows that was no defect

The run of `6493816` was red on Windows alone: in `migql/test/server/phases-on-server.test.ts` a statement of the other session took 5390 ms, against 5000 ms. The commit changed nothing that a run on a server uses. To tell a slow computer from a write that waits through the pause of a run, the coder played the test once more on this computer with a third session that holds `orders` for a second and a half, so that the run gets no lock at its first try and pauses for five seconds: the other session still never waited near the limit. So it was the computer of the workflow; the job was started again. If it comes back, the test gets the limit of a try and the pause as two numbers in place of one.

## Part two: two things that are one (AC-02 to AC-04)

[Finding](../test-findings/2027-01-01-rename-with-one-more-change-is-a-drop-without-a-todo.md): `mig make` took a thing that goes and a thing that comes for one only when they were equal in everything but the name. A field that got another name and a longer type was a drop and an add, and a naming strategy of Hibernate emptied every table with two words in its name, with "Proven".

**Columns.** A column that goes and a column that comes in one table are a candidate when their types are of one family (`ofOneFamily` in `cli/src/make/type-families.ts`): texts, whole numbers, numbers with a point, dates and times, or the same type. The pairs are found in turn (`inTurn` and `candidates` in `cli/src/make/changes.ts`): first by names that are equal without underscores and capitals, then by columns that are equal in everything but the name, then by the family. So `booktitle` finds `book_title` and not the next column of the same type.

**Tables.** A table that goes and a table that comes are a candidate when they have the same columns, as before, then when their names are equal without underscores and capitals, then when most of their columns fit (`mostColumnsFit`): a column of the same name with a type of the same family, or a candidate among the others, and "most" is more than half of the columns of the larger table.

**What follows a rename.** Nothing new was needed: the comparison reads the older state as if the rename had happened, and what is left to compare comes out as the parts that it always was, a change of the type, the mandatory rule, a new column. Where the type changes so that a conversion is needed, the part is the `todo` of M7.39-AC-13.

**Without an answer (AC-03).** A candidate that nobody decides is written as a rename with the `todo` that names both readings, as an exact candidate always was, and the build does not pass with a `todo`. So nothing that may be a rename is dropped in silence; the part that would drop it does not exist until a person says "two things".

**The cases (AC-04)** are in `cli/test/make/round-trip.slow.test.ts`: a column with another name and a longer type, with the mandatory rule, with another type of its family; the naming strategy that takes the underscores away and the one that quotes every name with its capitals; a renamed table with a new column, and one whose column has another name and another length. A test of its own holds that they are written as renames and take nothing away, because a drop and an add reach the same schema.

**Not built:** "several candidates for one thing are asked as one question with the choices". Today each pair is one question, and a column is offered the closest fit only; an answer "no" does not offer the next one. That needs another form of the question in the terminal and is the next step of this part.

**A choice to know:** two types of no family are the same type or nothing, so `json` and `jsonb`, or `uuid` and a text, are two things. And two tables of like shape, such as two lists of names, are a candidate by their columns alone; the price is one question or one `todo`.

Page: *Generated snippets* says the rules (`tools/website/candidates-of-a-rename.test.ts`). Breaks: `tools/break-series/breaks/m7-40-candidates-of-a-rename.json`, eleven, all noticed after two tests were added for the two that were not.

## The red run of `c568ac2` on Windows: a notice and one statement

Two things, both on Windows alone. In `migql/test/server/hard-cases.test.ts` the test of the owner of a schema compared every notice of a run, and the run said once that a transaction of the server itself was open when its index was built; the filter that another group of the file has for that line since it was first seen is now at the top of the file and used there too. And the coverage of statements was 98.99 %, one statement below the limit. A run on this computer gave 99.04 %; the terminal question for the zone of a time (M7.39-AC-07) had no test and has one now, which covers two statements more. The margin on Windows stays small: about three statements.

The tester's finding of the afternoon, a later unique constraint that stops at the generated rows of an earlier release, is question 194.

## Part three, first step: the copy stands before what it reads (AC-07)

[Finding](../test-findings/2027-01-01-proposed-copy-reads-a-column-that-is-gone.md): an entity became an embedded value, `address` went and `customer` got `street`. The `todo` with the proposed copy stood at `drop table address`, behind the part that drops `customer.home_id`, which the copy reads; a person who put the copy "before this part" was told that a column does not exist.

The drop of the reference cannot stand behind the drop of the table, so the `todo` moves: a removal whose columns move says which columns its proposed copy reads to join the rows (`readByCopy` in `cli/src/make/moves.ts`, `copyReads` of a part), the removal of a column says which column it takes away (`drops`), and the order puts the `todo` at the first part before it that takes one of them away (`withCopiesBeforeWhatTheyRead` in `cli/src/make/order.ts`). The part that had the `todo` keeps `copiesTo`, by which the tables of a copy are one snippet. A part that has a `todo` of its own keeps it, and the one of the copy stays where it was.

The tester's schema is a test of the round trip, and the page *Moving columns* says where the `todo` stands. Breaks: `tools/break-series/breaks/m7-40-the-copy-before-what-it-reads.json`, nine, all noticed after one more case.

## Part three: one table, two targets (AC-06)

[Finding](../test-findings/2027-01-01-proposed-copy-makes-every-row-of-a-hierarchy-both-kinds.md): a hierarchy of Hibernate went from one table to joined ones. The two proposed copies put every payment into `card` and into `cash`, and `payment.dtype`, which says the kind, was dropped two parts before them, without a word.

- **The order.** A column that leaves a table and moves nowhere goes behind the removals of that table which propose a copy: those parts give `copied:<table>` and the plain removal needs it (`copiedFirst` in `cli/src/make/parts.ts`), so the order that the parts always had does the rest.
- **The text.** A move knows the other tables that get columns of its table, where there are several (`among`), and the columns that leave the table in parts of their own and move nowhere (`alsoLost`; `withMoves` in `cli/src/make/moves.ts`). The `todo` says then that a copy of every row into each is hardly meant, and names the other columns as what may tell which rows belong where. The second sentence is also said for one target: the finding names it as the general case, "every move where not all rows of the old table belong into the new one".
- For a table that goes as a whole, its other columns go with it in the part of the copy itself and are not named.

The tester's schema is a test of the round trip, without its check of the kinds, which the generated row of the trip does not pass. Page: *Moving columns*. Breaks: `tools/break-series/breaks/m7-40-one-table-two-targets.json`, nine, all noticed; three older entries were written again.

## Part three: a link that moves (AC-05)

[Finding](../test-findings/2027-01-01-links-are-lost-when-a-reference-becomes-many.md): a book had one author and has several from the next release on. Hibernate names the column of the new table after the field, `authors_id`, so no name said that the links move: `book.author_id` was dropped without a `todo`, and no book had an author afterwards.

- **Found by the two keys.** A column that goes and is a reference, while a table comes that refers to the table of that column and to the table that it pointed to, each by one key of one column, is a move of links (`linksOf` in `withMoves`, `cli/src/make/moves.ts`; `Move.link`). The removal is a `todo` of its own kind, "Copy the links first if they stay", with the statement written from the two keys: `insert into book_author (book_id, authors_id) select id, author_id from book where author_id is not null`. The condition is the tester's: without it the copy stops at the first book without an author.
- **The other direction.** A table that refers to two tables goes while one of the two gets a column that refers to the other (`choicesOf`, `Move.choice`). The `todo`, "Choose which link stays if the links move", says that a row keeps one of its links and that a copy has to choose, and proposes the statement that takes the smallest.
- **One snippet.** The part names the other table in `copiesTo`, as every move does, so both tables are one snippet and the test rows of the new table come after the copy. That was the second half of the finding: in two snippets the generated row of `book_author` stood in the way of the right copy.
- A move by an equal name stays what it was and wins; two new tables that would both fit leave the removal as it was.

**Not built, and not in the criterion:** a one-to-one reference that is turned round, `book.author_id` to `author.book_id`, the third case of the finding.

**Not played:** `mig test` with the proposed copy in its place, on a project. The round trip holds the parts, the one snippet and the text of each `todo` for both directions.

Page: *Generated snippets* has a row for each of the two kinds. Breaks: `tools/break-series/breaks/m7-40-a-link-that-moves.json`, twelve, all noticed.

## Part three: a copy while the application deletes (AC-08)

[Finding](../test-findings/2027-01-01-proposed-copy-fails-while-the-application-deletes.md): `insert … select` reads the rows as they were when it began, and the foreign key of the new table is checked against the rows of now. An order that the running version deleted in between stopped the phase `start`, with a message about a foreign key that reads like wrong data; at 100,000 orders five deletes a second were enough.

- **The proposal.** A copy that inserts rows which refer to the rows that it reads ends with `for key share` (`HOLDS` and `holdsItsRows` in `cli/src/make/moves.ts`): the insert into a new table with the key that points back, and the copy of links of AC-05. An insert without such a key and an update do not.
- **The `todo`** says why, and that the part is a native one, because MigQL has no such clause (`HELD` in `cli/src/make/todos.ts`). The tester met it: under `do:` the statement is refused at the word `for`.
- **The page** *Moving columns* has its three copies as native parts with the lock, says in one paragraph what it is for and what it costs, a delete that waits until the copy is done, and its acceptance test proves them as before. Two paragraphs of AC-06 and AC-07 that stood between a sentence and its example are behind the example now.
- **On a server:** `migql/test/server/copy-while-deleting-on-server.test.ts` takes the statement from the page and plays one delete that is committed while the copy waits for its row. Without the lock the copy stops at the foreign key and copies nothing; with it, the 99 orders that are there have their row.

**Not done:** MigQL did not get the clause. It is PostgreSQL's alone, and whether the language takes it is a matter of its own; the native part is what the finding proposes. The wait of a delete behind a long copy is not measured.

Breaks: `tools/break-series/breaks/m7-40-a-copy-while-the-application-deletes.json`, six, all noticed.

## Part three: a large object is not its number (AC-09)

[Finding](../test-findings/2027-01-01-lob-to-text-keeps-the-number-and-is-proven.md): `@Lob String` became a text. PostgreSQL casts an `oid` as a number, so each text was replaced by the number of its large object, and that was proven; the conversion that reads the content failed in the proof, because the generated row had the number 1, which names no object.

- **The generated row.** A generated value of a column of the type `oid` is a real large object whose content is the name of the column, `lo_from_bytea(0, convert_to('<column>', 'UTF8'))`, one of its own for each row and column (`plainValue` in `databases/postgresql/src/test-rows.ts`). It stays through the dump and the load of a baseline, which a test holds with the database in memory.
- **`mig make`.** For a change of the type from or to `oid` the part is native SQL with the conversion (`largeObjectConversion` in `cli/src/make/parts.ts`): `convert_from(lo_get(c), 'UTF8')` into a text, `lo_get(c)` into bytes, `lo_from_bytea(0, …)` the other way. It always has the `todo` "Say whether … holds large objects", which says what stands in such a column and what the cast would do; the question for a conversion is not asked. A column that holds plain numbers gets its `using` taken away by the person.
- **Another type than a text or bytes,** such as `bigint`, keeps the question of every change of a type: there the number is what is meant.

**A baseline that exists** has the number 1 in its `oid` columns, as `mig baseline` wrote it before. The conversion stops there with "large object 1 does not exist", which the `todo` names; such a baseline is made again or gets a row of its own.

Page: *Generated snippets* has the row of the `todo`. Breaks: `tools/break-series/breaks/m7-40-a-large-object.json`, eight, all noticed.

## Part four: a script that is sent twice (AC-10, in work)

[Finding](../test-findings/2027-01-01-script-sent-twice-locks-out-of-the-release-after-an-archive.md): a snippet has a part that its condition leaves out. The script runs, and then once more, which `psql` does without asking: the second run took back that the snippet was complete, from `skipped` to `pending`. After the next `mig archive` the database was "too old" for every later release.

**The cause** is as the tester thought. At the end of a snippet the script called it `skipped` where *this run* had left a part out (`migace_snippet` in `databases/postgresql/src/script.ts`). A part whose condition was decided by an earlier run of the same script records nothing in a later one (M7.28, part four), so the second run found no such row and wrote `pending`.

**The repair:** a snippet is `skipped` where this run left a part out, or where the newest row of one of its parts says `skipped`, whoever wrote it. A part that ran after it had been left out no longer counts: with another part still to run, the snippet is `pending`, which a test holds with a rolling upgrade.

**The tests** (`migql/test/script/behaviour.test.ts`): for a snippet that is done, skipped, retired, failed and one that came with the install, a second run of the same script, one with `decide_again` and a dry run change no state of a snippet. And the tester's story in `archive.test.ts`: the script of the release before twice, then the release that has the snippet archived, which runs.

**The text of the script changed,** so the expected files of the bookshop, its release files, those of the sample and the fingerprint in `tools/fingerprint/` are written again.

**Still to do of AC-10:** the story as a scenario of `tests/mistakes/`, whose form has no archive and no second run of a script yet, and the second run by `psql` in `migql/test/server/psql.test.ts`. AC-11 is not begun.

Breaks: `tools/break-series/breaks/m7-40-a-script-that-is-sent-twice.json`.

## A job that never started

The run of `7d2c028` ended red with nothing wrong in it: its job `samples (macos-latest)` waited 57 minutes for a computer and was cancelled before a step ran. Such a job has no log, GitHub answers "not found" for it, and `node tools/workflow-result.mjs` ended with that error in place of the result. The tool now names such a job, "cancelled before a step ran; it has no log. Run it again.", and asks for no log (`failedJobs` in `tools/workflow-result/result.mjs`). The job was started again through the API of GitHub.

## Part four: a dry run says "too old" (AC-11)

[Finding](../test-findings/2027-01-01-dry-run-does-not-see-a-database-that-is-too-old.md): `status` and a dry run said "1 part would run" on a database that the run refuses as too old, and ended with 0. Somebody who looked before an upgrade learned in the evening of the upgrade that there is a release to install in between.

- **The script.** The section that asks the ledger for the archived snippets left a dry run out, because a dry run has no run of its own (`migace_archived` in `databases/postgresql/src/script.ts`). It asks now, and the dry run ends as the run would, with the same words and the release to install first. It writes nothing.
- **Every refusal, on a server.** `migql/test/server/refusals-on-server.test.ts` plays the dry run of each refusal before the run itself: it says the same words, fails, and leaves the ledger, the table of runs and the log as they were. One more refusal was not said by a dry run, and is now: **a session that holds the lock of a run already**, as a pooler in transaction mode gives it. The dry run took the lock in the shared form, which the same session always gets, and went on; the question stands before that now. The refusal of the parameter `dry_run` itself has no dry run.
- **`status`** of the Java runner printed what the run would stop at, and ended with 0. It ends with 1 now where a run would stop; a database that has been further than the script stays a 0, because there nothing is to run. `migrate --dry-run` ended with 1 already where the script fails.

The text of the script changed again; the expected files and the fingerprints of the bookshop are those of this state.

Breaks: `tools/break-series/breaks/m7-40-a-dry-run-says-too-old.json`.

## AC-10: the run by `psql`, and the scenario as a question

The second run by `psql` is held on a server: the test of `migql/test/server/psql.test.ts` that sends the script a second time by `psql`, by the runner and by the Java runner asks the state of the snippet after each, and it stays `skipped`.

The story as a scenario of `tests/mistakes/` is question 195: a scenario there is a release with a part that fails, and this story has none. Until the answer the criterion is held by the tests of the script and of the server.

## Three findings of the afternoon on the candidates of a rename

- **A new check before the rename of its column** ([finding](../test-findings/2027-01-01-changed-check-comes-before-the-rename-of-its-column.md)): a field with an enum got another name and the enum one more constant, and the part that adds the new check stood before the rename. A new check needs the columns that it names now, as a key and an index always did (`add-check` in `cli/src/make/parts.ts`), so it stands behind the rename that gives one of them its name. A case of the round trip holds it, also for a project with rolling upgrades.
- **A new field that takes the old name** ([finding](../test-findings/2027-01-01-old-name-used-again-puts-the-values-under-the-wrong-field.md)): no schema shows that rename. The page *Generated snippets* names it as the one rename that `mig make` cannot see, and says to write it by hand or to make the two changes in two releases.
- **A rename and one more change in a rolling upgrade** ([finding](../test-findings/2027-01-01-what-stands-beside-a-rename-is-refused-in-a-rolling-upgrade.md)): five forms that the proof refuses, each with a form that is proven. That is question 196.

The tester played the copy with the lock again: no `start` failed in 42 plays, and a delete of a copied order waits up to 4.7 seconds at a million orders.

## Part five: two histories that do not meet (AC-12, which is M7.38-AC-07)

[Finding](../test-findings/2027-01-01-script-of-another-product-says-nothing-to-do-and-locks-the-owner-out.md): the script of a bookshop, sent to the database of a toy shop that was at a release and had run no snippet yet, said "Nothing to do", and the toy shop did not start any more. The script knew a stranger by snippets that it does not have, and here there were none.

**Two histories.** The section that asks whether a database has been further (`furtherSection` in `databases/postgresql/src/script.ts`) refuses one more case, before anything is changed or stored: the database is at a release, the script says what it is, the script does not have that release among those before its own, by its fingerprint or by its name, and the database does not name the script either. The message names both, says "The histories of the two do not meet", and to send the script to the database that it belongs to. It is a refusal of its own in `REFUSALS`, "a database of another history", and not the error code of a database that has been further: an application that migrates at its start must not take it for a rollback and go on.

**Who still runs:** the same release built again, a build after the release of the database, a script that names the release of the database by name with another fingerprint, as after a build with another version of MIG-Ace, a script that says nothing about releases, as in a project without release files, and a database at a build without a release. In each of these nobody can tell, or the two meet.

**One behaviour changed that a test of M7.39-AC-19 held:** a build after 1.4.1 on a database at 1.5.0, where neither knows the other, ran until now, "nothing says which of the two is older". It is refused now, as another history. The criterion of M7.38-AC-07 says exactly this case.

**The name.** A script says the name of its project in a line `-- @migace name <name>`, which `mig compile` writes from the setting `name` (`aboutOf` in `cli/src/script-about.ts`). The fingerprint leaves the line out, as the other lines that say what a script is, so a project that gets a name has the fingerprint that it had. A run that ends well stores the name in the meta table; a script without a name leaves the one that is there. Where both have a name and they differ, the run is refused with both, "This database belongs to toyshop …", whatever the releases say. A test of M7.10 said that the script of a project with a name is the script of the project without: it is so but for that one line now.

Page: the host's page of messages has both, under "A database of another product". Breaks: `tools/break-series/breaks/m7-40-two-histories.json`, twelve.

**A snippet says more.** Where the ledger has a snippet that the script never had, the message of before stays, "This database has run the snippet …", with its error code: it names the change, and it is what a later build of the same product looks like. The two histories are asked only where no snippet says anything, which is the young product of the finding. The first full run on a server showed this: three plays of an older script got the new words in place of the better ones.

**On a server:** `migql/test/server/refusals-on-server.test.ts` plays the script of another product on a database at its first release that has run no snippet, by the runner and by `psql`, with and without phases, and the dry run of each first: the same words, nothing changed, the start check of the installed version passes, and the next release goes through. Two older plays of that file built a release without saying which releases it has before it; they say it now, as a project with release files does.

**Not done:** the start check of an application (`MigAceCheck`) does not read the name; it says as before that the database is at another release.

## Part six: `using` in a rolling upgrade (AC-13)

[Finding](../test-findings/2027-01-01-warning-about-long-locks-does-not-exist.md): `alter table book alter column note type varchar(50) using upper(note)` keeps the type, so the walk of a rolling upgrade compared two equal schemas and said "1.0.0 still works", while PostgreSQL wrote the whole table again under a lock.

The build decides it, because no comparison of schemas can (`compilePlan` in `migql/generators/postgresql/plan.ts`): in a project with `ha.enabled`, a statement of MigQL that gives a column a type with `using` is an error of its part, in the phase `start` and in the phase `finish`, whatever the type is afterwards; the message names `update … batch`. A native part of the phase `start` whose text does the same, in either spelling of the statement, gets a warning, and none in the phase `finish`, where the older version no longer runs. A snippet that the HA baseline has is left alone, as for every rule of a rolling upgrade, and so is a project without rolling upgrades.

`mig make` writes a conversion as `using` since M7.39-AC-13. In a project with rolling upgrades such a part is refused by the build now, where the proof refused the change of the type before: a rename that changes the type, M7.36, is the way there.

Page: *Zero downtime*, under the locks. Breaks: `tools/break-series/breaks/m7-40-using-in-a-rolling-upgrade.json`, five, all noticed.

## Part seven: a sequence and the rows of the proof (AC-15, in place of M7.39-AC-16)

The tester's finding of 31 December: an entity went from numbers of its own to a sequence, the sequence started at 1, the proof passed, and the first new row of the application met a key that existed. M7.39-AC-15 made `mig make` write the part that sets the sequence behind the rows; nothing held a project whose author left it out. As the criterion was first written, the proof would have asked the sequence for a number, which finds nothing with the rows of a proof, whose keys count down from the largest number of their type (question 188).

**What the proof does now** (`cli/src/sequence-behind-the-rows.ts`, called from `advance` in `cli/src/test-command.ts`): before an upgrade it asks which sequences the database has, and the highest key of each table that a sequence of `schema/` feeds which the database does not have yet. After the upgrade and the comparison of the schemas it reads the state of each such sequence, without asking it for a number, and says what it would give next: its first number where it gave none, its last number and the increment otherwise. A key from before at or above that number fails the proof, in three lines: the sequence and the number, the table and the key, and the statement of M7.39-AC-15 to write in a part.

- **Which key a sequence feeds** is the rule of `mig make`, one function now for both (`keyFedBy` in `cli/src/make/fed-key.ts`): the default of a column, or the name `<table>_seq` with a key of one column of numbers.
- **A sequence that the database had before** is left alone. It has fed its table all along, and the generated rows of a baseline have keys far above it, which is no defect of a project.
- **A table that the upgrade creates** has no key from before, and an install has no rows: neither is asked.
- The rows that an upgrade inserts on its way, the test rows of its snippets, are not counted: the keys are asked before the run.

**The walks too.** A walk of a rolling upgrade asks the keys when it has reached its release, before it writes rows of its own, and compares after the phase `finish` (`cli/src/ha-proof.ts`); its failed step is "finish: 1 sequence below the rows".

**Not done:** an identity, which waits for M7.41-AC-06; a table or a column that the same upgrade renames, whose key from before is not found under the new name; and M7.39-AC-17, the tester's five kinds as cases of the round trip, which plays `mig make` and not the proof and needs the comparison there.

Test: `cli/test/sequence-behind-the-rows.slow.test.ts`, with the built command. Breaks: `tools/break-series/breaks/m7-40-a-sequence-and-the-rows.json`, four, all noticed.

## The check of sequences refused three right changes

[Finding](../test-findings/2027-01-01-proof-refuses-a-sequence-that-keeps-its-position.md), a few hours after the check was pushed. One sequence for two tables became one for each, `mig make` renamed the old one, and the proof took the renamed sequence for a new one: it asked which names the database had before. It asks now what the sequences are, by their number in the catalog, which a rename keeps (`BeforeTheUpgrade.sequences` in `cli/src/sequence-behind-the-rows.ts`). A test plays the rename with the built command.

The two other cases, a new sequence that starts at a chosen number and a sequence named after its table that numbers another column, come from measuring with the made-up keys of a proof. They are question 197, with three ways.

## AC-16: the trigger of a rename fires last

Built on 2 January 2027, after the tester's [finding](../test-findings/2027-01-02-proof-of-a-rename-is-decided-by-the-clock.md) showed what the look of the phase `finish` for rows that differ, built the same day, does to a project with a trigger of the application on the renamed column: the upgrade stops on every server, and the proof in memory passes five times of six, because its clock has whole milliseconds and the two times of a row are mostly equal there. The criterion had been in the order since 1 January and I had overlooked it.

- **The name.** The trigger is called `~<prefix>sync_<table>_<column>`: the name of its function behind a tilde (`syncTrigger` in `migql/generators/postgresql/rename-in-phases.ts`). PostgreSQL fires the `before` triggers of a row in the order of their names as bytes, and the tilde stands behind every letter and digit, so the trigger sees the row as `set_…`, `trg_…` and `update_…` leave it. The function keeps its name. The reader knows the trigger under both names (`ofMigAce` in `schema-reader.ts`).
- **The look at `start`.** The first step of the rename asks the catalog for a `before` trigger for rows of the table whose name sorts still later, and stops before it changes anything, with that name and what to do. A trigger for a statement and a trigger that fires after the row is written change no column and count for nothing. The trigger of another rename of the same table is one of MIG-Ace and is left out.
- **The look at `finish`.** The same look again, before the old column goes, for a trigger that came to the table between the phases.
- **A rename that an older build started** has its trigger under the name without the sign. The phase `finish` drops the trigger under both names.

The message of the rows that differ says "this step changed nothing" now, since the copy of the phase `start` did change rows, and names the triggers of the table for the repair.

Not built: a dry run and `status` do not make the look; the criterion asks for it. And the proof in memory still has a clock of whole milliseconds, so two times of one statement can be equal there that never are on a server; with this criterion the rename no longer depends on it.

Tests: `migql/test/script/rename-in-phases.test.ts`, `migql/test/plan/ha-columns.test.ts`, `databases/postgresql/test/reader.test.ts`. Breaks: `tools/break-series/breaks/m7-40-the-trigger-of-a-rename-fires-last.json`.

## AC-16, the day after: which trigger counts, and a value that a trigger sets

Three findings of the tester about the trigger of a rename.

- **The look for a trigger that fires later** ([finding](../test-findings/2027-01-02-check-for-a-later-trigger-stops-at-one-that-is-switched-off-and-misses-one-of-a-partition.md)) stopped at three triggers that cannot do anything, one that is switched off, one that fires for the rows of a replication alone, and one that fires only when a row is deleted, and it missed a trigger that hangs on one partition alone, which was found at `finish`, by rows that differ. The look leaves the three out now and goes through the partitions of the table at every depth; the message names the partition (`firesLast` in `rename-in-phases.ts`).
- **A column whose value a trigger of the application sets**, such as the time of the last change, could never be renamed in a rolling upgrade ([finding](../test-findings/2027-01-02-time-that-a-trigger-sets-can-never-be-renamed-in-a-rolling-upgrade.md)): the proof of M7.35 writes a value of its own into the column as the older version and asks for it after `finish`, and the trigger had replaced it the moment it was written. The proof asks the column right after each of its two writes whether it holds the value, and only a value that the column kept can be reported as lost (`kept` in `databases/postgresql/src/probe-values.ts`). So what the trigger wrote is not followed; the older version does not keep the value that was asked for either.
- **A test row that meets the trigger of before** ([finding](../test-findings/2027-01-02-test-rows-come-before-the-triggers-so-a-rename-behind-a-trigger-is-red.md)) is question 205.

Breaks: three more in `m7-40-the-trigger-of-a-rename-fires-last.json`, and `t14-a-value-that-a-trigger-replaces.json`.
