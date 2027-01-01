---
type: spec
status: in work
---

# M7.39 The fifth batch: what two versions write, and the changes of an ordinary week

Ten findings of the tester from the afternoon and evening of 31 December, and one of the review; see the [journal](../journal/2027-01-01-review-of-the-coder-and-the-fifth-batch.md). Three of them lose or change values, and in one of those three MIG-Ace's own construct is the cause. The review played four in plain SQL on PostgreSQL 16 and read the cause of each in the code.

## Part one: the rename in two phases

### Two renames of one column in one upgrade

`customer.mail` becomes `email` in 1.1.0 and `address` in 1.2.0, both times with `column-rename`. A database goes from 1.0.0 to 1.2.0 in one rolling upgrade. Between the phases the old version writes `mail` and the new one `address`. After `finish`, what the old version changed is the value of before, and what it inserted is empty, and `mig test` said "Proven" for the walk from 1.0.0. No part of an author is in it.

Each rename has a trigger of its own, `<prefix>sync_customer_mail` and `<prefix>sync_customer_email`. PostgreSQL fires the triggers of a table in the order of their names, each once. `…email` comes before `…mail`: it finds `email` unchanged, then `…mail` copies `mail` to `email`, and nobody carries the value on. With other names the order is the other one, and then the old version does not see what the new one writes. For a chain no order is right in both directions. Played by the review with two such triggers: the update of the old version does not reach the third column, and its insert leaves it empty.

- **M7.39-AC-01 The proof does not say "Proven".** A walk that takes two renames of one column in one upgrade fails. First hold the tester's play against the values of M7.35-AC-01, which were built after the finding: if they find it, say so in the journal with the message they give. Whether or not they do, the build says it by the shape of the project before any walk: the column that this release renames was renamed by the release R, and an installation that takes both in one rolling upgrade would lose what the older version writes; move the HA baseline to R or later. The same holds for every pair of constructs that keep two places the same: a rename and a rename with a conversion (M7.36), and a rename of a column that has a guard of M7.37.
- **M7.39-AC-02** Chains that are right, one function for all the columns of a chain that carries a value through them, are for after the prototype, with the tester's analysis. The page *Upgrade without downtime* says the rule of AC-01 where it describes the rename.

### A value that is equal and not the same

The trigger and the copy of a rename ask `is distinct from`, which is the equality of the type. A `numeric` that the old version changes from `1.0` to `1.00`, a `citext` or a text with a collation that ignores case in which somebody corrects a capital letter: the write is not carried, and after `finish` the correction is gone. A `json` has no equality at all: `start` stops at the copy with the trigger already there, and from then on every update of the old version fails with `operator does not exist: json = json`.

- **M7.39-AC-03** The trigger and the copy ask whether a value was written again, not whether it means something else: a comparison that tells `1.0` from `1.00` and `anna` from `Anna` under every collation, and that every type has. Two candidates for the coder to try, neither tried by the review to its end: the values as texts under the collation `"C"`, and the comparison of stored records (`*<>`). The conversion of M7.36 uses the same. `RENAMED_COLUMN_CASES` gets: a `numeric` without a scale, `json`, `jsonb`, a text with a collation that ignores case, and `citext` where the server of the test has it, which is the point of that test and no use of an extension by the bookshop.
- **M7.39-AC-04** Nothing of a rename is left behind by a `start` that stops: where the copy fails, the trigger that the part made goes with it, so that the old version writes as before. That is the `undo` of the step, run when the step after it fails in the same part.

### A partitioned table

The copy of a rename counts the blocks of the table, and a partitioned table has none itself. So the portions end after the first, and the last statement, meant for what the portions did not reach, changes nearly all rows at once: with a million rows in three partitions a write of the application waited up to 2.6 seconds, and 852 of 12,082 writes waited more than half a second. With the giving way of M7.32-AC-06 that statement starts again with everything whenever it meets a row of the application.

- **M7.39-AC-05** The copy goes through the partitions of a table, each in portions by its own blocks, down to the leaves of a tree of partitions; the last statement is for the rows that were written meanwhile and no more. `batch` is held against the same case. A test on a server with a table of three partitions and a session that writes: no statement of the copy touches more rows than a portion. M7.25-AC-02, a baseline of a project with a partitioned table, is the way for the tester to play it with its own script.

