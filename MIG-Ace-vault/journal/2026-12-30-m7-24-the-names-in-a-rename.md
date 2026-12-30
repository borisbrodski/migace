---
type: journal
date: 2026-12-30
---

# M7.24, part one: the names in a rename

By the coder. Spec: [M7.24](../specs/m7-24-answers-to-the-questions-158-to-167.md), AC-01 to AC-05. Part four was built on 29 December ([journal](2026-12-29-m7-24-answers-to-the-questions.md)); parts two and three are open.

## AC-01 `mig make` writes the names of `schema/`

`changesBetween` reads B as if the rename had happened and then, new, gives each index, unique constraint and check constraint of the renamed column the name that `schema/` has for it, where `schema/` has the same thing but for the name (`withNamesOfSchema` in `cli/src/make/changes.ts`). The description of the rename is written from that, so it has the wanted name, and the comparison that follows finds no rename of an index to write: the second, native part is gone.

- **A name that stays:** as before.
- **A name that changes:** the list has the new name; no part renames the index or the constraint.
- **A wanted name that something else of the table holds:** that thing is not what `schema/` has under the name, so it goes, in a part before the rename. The part of the rename says that it needs the names of its list free, and the parts are ordered by that. Without it the part that drops the other index came after the rename and dropped the new one; the round trip found that.
- Only the table of the column is looked at. An index of another table with the wanted name is a case that the proof of `mig test` reports, as before.

Tests: two more cases and two tests in `cli/test/make/round-trip.slow.test.ts`; every case of a renamed column runs in a project without rolling upgrades, with them, and with nobody to answer.

## AC-02 A name between the phases that a person can read

`mig_n_e64bfa6c_ix_book_title_lower` in place of `mig_n_e64bfa6c686eb31266d13a47`: the prefix, eight characters of the digest that was there before, and the wanted name, shortened to 63 bytes in all, counted in bytes and never in the middle of a letter (`nameBetweenThePhases` in `rename-in-phases.ts`).

- **Two places put the name together.** The build, for what the description names. And the database, for the copy of a foreign key, whose name only the database knows: there the name is an expression that ends in a cast to `name`, the type with which PostgreSQL itself shortens a name. A test holds the two against each other, for long names and for letters of two and three bytes.
- **A rename that an older build started** has its objects under the old form. The phase `finish` looks for each of them under that form first and gives it the name of today; then it goes on as always. Tested with an index, a unique constraint, a check constraint and the copy of a foreign key. A phase `start` that an older build left unfinished in the middle is not covered: the steps that are done stay done, and a step that is repeated would build its index a second time under the new form. That needs two builds of MIG-Ace within one phase `start`.

## AC-03 How long the renames of `finish` hold writes up

Measured on PostgreSQL 14.25, on this computer, with a table of a million rows, an index and a check constraint, and eight sessions that insert and update without a pause; the script is [attachments/2026-12-30-renames-under-writes.mjs](attachments/2026-12-30-renames-under-writes.mjs). A hundred renames of each kind.

| | In the middle | 99 of 100 under | Longest |
|---|---|---|---|
| `alter index … rename to` | 3.6 ms | 6.8 ms | 6.8 ms |
| `alter table … rename constraint` | 5.2 ms | 7.5 ms | 7.5 ms |
| A write before the renames (5,877 measured) | 4.1 ms | 6.1 ms | 27.8 ms |
| A write while the renames ran (4,884 measured) | 4.4 ms | 10.7 ms | 15.4 ms |

A write takes four milliseconds here because every one is written to the disk. The renames take a lock that holds writes up, for the moment of a change in the catalog: a write waited a few milliseconds longer in one of a hundred cases, and the longest write of the whole run was before the renames. A rename waits for the transactions that are open on the table, so a long transaction of the application would hold it, and everybody behind it, up for as long as it lasts; the script's `lock_timeout` ends such a try and asks again.

## AC-04 The plain rename renames what is the same

`renameColumnAsDescribed` dropped what the description did not name and built what the column lacked, so an index that only got another name was built again. Now, before that, it looks for each index, check constraint and unique constraint that the description wants under a name which the table lacks, whether the column has the same thing under a name that the description does not use, and renames it.

- **How "the same" is known.** PostgreSQL says how it writes the definition of an index or of a check only for one that exists. So the block makes an empty copy of the table for a moment, a temporary table of the same name, which the session sees first, and builds the wanted index and the wanted check there, where nothing has to be read; it notes how PostgreSQL writes them, drops the copy, and compares with what the column has. For an index the comparison is everything from `USING` on, with whether it is unique. A unique constraint is compared by its columns, from the catalog, without the copy.
- **Only for an index whose statement names the table as the build writes it,** `on <table> (` or `on <table> using`: the statement runs as it is, and one that named the table with its schema would build on the real table. Such an index is built again, as before.
- The identity of each object in the catalog before and after is what the tests compare: one that is renamed keeps it.

## AC-05 The page and the cases

- **The page** "Zero-downtime changes" has the section "The names between the phases": what the names are, that an administrator and the new version see them, that an error of the database about a constraint names it so, what `mig make` writes, what the plain rename does, and the measured times.
- **`RENAMED_COLUMN_CASES`** has four more cases, with the indexes of the old column and the names that the part wants: a name that stays, a name that changes, a name of 63 bytes, and two names of 63 bytes that differ in their last letter. A stage of a database got `finish()` and `indexNames()`. The stage of PostgreSQL plays them on a server: between the phases the old column has its indexes under their names, the new one under names of MIG-Ace that fit 63 bytes and differ, both versions write, and after `finish` the indexes of the new column have the wanted names.

## Tests and breaks

- Run here: the fast stage of MigQL (2,906) and of the core (129), the round trip of `mig make` (205), the cases on PostgreSQL 14 (16).
- The expected files of the bookshop were written again: its rename of `customer.mail` is a plain rename with a description, so its script changed, and its fingerprint with it.
- Deliberate breaks: `m7-24-names-in-a-rename.json`, seventeen, all noticed. Four entries of older files had lost their text and are repaired.

## The workflow

Run 52685726923 of `ce134af` is green on the three systems. The run of the commit before it was red for a reason of part two; see [its journal](2026-12-30-m7-24-what-a-database-says-about-its-state.md).