## Part two: times and portions

### The same release, another time

A `LocalDateTime` becomes an `OffsetDateTime`: `timestamp` to `timestamptz`. PostgreSQL converts with the time zone of the session. The JDBC driver sets that to the zone of its Java machine, and `psql` leaves the one of the server. The same script turned `12:00` into 12:00 from a computer in UTC, 11:00 from one in Berlin and 17:00 from one in New York, with "Proven" and "Done" each time. Nobody can tell later which rows were shifted. The review played the statement in a session of New York: 17:00.

- **M7.39-AC-06 A run has a time zone of its own.** The script sets `timezone` for its session, as it sets `search_path` and `standard_conforming_strings`, by the rule of M7.32-AC-13, and gives back what was there. The value is `UTC`, unless the project says another one (`postgresql.time-zone`; provisional), and the databases of `mig test`, of `mig make` and of an editor use the same, so that the proof proves what a run does. This follows the answer to question 152: what a statement means does not depend on who sends the script. A run says once when the session came with another zone.
- **M7.39-AC-07 The question that matters.** Where a column changes between `timestamp` and `timestamptz`, `mig make` asks in which zone the times were written, and writes the conversion with that zone (`using at at time zone 'Europe/Berlin'`, with AC-13) or as a `todo` with `?`. `mig compile` warns at a part of MigQL that changes a column between the two types without a conversion, and at one that takes the date or the time of day of a `timestamptz` without a zone. The pages on data parts and on generated snippets have a paragraph.
- **M7.39-AC-08** A test on a server runs one script through the runner of the tests with three zones of the client and through `psql`, and holds that the rows are the same.

### `batch` by a key that is a UUID

- **M7.39-AC-09** `migace_batch` finds the end of a portion with `max`, which PostgreSQL does not have for `uuid`: `function max(uuid) does not exist`. It takes the last row of the ordered selection in place of it, so that every type that can be ordered works. The test of `batch` plays the key as `bigint`, `numeric`, `varchar`, `date`, `timestamp`, `timestamptz` and `uuid`.

## Part three: what the proof does not ask

### A check in `finish` that rows of the old version break

A constant of an enum gets another name, `GOLD` to `PREMIUM`: the old check goes in `start`, the rows are converted in `start`, the new check comes in `finish`, as the page asks. Between the phases the old version writes `GOLD` again. `mig test`: "Proven". `finish` stops at the check, when no old instance is left, and the person at the upgrade is a host who does not know what `GOLD` was to become. The same pattern with a mandatory column is found by the proof, because an empty value is among the values that a walk writes.

- **M7.39-AC-10** For a check that a part adds in the phase `finish` to columns that an older release writes, the walk writes, as the older version and between the phases, a row that the older release may write and the new check refuses: for lists of values, which is what Hibernate writes for an enum, each value of the difference; for a range, a value outside it. The walk then fails where it fails today for a mandatory column, and its message says the way: convert once more in `finish`, before the check. Where the proof cannot make such a value, the walk says a note at the part: rows that the older version writes until `finish` have to pass this check. The same for a unique constraint and a foreign key that come in `finish`, as far as a value can be made.

### A new table that refers to an old one

A new table `shipment` with a foreign key to `orders`. From the phase `start` on, the old version cannot delete an order for which a shipment exists, and after the copy of a split it cannot delete any order: it does not know the table and cannot delete there first. "Add a table: yes" says the page. With the reference in `finish` it is worse: the delete goes through, the shipment is left alone, and `finish` stops.

- **M7.39-AC-11** The comparison of a walk knows a third thing that an older version does, beside inserting and updating: it deletes. A foreign key of a new table, or a new foreign key, that points to a table of an older release with `no action` or `restrict` is a note of the walk at the part: the older version cannot delete a row that the new table refers to; `on delete cascade`, or `on delete set null`, lets it. It is a note and no failure, because many applications never delete such a row. The first line of the table on the page gets the condition, and `mig make` says the note in the `todo` of a split.

### Rows that every new database needs

A part inserts the rows of a new table `genre`, as the bookshop does for `order_status`. The author forgets the second place, `schema/`. The upgraded database has two rows, a new one has none, and `mig test` says "Proven". The pages offer the check for it, the setting `reference-tables`, which is not built.

- **M7.39-AC-12** `mig test` has both databases side by side. Where a table has rows in the migrated database that a part of a snippet inserted with fixed values, and the installed database has none or others, it says so as a warning with the table, the rows and the page. The pages *New and existing databases* and *Configuration* say that `reference-tables` is not built, and what is.

## Part four: `mig make` in an ordinary week

### `using`

`mig make` and the manual ask the author to "give the conversion with using", and MigQL answers `Unexpected "using"`.

- **M7.39-AC-13** `alter table … alter column … type <type> using <expression>` is a statement of MigQL, with the expression over the column as every expression of MigQL, and `postgresql: <SQL>` where MigQL lacks the function. The construct has its expected files, its text for administrators, its undo as far as there is one, and the editor completes the column. The `todo` of `mig make` and the page name a form that works.

### A new sequence for old rows

Five ordinary changes of a Hibernate project, each with a sequence that is new for a table with rows: the move from Hibernate 5 to 6 (one `hibernate_sequence` becomes a sequence for each entity), a renamed table (`customer_seq` becomes `client_seq`), another `sequenceName`, and a change between an identity and a sequence in both directions. `mig make` writes `create sequence … start with 1`, `mig test` says "Proven", and the first row that the new application saves fails with a duplicate key, at 2,500 rows as at 200. With rolling upgrades the new version fails right after `start`.

- **M7.39-AC-14 A renamed sequence is renamed.** Where a sequence goes and one comes with the same properties, `mig make` asks whether it is the same one, as for a column, and first of all where a table is renamed in the same run and the names follow it. `alter sequence … rename to …` keeps the position.
- **M7.39-AC-15 A new sequence starts behind the rows that are there.** For a new sequence that is to feed the key of a table with rows, `mig make` writes a part that sets it behind the highest key. It knows the table where the sequence is named after it (`<table>_seq`, the name that Hibernate gives), where a column has it as its default, and where an identity becomes a sequence or the other way round; elsewhere a `todo` asks which table takes its numbers there. The statement is the one that the tester proved against a running application with blocks of numbers: `setval('<sequence>', (select max(<key>) from <table>))`, which leaves the sequence alone for an empty table. Three of the five forms that the tester tried are wrong for Hibernate's blocks; the part has the form that works, and the page says why. In a project with `ha.enabled` the older version goes on taking numbers from the old place until `finish`, so the new sequence starts far above, by a distance that the project can set, as M7.35-AC-09 says for a changed increment.
- **M7.39-AC-16 The proof asks a sequence for a number.** After every upgrade, `mig test` takes the next number of each sequence that feeds a key by the rules of AC-15 and fails where a row of the table has a key in the block that this number opens. The test rows bring their own keys, which is why no step ever asked. **Answered by the review on 1 January, question 188: way (b).** The rows of a proof have keys that count down from the largest number of their type, so the criterion as written finds nothing and fails where an author did it right. It is replaced by [M7.40](m7-40-the-sixth-batch-values-that-go-without-a-word.md)-AC-15, and AC-17 is built with that comparison.
- **M7.39-AC-17** The five kinds of the tester, as schema files of the before and the after that Hibernate wrote, are cases of the round-trip test: what `mig make` writes is proven, and a row inserted with the next number of the sequence is taken.

## Part five: from the review

- **M7.39-AC-18 The workflow is red, and that comes first.** The two newest full runs failed on Windows in `cli/test/ls-built.slow.test.ts`: `EBUSY: resource busy or locked, rmdir …\bookshop`, the folder of a language server that had not ended when the test removed it. The test waits for the end of the process that it started before its folder goes, and `temporaryFolder` tries a removal again for a short time on Windows and says which folder it could not remove.
- **M7.39-AC-19 An older build does not take a release back.** Played by the review with `psql` on PostgreSQL 16: a database installed with the script of a release 9.0.0 of the bookshop, then the script that `mig compile` gives for the bookshop as it is, which calls itself `after 1.2.1`. It says "Nothing to do" and stores its fingerprint and `release=after 1.2.1`; the application of 9.0.0 would then be told to migrate. M7.31 does not reach it, because the script is no release that the database names, and no snippet differs; M7.38 as written leaves a database of a release to the release files. So M7.38-AC-02 gets a second half: a script that does not know the release of the database is refused where the database names, among the releases before its own, the newest release that the script knows. That is exact and needs no git.
